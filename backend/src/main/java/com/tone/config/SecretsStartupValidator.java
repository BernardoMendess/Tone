package com.tone.config;

import com.tone.storage.StorageSupport;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Fail-fast validation preventing startup in non-dev/test environments with missing,
 * weak, placeholder, dev-only, or historically leaked secrets (compared strictly by SHA-256 digest).
 */
@Component
@Profile("!dev & !test")
public class SecretsStartupValidator implements InitializingBean {

    private static final int MIN_CRYPTO_SECRET_LENGTH = 32;
    private static final int MIN_DB_PASSWORD_LENGTH = 12;
    private static final int MIN_S3_SECRET_LENGTH = 16;

    // SHA-256 digests of historically committed or docker-compose default secrets (no raw secrets stored in source)
    private static final Set<String> KNOWN_LEAKED_SHA256 = Set.of(
            "c04b9e3ef0a7cf1ba24532ff39824f3b9fd0b777364007802ab84f9afa2b1049",
            "ae3d6cc0bd7c72d4a3a841c46df78a72743704d652023a8585063d34620e202f",
            "2c9cdfe7fce0f7f4852f62669fa4fa1411dee32e422ca1423316094a407b6f42",
            "9ead157259fafd4a7d7f14abd0c17bd1500b15730003d08273cc8b4fd8af316b",
            "38356e069f7c9a3d85a93941a2733dd16186e0862b883fff7c86fb46714a35d0",
            "0af3d72e2ae4f8e05d058fe86ed1c0ec673d78b78dea3fad488081c676d3f4e9",
            "da4aff65765bbd6f65fc8dce0cb47308cecdb894fe275bebdf29b6af23cb619c",
            "02dec3a534cd7959a63332a8510bea94f3c464ac614d2478345452d08b2fdbf0"
    );

    private final Map<String, String> cryptoSecrets;
    private final String datasourceUrl;
    private final String datasourcePassword;
    private final String storageType;
    private final String s3AccessKey;
    private final String s3SecretKey;

    @Autowired
    public SecretsStartupValidator(
            @Value("${app.jwt.secret}") String jwtSecret,
            @Value("${app.payment.webhook-secret}") String webhookSecret,
            @Value("${app.storage.signing-secret}") String storageSecret,
            @Value("${spring.datasource.url:}") String datasourceUrl,
            @Value("${spring.datasource.password:}") String datasourcePassword,
            @Value("${app.storage.type:local}") String storageType,
            @Value("${app.storage.s3.access-key:}") String s3AccessKey,
            @Value("${app.storage.s3.secret-key:}") String s3SecretKey
    ) {
        this.cryptoSecrets = new LinkedHashMap<>();
        this.cryptoSecrets.put("app.jwt.secret", jwtSecret);
        this.cryptoSecrets.put("app.payment.webhook-secret", webhookSecret);
        this.cryptoSecrets.put("app.storage.signing-secret", storageSecret);
        this.datasourceUrl = datasourceUrl;
        this.datasourcePassword = datasourcePassword;
        this.storageType = storageType;
        this.s3AccessKey = s3AccessKey;
        this.s3SecretKey = s3SecretKey;
    }

    @Override
    public void afterPropertiesSet() {
        cryptoSecrets.forEach((name, value) -> validateSecret(name, value, MIN_CRYPTO_SECRET_LENGTH));

        long distinctCryptoSecrets = cryptoSecrets.values().stream()
                .map(v -> StorageSupport.sha256Hex(v.getBytes(StandardCharsets.UTF_8)))
                .distinct()
                .count();
        if (distinctCryptoSecrets < cryptoSecrets.size()) {
            throw new IllegalStateException(
                    "Segredos criptográficos reutilizados: app.jwt.secret, app.payment.webhook-secret e app.storage.signing-secret devem ser distintos.");
        }

        boolean isH2 = datasourceUrl != null && datasourceUrl.toLowerCase(Locale.ROOT).startsWith("jdbc:h2:");
        if (!isH2 && datasourceUrl != null && !datasourceUrl.isBlank()) {
            validateSecret("spring.datasource.password", datasourcePassword, MIN_DB_PASSWORD_LENGTH);
        }

        if ("s3".equalsIgnoreCase(storageType) && s3AccessKey != null && !s3AccessKey.isBlank()) {
            validateSecret("app.storage.s3.secret-key", s3SecretKey, MIN_S3_SECRET_LENGTH);
        }
    }

    private void validateSecret(String name, String value, int minLength) {
        if (value == null || value.isBlank() || value.length() < minLength) {
            throw new IllegalStateException(
                    "Segredo ausente ou muito curto (mínimo " + minLength + " caracteres): " + name);
        }
        String digest = StorageSupport.sha256Hex(value.getBytes(StandardCharsets.UTF_8));
        if (KNOWN_LEAKED_SHA256.contains(digest)) {
            throw new IllegalStateException("Segredo vazado ou padrão de desenvolvimento detectado em produção: " + name);
        }
        String lower = value.toLowerCase(Locale.ROOT);
        if (lower.startsWith("dev-only-") || lower.startsWith("test-only-") || lower.startsWith("change_me")) {
            throw new IllegalStateException("Segredo de desenvolvimento/placeholder usado fora de dev/test: " + name);
        }
    }
}

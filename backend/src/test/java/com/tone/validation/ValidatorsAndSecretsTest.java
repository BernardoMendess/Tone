package com.tone.validation;

import com.tone.config.SecretsStartupValidator;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ValidatorsAndSecretsTest {

    private static final String STRONG_JWT = "K9mP2vX7qL4nR8tW1zB6cF3hJ5sD0gY9aE2uI4oP6wQ8";
    private static final String STRONG_WEBHOOK = "Z3xC5vB7nM9aS1dF3gH5jK7lQ9wE1rT3yU5iO7pA9sD1";
    private static final String STRONG_STORAGE = "M4nB6vC8xZ0lK2jH4gF6dS8aP0oI2uY4tR6eW8qA0zX2";
    private static final String PG_URL = "jdbc:postgresql://localhost:5432/tone?sslmode=require";
    private static final String STRONG_DB_PASS = "Pr0d_Str0ng_DbPass#2026";
    private static final String STRONG_S3_SECRET = "Pr0d_Str0ng_S3SecretKey#99";

    @Test
    void httpsUrlValidatorBlocksJavascriptHttpAndUserInfo() {
        HttpsUrlValidator validator = new HttpsUrlValidator();
        assertThat(validator.isValid("https://tone.com.br/studio", null)).isTrue();
        assertThat(validator.isValid("", null)).isTrue();
        assertThat(validator.isValid(null, null)).isTrue();
        assertThat(validator.isValid("javascript:alert(1)", null)).isFalse();
        assertThat(validator.isValid("data:text/html,<script>alert(1)</script>", null)).isFalse();
        assertThat(validator.isValid("http://insecure.example.com", null)).isFalse();
        assertThat(validator.isValid("https://evil.example@youtube.com/watch?v=123456", null)).isFalse();
        assertThat(validator.isValid("https://localhost:8443/avatar.png", null)).isFalse();
        assertThat(validator.isValid("https://127.0.0.1/avatar.png", null)).isFalse();
        assertThat(validator.isValid("https://169.254.169.254/latest/meta-data", null)).isFalse();
        assertThat(validator.isValid("https://192.168.1.10/internal.png", null)).isFalse();
        assertThat(validator.isValid("https://[::1]/avatar.png", null)).isFalse();
        assertThat(validator.isValid("https://service.internal/avatar.png", null)).isFalse();
    }

    @Test
    void pixKeyValidatorChecksAllSupportedKeyFormats() {
        PixKeyValidator validator = new PixKeyValidator();
        assertThat(validator.isValid("creator@tone.com.br", null)).isTrue();
        assertThat(validator.isValid("+5511999998888", null)).isTrue();
        assertThat(validator.isValid("550e8400-e29b-41d4-a716-446655440000", null)).isTrue();
        assertThat(validator.isValid("52998224725", null)).isTrue();   // valid CPF check digits
        assertThat(validator.isValid("11111111111", null)).isFalse();  // repeated digits
        assertThat(validator.isValid("52998224720", null)).isFalse();  // bad CPF check digit
        assertThat(validator.isValid("not-a-pix-key", null)).isFalse();
    }

    @Test
    void secretsValidatorFailsFastOnLeakedWeakDevOrDbS3DefaultSecrets() {
        String historicalLeaked = String.join("", "Tone", "Marketplace", "SuperSecure256BitJwtSecretKey", "2026!");
        SecretsStartupValidator leaked = new SecretsStartupValidator(
                historicalLeaked, STRONG_WEBHOOK, STRONG_STORAGE, PG_URL, STRONG_DB_PASS, "s3", "prod_user", STRONG_S3_SECRET
        );
        assertThatThrownBy(leaked::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator devSecret = new SecretsStartupValidator(
                "dev-only-jwt-secret-change-me-0123456789abcdef0123456789",
                STRONG_WEBHOOK, STRONG_STORAGE, PG_URL, STRONG_DB_PASS, "local", "", ""
        );
        assertThatThrownBy(devSecret::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator placeholderSecret = new SecretsStartupValidator(
                "CHANGE_ME_GENERATE_RANDOM_48_BYTES_BASE64_JWT_SECRET",
                STRONG_WEBHOOK, STRONG_STORAGE, PG_URL, STRONG_DB_PASS, "local", "", ""
        );
        assertThatThrownBy(placeholderSecret::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator leakedDbPass = new SecretsStartupValidator(
                STRONG_JWT, STRONG_WEBHOOK, STRONG_STORAGE, PG_URL,
                String.join("_", "tone", "dev", "password"), "local", "", ""
        );
        assertThatThrownBy(leakedDbPass::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator leakedS3Pass = new SecretsStartupValidator(
                STRONG_JWT, STRONG_WEBHOOK, STRONG_STORAGE, PG_URL, STRONG_DB_PASS,
                "s3", "prod_key", String.join("_", "tone", "s3", "secret")
        );
        assertThatThrownBy(leakedS3Pass::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator reusedSecrets = new SecretsStartupValidator(
                STRONG_JWT, STRONG_JWT, STRONG_STORAGE, PG_URL, STRONG_DB_PASS,
                "s3", "prod_key", STRONG_S3_SECRET
        );
        assertThatThrownBy(reusedSecrets::afterPropertiesSet).isInstanceOf(IllegalStateException.class);

        SecretsStartupValidator strong = new SecretsStartupValidator(
                STRONG_JWT, STRONG_WEBHOOK, STRONG_STORAGE, PG_URL, STRONG_DB_PASS,
                "s3", "prod_key", STRONG_S3_SECRET
        );
        strong.afterPropertiesSet();
    }
}

package com.tone.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.Set;

public class HttpsUrlValidator implements ConstraintValidator<HttpsUrl, String> {

    private Set<String> allowedHosts = Set.of();

    @Override
    public void initialize(HttpsUrl annotation) {
        this.allowedHosts = Set.of(annotation.allowedHosts());
    }

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        if (value == null || value.isBlank()) {
            return true;
        }
        String trimmed = value.trim();
        if (trimmed.length() > 500) {
            return false;
        }
        try {
            URI uri = new URI(trimmed);
            if (!"https".equalsIgnoreCase(uri.getScheme())) {
                return false;
            }
            if (uri.getUserInfo() != null) {
                return false;
            }
            String host = uri.getHost();
            if (host == null || host.isBlank()) {
                return false;
            }
            String lowerHost = host.toLowerCase(Locale.ROOT);
            if (isDisallowedInternalOrIpHost(lowerHost)) {
                return false;
            }
            if (allowedHosts.isEmpty()) {
                return true;
            }
            return allowedHosts.contains(lowerHost);
        } catch (URISyntaxException ex) {
            return false;
        }
    }

    private static boolean isDisallowedInternalOrIpHost(String lowerHost) {
        String unwrapped = (lowerHost.startsWith("[") && lowerHost.endsWith("]"))
                ? lowerHost.substring(1, lowerHost.length() - 1)
                : lowerHost;

        if ("localhost".equals(unwrapped)
                || unwrapped.endsWith(".localhost")
                || unwrapped.endsWith(".local")
                || unwrapped.endsWith(".internal")
                || !unwrapped.contains(".")) {
            // IPv6 literals contain ':' and no '.', block all raw IPv6 literals as well
            return true;
        }

        // Block raw IPv4 literals (private, loopback, link-local metadata, or unverified raw IPs)
        if (unwrapped.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) {
            return true;
        }
        return false;
    }
}

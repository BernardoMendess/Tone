package com.tone.controller;

import com.tone.dto.AuthDtos;
import com.tone.exception.ApiException;
import com.tone.security.UserPrincipal;
import com.tone.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.time.Duration;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public static final String REFRESH_COOKIE_NAME = "tone_refresh";

    private final AuthService authService;
    private final boolean cookieSecure;
    private final long refreshExpirationMs;
    private final Set<String> allowedOrigins;

    @org.springframework.beans.factory.annotation.Autowired
    public AuthController(
            AuthService authService,
            @Value("${app.jwt.cookie-secure:true}") boolean cookieSecure,
            @Value("${app.jwt.refresh-expiration-ms:604800000}") long refreshExpirationMs,
            @Value("${app.cors-allowed-origins:http://localhost:4200,http://127.0.0.1:4200}") String allowedOriginsCsv
    ) {
        this.authService = authService;
        this.cookieSecure = cookieSecure;
        this.refreshExpirationMs = refreshExpirationMs;
        this.allowedOrigins = Arrays.stream(allowedOriginsCsv.split(","))
                .map(AuthController::normalizeOrigin)
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
    }

    public AuthController(AuthService authService, boolean cookieSecure, long refreshExpirationMs) {
        this(authService, cookieSecure, refreshExpirationMs, "http://localhost:4200,http://127.0.0.1:4200");
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthDtos.AuthResponse register(
            @Valid @RequestBody AuthDtos.RegisterRequest request,
            HttpServletResponse response
    ) {
        AuthService.IssuedSession session = authService.register(request);
        setRefreshCookie(response, session.rawRefreshToken());
        return session.response();
    }

    @PostMapping("/login")
    public AuthDtos.AuthResponse login(
            @Valid @RequestBody AuthDtos.LoginRequest request,
            HttpServletResponse response
    ) {
        AuthService.IssuedSession session = authService.login(request);
        setRefreshCookie(response, session.rawRefreshToken());
        return session.response();
    }

    @PostMapping("/refresh")
    public AuthDtos.AuthResponse refresh(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String refreshToken,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        verifyTrustedCookieOrigin(request);
        AuthService.IssuedSession session = authService.refresh(refreshToken);
        setRefreshCookie(response, session.rawRefreshToken());
        return session.response();
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String refreshToken,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        verifyTrustedCookieOrigin(request);
        authService.logout(refreshToken);
        clearRefreshCookie(response);
    }

    @PostMapping("/logout-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logoutAll(
            @AuthenticationPrincipal UserPrincipal principal,
            HttpServletResponse response
    ) {
        authService.logoutAll(principal.getId());
        clearRefreshCookie(response);
    }

    @GetMapping("/me")
    public AuthDtos.UserInfo me(@AuthenticationPrincipal UserPrincipal principal) {
        return authService.getCurrentUserInfo(principal.getId());
    }

    private void setRefreshCookie(HttpServletResponse response, String token) {
        ResponseCookie cookie = ResponseCookie.from(REFRESH_COOKIE_NAME, token)
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Strict")
                .path("/api/auth")
                .maxAge(Duration.ofMillis(refreshExpirationMs))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void clearRefreshCookie(HttpServletResponse response) {
        ResponseCookie cookie = ResponseCookie.from(REFRESH_COOKIE_NAME, "")
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Strict")
                .path("/api/auth")
                .maxAge(Duration.ZERO)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void verifyTrustedCookieOrigin(HttpServletRequest request) {
        String secFetchSite = request.getHeader("Sec-Fetch-Site");
        if ("cross-site".equalsIgnoreCase(secFetchSite)) {
            throw ApiException.forbidden("Origem externa não autorizada para operação de sessão.");
        }

        String origin = request.getHeader(HttpHeaders.ORIGIN);
        if (origin != null && !origin.isBlank()) {
            String normalized = normalizeOrigin(origin);
            if (!isTrustedOrigin(normalized, request)) {
                throw ApiException.forbidden("Origem não autorizada para operação de sessão.");
            }
            return;
        }

        String referer = request.getHeader(HttpHeaders.REFERER);
        if (referer != null && !referer.isBlank()) {
            String refererOrigin = extractOriginFromUrl(referer);
            if (refererOrigin == null || !isTrustedOrigin(refererOrigin, request)) {
                throw ApiException.forbidden("Origem não autorizada para operação de sessão.");
            }
        }
    }

    private boolean isTrustedOrigin(String normalizedOrigin, HttpServletRequest request) {
        if (allowedOrigins.contains(normalizedOrigin)) {
            return true;
        }
        String scheme = request.getScheme() != null ? request.getScheme().toLowerCase(Locale.ROOT) : "http";
        String host = request.getServerName() != null ? request.getServerName().toLowerCase(Locale.ROOT) : "";
        int port = request.getServerPort();
        boolean defaultPort = ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443);
        String selfOrigin = defaultPort ? (scheme + "://" + host) : (scheme + "://" + host + ":" + port);
        return selfOrigin.equals(normalizedOrigin);
    }

    private static String extractOriginFromUrl(String rawUrl) {
        try {
            URI uri = URI.create(rawUrl.trim());
            if (uri.getScheme() == null || uri.getHost() == null) {
                return null;
            }
            String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            int port = uri.getPort();
            boolean defaultPort = port < 0
                    || ("http".equals(scheme) && port == 80)
                    || ("https".equals(scheme) && port == 443);
            return defaultPort ? (scheme + "://" + host) : (scheme + "://" + host + ":" + port);
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String normalizeOrigin(String origin) {
        if (origin == null) return "";
        String s = origin.trim().toLowerCase(Locale.ROOT);
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }
}

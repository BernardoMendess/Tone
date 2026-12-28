package com.tone.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * A7: Bounded sliding-window rate limiting on sensitive auth, checkout, payout, webhook,
 * upload, presign, and catalog search endpoints.
 * Backed by Redis across replicas in production ('postgres'/'prod') and in-memory store in dev/test.
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Pattern VERSION_UPLOAD_PATH =
            Pattern.compile("^/api/creator/products/[0-9a-fA-F-]+/versions$");
    private static final Pattern PRESIGN_DOWNLOAD_PATH =
            Pattern.compile("^/api/library/downloads/[0-9a-fA-F-]+/presign$");
    private static final Pattern AUDIO_DEMO_PATH =
            Pattern.compile("^/api/audio/demo/[0-9a-fA-F-]+$");
    private static final Pattern SUBMIT_REVIEW_PATH =
            Pattern.compile("^/api/products/[0-9a-fA-F-]+/reviews$");
    private static final Pattern PRODUCT_DETAIL_PATH =
            Pattern.compile("^/api/products/[^/]+$");

    private record Rule(String bucketId, HttpMethod method, Predicate<String> pathMatcher, int limit, Duration window) {
        static Rule exact(HttpMethod method, String path, int limit, Duration window) {
            return new Rule(path, method, path::equals, limit, window);
        }

        static Rule pattern(String bucketId, HttpMethod method, Pattern regex, int limit, Duration window) {
            return new Rule(bucketId, method, uri -> regex.matcher(uri).matches(), limit, window);
        }
    }

    private static final List<Rule> RULES = List.of(
            Rule.exact(HttpMethod.POST, "/api/auth/login", 10, Duration.ofMinutes(1)),
            Rule.exact(HttpMethod.POST, "/api/auth/register", 5, Duration.ofMinutes(10)),
            Rule.exact(HttpMethod.POST, "/api/auth/refresh", 30, Duration.ofMinutes(1)),
            Rule.exact(HttpMethod.POST, "/api/checkout", 10, Duration.ofMinutes(1)),
            Rule.exact(HttpMethod.POST, "/api/creator/payouts", 5, Duration.ofMinutes(10)),
            Rule.exact(HttpMethod.POST, "/api/creator/apply", 5, Duration.ofMinutes(10)),
            Rule.exact(HttpMethod.POST, "/api/creator/products", 10, Duration.ofMinutes(10)),
            Rule.pattern("creator-versions", HttpMethod.POST, VERSION_UPLOAD_PATH, 15, Duration.ofMinutes(10)),
            Rule.pattern("library-presign", HttpMethod.POST, PRESIGN_DOWNLOAD_PATH, 30, Duration.ofMinutes(1)),
            Rule.exact(HttpMethod.GET, "/api/downloads/presigned", 60, Duration.ofMinutes(1)),
            Rule.pattern("audio-demo", HttpMethod.GET, AUDIO_DEMO_PATH, 120, Duration.ofMinutes(1)),
            Rule.pattern("submit-review", HttpMethod.POST, SUBMIT_REVIEW_PATH, 10, Duration.ofMinutes(10)),
            Rule.exact(HttpMethod.POST, "/api/webhooks/payments", 120, Duration.ofMinutes(1)),
            Rule.exact(HttpMethod.GET, "/api/products", 120, Duration.ofMinutes(1)),
            Rule.pattern("product-detail", HttpMethod.GET, PRODUCT_DETAIL_PATH, 180, Duration.ofMinutes(1))
    );

    private final boolean enabled;
    private final RateLimitStore store;

    @Autowired
    public RateLimitFilter(
            @Value("${app.security.rate-limit-enabled:true}") boolean enabled,
            RateLimitStore store
    ) {
        this.enabled = enabled;
        this.store = store;
    }

    /**
     * Convenience constructor for direct unit tests backed by a local in-memory store.
     */
    public RateLimitFilter(boolean enabled, Clock clock) {
        this(enabled, new InMemoryRateLimitStore(clock));
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest req,
            HttpServletResponse res,
            FilterChain chain
    ) throws ServletException, IOException {
        if (!enabled) {
            chain.doFilter(req, res);
            return;
        }
        String uri = req.getRequestURI();
        for (Rule rule : RULES) {
            if (rule.method().matches(req.getMethod()) && rule.pathMatcher().test(uri)) {
                long windowSec = rule.window().toSeconds();
                String key = rule.bucketId() + "|" + clientKey(req);
                long retryAfter = store.tryConsume(key, windowSec, rule.limit());
                if (retryAfter > 0) {
                    writeTooManyRequests(res, retryAfter);
                    return;
                }
                break;
            }
        }
        chain.doFilter(req, res);
    }

    private void writeTooManyRequests(HttpServletResponse res, long retryAfter) throws IOException {
        res.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        res.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfter));
        res.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        res.setCharacterEncoding("UTF-8");
        String traceId = MDC.get("traceId");
        String traceField = (traceId != null && !traceId.isBlank()) ? ",\"traceId\":\"" + traceId + "\"" : "";
        res.getWriter().write("{\"status\":429,\"title\":\"Too Many Requests\","
                + "\"detail\":\"Muitas tentativas. Aguarde e tente novamente.\","
                + "\"message\":\"Muitas tentativas. Aguarde e tente novamente.\""
                + traceField + "}");
    }

    private String clientKey(HttpServletRequest req) {
        return req.getRemoteAddr() != null ? req.getRemoteAddr() : "unknown";
    }
}

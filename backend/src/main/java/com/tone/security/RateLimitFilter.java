package com.tone.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * A7: Bounded sliding-window rate limiting on sensitive auth, checkout, payout, webhook,
 * upload, presign, and catalog search endpoints.
 * Protects against boundary 2x bursts and unbounded heap growth.
 * For multi-instance production deployments, replace the in-memory store with Redis/Bucket4j.
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private static final int MAX_TRACKED_KEYS = 50_000;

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

    /**
     * Weighted sliding window state (approximates rolling window using previous + current bucket).
     */
    private static final class SlidingWindow {
        long windowStartSec;
        int previousCount;
        int currentCount;
        long lastTouchedSec;

        SlidingWindow(long startSec) {
            this.windowStartSec = startSec;
            this.lastTouchedSec = startSec;
        }

        synchronized long tryConsume(long nowSec, long windowSec, int limit) {
            long elapsed = nowSec - windowStartSec;
            if (elapsed >= 2 * windowSec) {
                previousCount = 0;
                currentCount = 0;
                windowStartSec = nowSec;
                elapsed = 0;
            } else if (elapsed >= windowSec) {
                previousCount = currentCount;
                currentCount = 0;
                windowStartSec += windowSec;
                elapsed = Math.max(0, nowSec - windowStartSec);
            }

            double prevWeight = Math.max(0.0, 1.0 - ((double) elapsed / (double) windowSec));
            double effectiveCount = currentCount + (previousCount * prevWeight);
            lastTouchedSec = nowSec;

            if (effectiveCount + 1.0 > limit) {
                return Math.max(1L, windowSec - elapsed);
            }
            currentCount++;
            return 0L;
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
    private final Clock clock;
    private final ConcurrentHashMap<String, SlidingWindow> windows = new ConcurrentHashMap<>();

    public RateLimitFilter(
            @Value("${app.security.rate-limit-enabled:true}") boolean enabled,
            Clock clock
    ) {
        this.enabled = enabled;
        this.clock = clock;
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
                long now = clock.instant().getEpochSecond();
                long windowSec = rule.window().toSeconds();
                String key = rule.bucketId() + "|" + clientKey(req);

                SlidingWindow sw = windows.get(key);
                if (sw == null) {
                    if (windows.size() >= MAX_TRACKED_KEYS) {
                        evictExpiredWindows();
                        if (windows.size() >= MAX_TRACKED_KEYS) {
                            evictLeastRecentlyUsed(Math.max(1, MAX_TRACKED_KEYS / 10));
                        }
                    }
                    sw = windows.computeIfAbsent(key, k -> new SlidingWindow(now));
                }

                long retryAfter = sw.tryConsume(now, windowSec, rule.limit());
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
        res.getWriter().write("{\"status\":429,\"title\":\"Too Many Requests\","
                + "\"detail\":\"Muitas tentativas. Aguarde e tente novamente.\","
                + "\"message\":\"Muitas tentativas. Aguarde e tente novamente.\"}");
    }

    private String clientKey(HttpServletRequest req) {
        return req.getRemoteAddr() != null ? req.getRemoteAddr() : "unknown";
    }

    @Scheduled(fixedDelay = 300_000)
    void evictExpiredWindows() {
        long now = clock.instant().getEpochSecond();
        windows.entrySet().removeIf(e -> now - e.getValue().lastTouchedSec > 1800);
    }

    private void evictLeastRecentlyUsed(int countToEvict) {
        windows.entrySet().stream()
                .sorted(java.util.Comparator.comparingLong(e -> e.getValue().lastTouchedSec))
                .limit(countToEvict)
                .map(java.util.Map.Entry::getKey)
                .toList()
                .forEach(windows::remove);
    }
}

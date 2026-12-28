package com.tone.security;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.Comparator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bounded in-memory sliding-window rate limit store for zero-config local dev/test
 * and as a degraded per-instance fallback if Redis is temporarily unreachable.
 */
@Component
@ConditionalOnProperty(name = "app.security.rate-limit-store", havingValue = "memory", matchIfMissing = true)
public class InMemoryRateLimitStore implements RateLimitStore {

    private static final int MAX_TRACKED_KEYS = 50_000;
    private static final long STALE_WINDOW_SECONDS = 1_800;

    private final Clock clock;
    private final ConcurrentHashMap<String, SlidingWindow> windows = new ConcurrentHashMap<>();

    public InMemoryRateLimitStore(Clock clock) {
        this.clock = clock;
    }

    @Override
    public long tryConsume(String key, long windowSeconds, int limit) {
        long now = clock.instant().getEpochSecond();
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
        return sw.tryConsume(now, windowSeconds, limit);
    }

    @Scheduled(fixedDelay = 300_000)
    void evictExpiredWindows() {
        long now = clock.instant().getEpochSecond();
        windows.entrySet().removeIf(e -> now - e.getValue().lastTouchedSec > STALE_WINDOW_SECONDS);
    }

    private void evictLeastRecentlyUsed(int countToEvict) {
        windows.entrySet().stream()
                .sorted(Comparator.comparingLong(e -> e.getValue().lastTouchedSec))
                .limit(countToEvict)
                .map(Map.Entry::getKey)
                .toList()
                .forEach(windows::remove);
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
}

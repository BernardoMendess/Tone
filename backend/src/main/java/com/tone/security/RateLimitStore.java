package com.tone.security;

/**
 * Storage strategy for bounded sliding-window rate limiting.
 * Backed by Redis across replicas in production ('redis'), or local memory in dev/test ('memory').
 */
public interface RateLimitStore {

    /**
     * Attempts to consume one permit for the given rate-limit bucket key.
     *
     * @param key           unique bucket+client key
     * @param windowSeconds sliding window length in seconds
     * @param limit         maximum allowed requests per window
     * @return 0 if allowed, or retryAfterSeconds (>= 1) if the limit has been exceeded
     */
    long tryConsume(String key, long windowSeconds, int limit);
}

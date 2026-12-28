package com.tone.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.List;

/**
 * Distributed atomic weighted sliding-window rate limit store backed by Redis Lua scripting.
 * Shares counters across all application replicas with Redis Cluster hash-tag alignment
 * and bounded key TTLs. Falls back cleanly to a local in-memory limiter if Redis is unavailable.
 */
@Component
@ConditionalOnProperty(name = "app.security.rate-limit-store", havingValue = "redis")
public class RedisRateLimitStore implements RateLimitStore {

    private static final Logger log = LoggerFactory.getLogger(RedisRateLimitStore.class);

    static final String SLIDING_WINDOW_LUA = """
            local current = tonumber(redis.call('GET', KEYS[1]) or '0')
            local previous = tonumber(redis.call('GET', KEYS[2]) or '0')
            local limit = tonumber(ARGV[1])
            local windowSec = tonumber(ARGV[2])
            local elapsed = tonumber(ARGV[3])

            local prevWeight = math.max(0.0, 1.0 - (elapsed / windowSec))
            local effective = current + (previous * prevWeight)

            if effective + 1.0 > limit then
              local retryAfter = math.max(1, windowSec - elapsed)
              return retryAfter
            end

            local updated = redis.call('INCR', KEYS[1])
            if updated == 1 then
              redis.call('EXPIRE', KEYS[1], windowSec * 2 + 5)
            end
            return 0
            """;

    private static final DefaultRedisScript<Long> SLIDING_WINDOW_SCRIPT = createScript();

    private final StringRedisTemplate redisTemplate;
    private final Clock clock;
    private final String keyPrefix;
    private final boolean fallbackToMemory;
    private final InMemoryRateLimitStore localFallback;

    public RedisRateLimitStore(
            StringRedisTemplate redisTemplate,
            Clock clock,
            @Value("${app.security.rate-limit-redis-key-prefix:tone:ratelimit:}") String keyPrefix,
            @Value("${app.security.rate-limit-redis-fallback-to-memory:true}") boolean fallbackToMemory
    ) {
        this.redisTemplate = redisTemplate;
        this.clock = clock;
        this.keyPrefix = keyPrefix != null ? keyPrefix : "tone:ratelimit:";
        this.fallbackToMemory = fallbackToMemory;
        this.localFallback = new InMemoryRateLimitStore(clock);
    }

    @Override
    public long tryConsume(String key, long windowSeconds, int limit) {
        long nowSec = clock.instant().getEpochSecond();
        long currentBucket = Math.floorDiv(nowSec, windowSeconds);
        long elapsed = Math.floorMod(nowSec, windowSeconds);

        // Curly-brace hash tag ensures KEYS[1] and KEYS[2] map to the same slot in Redis Cluster
        String taggedPrefix = keyPrefix + "{" + key + "}:";
        String currentKey = taggedPrefix + currentBucket;
        String previousKey = taggedPrefix + (currentBucket - 1);

        try {
            Long result = redisTemplate.execute(
                    SLIDING_WINDOW_SCRIPT,
                    List.of(currentKey, previousKey),
                    String.valueOf(limit),
                    String.valueOf(windowSeconds),
                    String.valueOf(elapsed)
            );
            if (result == null) {
                log.warn("Redis retornou resultado nulo para rate limit (key={}); aplicando fallback.", key);
                return handleFallback(key, windowSeconds, limit, elapsed);
            }
            return result;
        } catch (DataAccessException ex) {
            log.warn("Redis indisponível para rate limit (key={}): {}", key, ex.getMessage());
            return handleFallback(key, windowSeconds, limit, elapsed);
        }
    }

    private long handleFallback(String key, long windowSeconds, int limit, long elapsed) {
        if (fallbackToMemory) {
            return localFallback.tryConsume(key, windowSeconds, limit);
        }
        return Math.max(1L, windowSeconds - elapsed);
    }

    private static DefaultRedisScript<Long> createScript() {
        DefaultRedisScript<Long> script = new DefaultRedisScript<>();
        script.setScriptText(SLIDING_WINDOW_LUA);
        script.setResultType(Long.class);
        return script;
    }
}

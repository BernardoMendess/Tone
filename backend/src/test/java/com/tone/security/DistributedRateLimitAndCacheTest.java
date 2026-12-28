package com.tone.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tone.config.CacheConfig;
import com.tone.config.TimeConfig;
import com.tone.domain.enums.PickupType;
import com.tone.domain.enums.ProductType;
import com.tone.dto.CatalogDtos;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.boot.convert.ApplicationConversionService;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.cache.Cache;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.cache.transaction.TransactionAwareCacheDecorator;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.cache.RedisCache;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class DistributedRateLimitAndCacheTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void sharedRedisRateLimitEnforcesGlobalQuotaAcrossTwoReplicasAndPreventsBoundaryBurst() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-01T12:00:55Z"));
        SimulatedSharedRedis sharedRedis = new SimulatedSharedRedis(clock);
        StringRedisTemplate sharedTemplate = sharedRedis.asStringRedisTemplate();

        // Two completely separate application replicas sharing the same Redis backend
        RateLimitFilter replicaA = new RateLimitFilter(
                true, new RedisRateLimitStore(sharedTemplate, clock, "tone:ratelimit:", true));
        RateLimitFilter replicaB = new RateLimitFilter(
                true, new RedisRateLimitStore(sharedTemplate, clock, "tone:ratelimit:", true));
        FilterChain noopChain = (req, res) -> {};

        // 6 login requests hit Replica A + 4 hit Replica B = 10/10 global quota exhausted
        for (int i = 0; i < 6; i++) {
            MockHttpServletResponse res = invoke(replicaA, "POST", "/api/auth/login", "198.51.100.42", noopChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }
        for (int i = 0; i < 4; i++) {
            MockHttpServletResponse res = invoke(replicaB, "POST", "/api/auth/login", "198.51.100.42", noopChain);
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // Both replicas now reject the 11th request with 429 + Retry-After + traceId
        MDC.put("traceId", "distributed-rl-trace-001");
        try {
            MockHttpServletResponse blockedA = invoke(replicaA, "POST", "/api/auth/login", "198.51.100.42", noopChain);
            MockHttpServletResponse blockedB = invoke(replicaB, "POST", "/api/auth/login", "198.51.100.42", noopChain);

            assertThat(blockedA.getStatus()).isEqualTo(429);
            assertThat(blockedB.getStatus()).isEqualTo(429);
            assertThat(blockedA.getHeader("Retry-After")).isNotBlank();
            assertThat(blockedB.getHeader("Retry-After")).isNotBlank();

            JsonNode bodyA = objectMapper.readTree(blockedA.getContentAsString());
            assertThat(bodyA.get("status").asInt()).isEqualTo(429);
            assertThat(bodyA.get("traceId").asText()).isEqualTo("distributed-rl-trace-001");
        } finally {
            MDC.clear();
        }

        // Advance 10s across minute boundary (t=65s, elapsed=5s in new bucket): prevWeight = 55/60 = 0.9167
        // Effective count = 0 + 10 * 0.9167 = 9.17 -> effective + 1 = 10.17 > 10, so boundary burst is blocked on BOTH replicas!
        clock.advanceSeconds(10);
        assertThat(invoke(replicaA, "POST", "/api/auth/login", "198.51.100.42", noopChain).getStatus()).isEqualTo(429);
        assertThat(invoke(replicaB, "POST", "/api/auth/login", "198.51.100.42", noopChain).getStatus()).isEqualTo(429);

        // Advance 5 more seconds (t=70s, elapsed=10s): prevWeight = 50/60 = 0.8333 -> effective = 8.33 -> 1 slot opens across cluster
        clock.advanceSeconds(5);
        assertThat(invoke(replicaB, "POST", "/api/auth/login", "198.51.100.42", noopChain).getStatus()).isEqualTo(200);
        assertThat(invoke(replicaA, "POST", "/api/auth/login", "198.51.100.42", noopChain).getStatus()).isEqualTo(429);

        // Advance past 2 windows: expired bucket keys reset and fresh quota is available
        clock.advanceSeconds(130);
        assertThat(invoke(replicaA, "POST", "/api/auth/login", "198.51.100.42", noopChain).getStatus()).isEqualTo(200);
    }

    @Test
    void concurrentRequestsSplitAcrossTwoReplicasRespectExactDistributedLimit() throws Exception {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-01T14:00:00Z"));
        SimulatedSharedRedis sharedRedis = new SimulatedSharedRedis(clock);
        StringRedisTemplate sharedTemplate = sharedRedis.asStringRedisTemplate();

        RateLimitFilter replicaA = new RateLimitFilter(
                true, new RedisRateLimitStore(sharedTemplate, clock, "tone:ratelimit:", true));
        RateLimitFilter replicaB = new RateLimitFilter(
                true, new RedisRateLimitStore(sharedTemplate, clock, "tone:ratelimit:", true));
        FilterChain noopChain = (req, res) -> {};

        int totalRequests = 20;
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger allowed = new AtomicInteger();
        AtomicInteger throttled = new AtomicInteger();

        List<Future<Object>> futures = IntStream.range(0, totalRequests).mapToObj(i -> pool.submit(() -> {
            start.await();
            RateLimitFilter target = (i % 2 == 0) ? replicaA : replicaB;
            MockHttpServletResponse res = invoke(target, "POST", "/api/checkout", "203.0.113.77", noopChain);
            if (res.getStatus() == 200) {
                allowed.incrementAndGet();
            } else if (res.getStatus() == 429) {
                throttled.incrementAndGet();
            }
            return null;
        })).toList();

        start.countDown();
        for (Future<?> f : futures) {
            f.get(10, TimeUnit.SECONDS);
        }
        pool.shutdown();

        // /api/checkout limit is 10 req/min globally across ALL replicas
        assertThat(allowed.get()).isEqualTo(10);
        assertThat(throttled.get()).isEqualTo(10);
    }

    @Test
    @SuppressWarnings("unchecked")
    void redisRateLimitDegradesGracefullyOnOutageAccordingToFallbackConfiguration() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-01T15:00:00Z"));
        StringRedisTemplate brokenRedis = mock(StringRedisTemplate.class);
        when(brokenRedis.execute(any(RedisScript.class), anyList(), any(), any(), any()))
                .thenThrow(new RedisConnectionFailureException("Simulated Redis outage"));

        // fallbackToMemory = true -> degrades to local in-memory limiter instead of failing with 500
        RedisRateLimitStore resilientStore = new RedisRateLimitStore(brokenRedis, clock, "tone:ratelimit:", true);
        for (int i = 0; i < 5; i++) {
            assertThat(resilientStore.tryConsume("login|10.0.0.1", 60, 5)).isZero();
        }
        assertThat(resilientStore.tryConsume("login|10.0.0.1", 60, 5)).isPositive();

        // fallbackToMemory = false -> fails closed (returns retryAfter >= 1)
        RedisRateLimitStore failClosedStore = new RedisRateLimitStore(brokenRedis, clock, "tone:ratelimit:", false);
        assertThat(failClosedStore.tryConsume("login|10.0.0.2", 60, 5)).isPositive();
    }

    @Test
    void redisCacheConfigurationSerializesJavaRecordsAndBigDecimalWithTtlsAndResilientErrorHandler() {
        CacheConfig cacheConfig = new CacheConfig();
        RedisConnectionFactory connectionFactory = mock(RedisConnectionFactory.class);

        RedisCacheManager manager = cacheConfig.redisCacheManager(
                connectionFactory,
                "tone:cache:",
                Duration.ofMinutes(10),
                Duration.ofMinutes(5),
                Duration.ofMinutes(10)
        );
        manager.afterPropertiesSet();
        assertThat(manager.getCacheNames()).contains(CacheConfig.CACHE_CATALOG_FILTERS, CacheConfig.CACHE_PLATFORM_SETTINGS);

        // Unwrap TransactionAwareCacheDecorator (verifies transaction-aware post-commit eviction is enabled)
        Cache rawFiltersCache = manager.getCache(CacheConfig.CACHE_CATALOG_FILTERS);
        assertThat(rawFiltersCache).isInstanceOf(TransactionAwareCacheDecorator.class);
        RedisCacheConfiguration filtersCfg =
                ((RedisCache) ((TransactionAwareCacheDecorator) rawFiltersCache).getTargetCache()).getCacheConfiguration();

        Cache rawSettingsCache = manager.getCache(CacheConfig.CACHE_PLATFORM_SETTINGS);
        assertThat(rawSettingsCache).isInstanceOf(TransactionAwareCacheDecorator.class);
        RedisCacheConfiguration settingsCfg =
                ((RedisCache) ((TransactionAwareCacheDecorator) rawSettingsCache).getTargetCache()).getCacheConfiguration();

        // 1. Round-trip CatalogDtos.FilterOptionsDto (Java record, non-Serializable) via JSON serializer
        assertThat(filtersCfg.getTtlFunction().getTimeToLive("all", null)).isEqualTo(Duration.ofMinutes(5));
        assertThat(filtersCfg.getKeyPrefixFor(CacheConfig.CACHE_CATALOG_FILTERS))
                .isEqualTo("tone:cache:catalog-filters::");

        CatalogDtos.FilterOptionsDto originalFilters = new CatalogDtos.FilterOptionsDto(
                List.of("Worship", "Metal"),
                List.of("Line 6 Helix", "Neural Quad Cortex"),
                List.of("Vox AC30", "Mesa Dual Rectifier"),
                List.of(PickupType.SINGLE_COIL, PickupType.HUMBUCKER),
                List.of(ProductType.PATCH, ProductType.BUNDLE)
        );
        ByteBuffer serializedFilters = filtersCfg.getValueSerializationPair().write(originalFilters);
        Object restoredFilters = filtersCfg.getValueSerializationPair().read(serializedFilters);
        assertThat(restoredFilters).isEqualTo(originalFilters);

        // 2. Round-trip BigDecimal platform take rate
        assertThat(settingsCfg.getTtlFunction().getTimeToLive("takeRate", null)).isEqualTo(Duration.ofMinutes(10));
        BigDecimal originalRate = new BigDecimal("15.00");
        ByteBuffer serializedRate = settingsCfg.getValueSerializationPair().write(originalRate);
        Object restoredRate = settingsCfg.getValueSerializationPair().read(serializedRate);
        assertThat(restoredRate).isInstanceOf(BigDecimal.class);
        assertThat((BigDecimal) restoredRate).isEqualByComparingTo("15.00");

        // 3. Resilient CacheErrorHandler swallows Redis runtime outages without propagating 500s
        CacheErrorHandler errorHandler = cacheConfig.errorHandler();
        Cache fakeCache = mock(Cache.class);
        when(fakeCache.getName()).thenReturn(CacheConfig.CACHE_CATALOG_FILTERS);
        RuntimeException outage = new RedisConnectionFailureException("Redis down");
        errorHandler.handleCacheGetError(outage, fakeCache, "all");
        errorHandler.handleCachePutError(outage, fakeCache, "all", originalFilters);
        errorHandler.handleCacheEvictError(outage, fakeCache, "all");
        errorHandler.handleCacheClearError(outage, fakeCache);
    }

    @Test
    void conditionalWiringSelectsInMemoryForDevAndRedisForProdProperties() {
        ApplicationContextRunner baseRunner = new ApplicationContextRunner()
                .withInitializer(ctx -> ctx.getBeanFactory()
                        .setConversionService(ApplicationConversionService.getSharedInstance()))
                .withUserConfiguration(TimeConfig.class, CacheConfig.class, InMemoryRateLimitStore.class, RedisRateLimitStore.class)
                .withBean(StringRedisTemplate.class, () -> mock(StringRedisTemplate.class))
                .withBean(RedisConnectionFactory.class, () -> mock(RedisConnectionFactory.class));

        // Dev / local zero-config: memory rate-limit + simple cache (no RedisCacheManager)
        baseRunner
                .withPropertyValues("app.security.rate-limit-store=memory", "spring.cache.type=simple")
                .run(ctx -> {
                    assertThat(ctx).hasSingleBean(RateLimitStore.class);
                    assertThat(ctx.getBean(RateLimitStore.class)).isInstanceOf(InMemoryRateLimitStore.class);
                    assertThat(ctx).doesNotHaveBean(RedisRateLimitStore.class);
                    assertThat(ctx).doesNotHaveBean(RedisCacheManager.class);
                });

        // Production / postgres: Redis rate-limit + RedisCacheManager
        baseRunner
                .withPropertyValues("app.security.rate-limit-store=redis", "spring.cache.type=redis")
                .run(ctx -> {
                    assertThat(ctx).hasSingleBean(RateLimitStore.class);
                    assertThat(ctx.getBean(RateLimitStore.class)).isInstanceOf(RedisRateLimitStore.class);
                    assertThat(ctx).doesNotHaveBean(InMemoryRateLimitStore.class);
                    assertThat(ctx).hasSingleBean(RedisCacheManager.class);
                });
    }

    private MockHttpServletResponse invoke(
            RateLimitFilter filter, String method, String uri, String ip, FilterChain chain
    ) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest(method, uri);
        req.setRemoteAddr(ip);
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, chain);
        return res;
    }

    /**
     * Thread-safe in-process simulation of Redis executing {@link RedisRateLimitStore#SLIDING_WINDOW_LUA}
     * atomically across multiple replicas, also asserting Redis Cluster hash-tag slot alignment.
     */
    private static final class SimulatedSharedRedis {
        private final Clock clock;
        private final ConcurrentHashMap<String, CounterEntry> store = new ConcurrentHashMap<>();

        SimulatedSharedRedis(Clock clock) {
            this.clock = clock;
        }

        @SuppressWarnings("unchecked")
        StringRedisTemplate asStringRedisTemplate() {
            StringRedisTemplate template = mock(StringRedisTemplate.class);
            when(template.execute(any(RedisScript.class), anyList(), any(), any(), any()))
                    .thenAnswer(inv -> {
                        RedisScript<Long> script = inv.getArgument(0);
                        List<String> keys = inv.getArgument(1);
                        int limit = Integer.parseInt(inv.getArgument(2));
                        long windowSec = Long.parseLong(inv.getArgument(3));
                        long elapsed = Long.parseLong(inv.getArgument(4));

                        assertThat(script.getScriptAsString()).isEqualTo(RedisRateLimitStore.SLIDING_WINDOW_LUA);
                        assertThat(keys).hasSize(2);
                        assertSameRedisClusterHashTag(keys.get(0), keys.get(1));

                        return evalAtomic(keys.get(0), keys.get(1), limit, windowSec, elapsed);
                    });
            return template;
        }

        private synchronized long evalAtomic(
                String currentKey, String previousKey, int limit, long windowSec, long elapsed
        ) {
            long now = clock.instant().getEpochSecond();
            long current = getCount(currentKey, now);
            long previous = getCount(previousKey, now);

            double prevWeight = Math.max(0.0, 1.0 - ((double) elapsed / (double) windowSec));
            double effective = current + (previous * prevWeight);
            if (effective + 1.0 > limit) {
                return Math.max(1L, windowSec - elapsed);
            }
            long updated = current + 1;
            long expiresAt = (updated == 1)
                    ? now + (windowSec * 2 + 5)
                    : store.get(currentKey).expiresAtEpochSec;
            store.put(currentKey, new CounterEntry(updated, expiresAt));
            return 0L;
        }

        private long getCount(String key, long now) {
            CounterEntry entry = store.get(key);
            if (entry == null || now > entry.expiresAtEpochSec) {
                store.remove(key);
                return 0L;
            }
            return entry.count;
        }

        private static void assertSameRedisClusterHashTag(String k1, String k2) {
            String tag1 = k1.substring(k1.indexOf('{'), k1.indexOf('}') + 1);
            String tag2 = k2.substring(k2.indexOf('{'), k2.indexOf('}') + 1);
            assertThat(tag1).isEqualTo(tag2).startsWith("{").endsWith("}");
        }

        private record CounterEntry(long count, long expiresAtEpochSec) {}
    }

    private static final class MutableClock extends Clock {
        private Instant current;

        MutableClock(Instant initial) {
            this.current = initial;
        }

        void advanceSeconds(long seconds) {
            this.current = this.current.plusSeconds(seconds);
        }

        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return current; }
    }
}

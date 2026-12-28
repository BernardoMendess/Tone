package com.tone.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.tone.dto.CatalogDtos;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.cache.Cache;
import org.springframework.cache.annotation.CachingConfigurer;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.serializer.GenericJackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.Jackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext;
import org.springframework.data.redis.serializer.StringRedisSerializer;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Map;

/**
 * Configures distributed Redis caching for multi-instance production ('spring.cache.type=redis')
 * with explicit typed JSON serializers (safe for Java records and BigDecimal without Java serialization)
 * and resilient error handling that degrades gracefully to the database on transient cache outages.
 * In dev/test ('spring.cache.type=simple'), Spring Boot auto-configures an in-memory ConcurrentMapCacheManager.
 */
@Configuration
public class CacheConfig implements CachingConfigurer {

    public static final String CACHE_CATALOG_FILTERS = "catalog-filters";
    public static final String CACHE_PLATFORM_SETTINGS = "platform-settings";

    private static final Logger log = LoggerFactory.getLogger(CacheConfig.class);

    @Bean
    @ConditionalOnProperty(name = "spring.cache.type", havingValue = "redis")
    public RedisCacheManager redisCacheManager(
            RedisConnectionFactory connectionFactory,
            @Value("${app.cache.key-prefix:tone:cache:}") String keyPrefix,
            @Value("${app.cache.default-ttl:PT10M}") Duration defaultTtl,
            @Value("${app.cache.catalog-filters-ttl:PT5M}") Duration catalogFiltersTtl,
            @Value("${app.cache.platform-settings-ttl:PT10M}") Duration platformSettingsTtl
    ) {
        ObjectMapper cacheMapper = new ObjectMapper();
        cacheMapper.registerModule(new JavaTimeModule());

        RedisCacheConfiguration baseConfig = RedisCacheConfiguration.defaultCacheConfig()
                .prefixCacheNameWith(keyPrefix)
                .disableCachingNullValues()
                .serializeKeysWith(RedisSerializationContext.SerializationPair.fromSerializer(
                        new StringRedisSerializer()))
                .serializeValuesWith(RedisSerializationContext.SerializationPair.fromSerializer(
                        new GenericJackson2JsonRedisSerializer(cacheMapper)))
                .entryTtl(defaultTtl);

        RedisCacheConfiguration catalogFiltersConfig = baseConfig
                .entryTtl(catalogFiltersTtl)
                .serializeValuesWith(RedisSerializationContext.SerializationPair.fromSerializer(
                        new Jackson2JsonRedisSerializer<>(cacheMapper, CatalogDtos.FilterOptionsDto.class)));

        RedisCacheConfiguration platformSettingsConfig = baseConfig
                .entryTtl(platformSettingsTtl)
                .serializeValuesWith(RedisSerializationContext.SerializationPair.fromSerializer(
                        new Jackson2JsonRedisSerializer<>(cacheMapper, BigDecimal.class)));

        return RedisCacheManager.builder(connectionFactory)
                .cacheDefaults(baseConfig)
                .withInitialCacheConfigurations(Map.of(
                        CACHE_CATALOG_FILTERS, catalogFiltersConfig,
                        CACHE_PLATFORM_SETTINGS, platformSettingsConfig
                ))
                .transactionAware()
                .build();
    }

    @Override
    public CacheErrorHandler errorHandler() {
        return new ResilientCacheErrorHandler();
    }

    static final class ResilientCacheErrorHandler implements CacheErrorHandler {
        @Override
        public void handleCacheGetError(RuntimeException ex, Cache cache, Object key) {
            log.warn("Falha ao ler cache '{}' (key={}); seguindo para o banco de dados: {}",
                    cache.getName(), key, ex.getMessage());
        }

        @Override
        public void handleCachePutError(RuntimeException ex, Cache cache, Object key, Object value) {
            log.warn("Falha ao gravar cache '{}' (key={}): {}",
                    cache.getName(), key, ex.getMessage());
        }

        @Override
        public void handleCacheEvictError(RuntimeException ex, Cache cache, Object key) {
            log.warn("Falha ao invalidar chave no cache '{}' (key={}): {}",
                    cache.getName(), key, ex.getMessage());
        }

        @Override
        public void handleCacheClearError(RuntimeException ex, Cache cache) {
            log.warn("Falha ao limpar cache '{}': {}", cache.getName(), ex.getMessage());
        }
    }
}

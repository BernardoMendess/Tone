package com.tone.config;

import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.provider.jdbctemplate.JdbcTemplateLockProvider;
import net.javacrumbs.shedlock.spring.annotation.EnableSchedulerLock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;

/**
 * Distributed lock configuration for {@code @Scheduled} jobs across multiple replicas.
 * Uses the PostgreSQL (or H2 PostgreSQL-mode in dev/test) {@code shedlock} table with DB server time
 * to eliminate clock skew across instances and runs at highest AOP precedence so lock rows commit
 * before any job transaction starts.
 */
@Configuration
@EnableSchedulerLock(
        defaultLockAtMostFor = "${app.scheduling.lock-at-most-for:PT5M}",
        order = Ordered.HIGHEST_PRECEDENCE
)
public class SchedulerLockConfig {

    @Bean
    public LockProvider lockProvider(DataSource dataSource) {
        return new JdbcTemplateLockProvider(
                JdbcTemplateLockProvider.Configuration.builder()
                        .withJdbcTemplate(new JdbcTemplate(dataSource))
                        .usingDbTime()
                        .build()
        );
    }
}

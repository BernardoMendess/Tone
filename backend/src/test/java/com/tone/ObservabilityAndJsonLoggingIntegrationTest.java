package com.tone;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.LoggingEvent;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tone.observability.CorrelationIdFilter;
import com.tone.observability.MdcTaskDecorator;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.boot.logging.logback.StructuredLogEncoder;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ObservabilityAndJsonLoggingIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MdcTaskDecorator mdcTaskDecorator;

    @Test
    void correlationIdFilterGeneratesPropagatesSanitizesAndClearsMdc() throws Exception {
        // 1. Request without correlation header generates a valid UUID and clears MDC afterward
        MvcResult generatedRes = mockMvc.perform(get("/api/products"))
                .andExpect(status().isOk())
                .andExpect(header().exists(CorrelationIdFilter.HEADER_TRACE_ID))
                .andExpect(header().exists(CorrelationIdFilter.HEADER_CORRELATION_ID))
                .andReturn();
        String generatedTraceId = generatedRes.getResponse().getHeader(CorrelationIdFilter.HEADER_TRACE_ID);
        assertThat(UUID.fromString(generatedTraceId)).isNotNull();
        assertThat(generatedRes.getResponse().getHeader(CorrelationIdFilter.HEADER_CORRELATION_ID))
                .isEqualTo(generatedTraceId);
        assertThat(MDC.get(CorrelationIdFilter.MDC_TRACE_ID)).isNull();

        // 2. Request with valid X-Correlation-Id echoes it and correlates it into RFC 9457 ProblemDetail
        String incomingTrace = "req-prod-9876543210";
        mockMvc.perform(get("/api/products/non-existent-slug-for-trace-test")
                        .header(CorrelationIdFilter.HEADER_CORRELATION_ID, incomingTrace))
                .andExpect(status().isNotFound())
                .andExpect(header().string(CorrelationIdFilter.HEADER_TRACE_ID, incomingTrace))
                .andExpect(header().string(CorrelationIdFilter.HEADER_CORRELATION_ID, incomingTrace))
                .andExpect(jsonPath("$.traceId").value(incomingTrace));
        assertThat(MDC.get(CorrelationIdFilter.MDC_TRACE_ID)).isNull();

        // 3. CRLF / log-injection attempt in header is rejected and replaced with a fresh UUID
        MvcResult sanitizedRes = mockMvc.perform(get("/api/products")
                        .header(CorrelationIdFilter.HEADER_CORRELATION_ID, "evil\r\nFAKE_LOG_ENTRY"))
                .andExpect(status().isOk())
                .andReturn();
        String sanitizedTrace = sanitizedRes.getResponse().getHeader(CorrelationIdFilter.HEADER_TRACE_ID);
        assertThat(sanitizedTrace).doesNotContain("\r").doesNotContain("\n").doesNotContain("FAKE_LOG_ENTRY");
        assertThat(UUID.fromString(sanitizedTrace)).isNotNull();
    }

    @Test
    void mdcTaskDecoratorPropagatesTraceIdAcrossAsyncThreadsWithoutLeaking() throws Exception {
        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            AtomicReference<String> seenInWorker = new AtomicReference<>();
            MDC.put(CorrelationIdFilter.MDC_TRACE_ID, "async-trace-12345678");
            Runnable decorated;
            try {
                decorated = mdcTaskDecorator.decorate(() ->
                        seenInWorker.set(MDC.get(CorrelationIdFilter.MDC_TRACE_ID)));
            } finally {
                MDC.clear();
            }

            Future<?> task = executor.submit(decorated);
            task.get(5, TimeUnit.SECONDS);
            assertThat(seenInWorker.get()).isEqualTo("async-trace-12345678");

            // Subsequent task on the same pooled thread must NOT see leaked MDC state
            String leaked = executor.submit(() -> MDC.get(CorrelationIdFilter.MDC_TRACE_ID)).get(5, TimeUnit.SECONDS);
            assertThat(leaked).isNull();
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void postgresAndProdProfilesConfigureLogstashJsonLoggingWithMdcTraceId() throws Exception {
        Properties postgresProps = loadYaml("application-postgres.yml");
        Properties prodProps = loadYaml("application-prod.yml");
        Properties devProps = loadYaml("application-dev.yml");

        // Verify profile properties for structured JSON logging & distributed Redis vs dev zero-config
        assertThat(postgresProps.getProperty("logging.structured.format.console")).isEqualTo("logstash");
        assertThat(prodProps.getProperty("logging.structured.format.console")).isEqualTo("logstash");
        assertThat(postgresProps.getProperty("spring.cache.type")).contains("redis");
        assertThat(prodProps.getProperty("spring.cache.type")).contains("redis");
        assertThat(postgresProps.getProperty("app.security.rate-limit-store")).contains("redis");
        assertThat(prodProps.getProperty("app.security.rate-limit-store")).contains("redis");

        assertThat(devProps.getProperty("logging.structured.format.console")).isNull();
        assertThat(devProps.getProperty("spring.cache.type")).contains("simple");
        assertThat(devProps.getProperty("app.security.rate-limit-store")).contains("memory");

        // Exercise Spring Boot 3.5's actual StructuredLogEncoder with Logstash JSON format & MDC traceId
        MockEnvironment env = new MockEnvironment()
                .withProperty("logging.structured.format.console", "logstash")
                .withProperty("logging.structured.json.add.service", "tone-api");

        LoggerContext loggerContext = new LoggerContext();
        loggerContext.setMDCAdapter(MDC.getMDCAdapter());
        loggerContext.putObject(Environment.class.getName(), env);
        StructuredLogEncoder encoder = new StructuredLogEncoder();
        encoder.setContext(loggerContext);
        encoder.setFormat("logstash");
        encoder.start();

        try {
            MDC.put(CorrelationIdFilter.MDC_TRACE_ID, "json-trace-42424242");
            MDC.put(CorrelationIdFilter.MDC_HTTP_METHOD, "POST");
            MDC.put(CorrelationIdFilter.MDC_REQUEST_PATH, "/api/checkout");

            Logger logger = loggerContext.getLogger("com.tone.observability.TestLogger");
            LoggingEvent event = new LoggingEvent(
                    Logger.FQCN, logger, Level.INFO, "Checkout processado", null, null);
            event.prepareForDeferredProcessing();

            String jsonLine = new String(encoder.encode(event), StandardCharsets.UTF_8).trim();
            JsonNode parsed = objectMapper.readTree(jsonLine);

            assertThat(parsed.get("@timestamp").asText()).isNotBlank();
            assertThat(parsed.get("level").asText()).isEqualTo("INFO");
            assertThat(parsed.get("logger_name").asText()).isEqualTo("com.tone.observability.TestLogger");
            assertThat(parsed.get("message").asText()).isEqualTo("Checkout processado");
            assertThat(parsed.get("traceId").asText()).isEqualTo("json-trace-42424242");
            assertThat(parsed.get("httpMethod").asText()).isEqualTo("POST");
            assertThat(parsed.get("requestPath").asText()).isEqualTo("/api/checkout");
            assertThat(parsed.get("service").asText()).isEqualTo("tone-api");
        } finally {
            MDC.clear();
            encoder.stop();
        }
    }

    private Properties loadYaml(String resourcePath) {
        YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource(resourcePath));
        Properties props = yaml.getObject();
        assertThat(props).isNotNull();
        return props;
    }
}

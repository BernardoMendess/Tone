package com.tone.observability;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Establishes a sanitized per-request correlation ID ({@code traceId}) in SLF4J MDC before
 * Spring Security filters execute, propagates it in response headers, emits a structured
 * request completion log without PII, and clears MDC unconditionally on completion.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class CorrelationIdFilter extends OncePerRequestFilter {

    public static final String MDC_TRACE_ID = "traceId";
    public static final String MDC_HTTP_METHOD = "httpMethod";
    public static final String MDC_REQUEST_PATH = "requestPath";
    public static final String MDC_USER_ID = "userId";

    public static final String HEADER_CORRELATION_ID = "X-Correlation-Id";
    public static final String HEADER_TRACE_ID = "X-Trace-Id";
    public static final String HEADER_REQUEST_ID = "X-Request-Id";

    // Strict allowlist prevents CRLF / log injection and unbounded header payloads
    private static final Pattern SAFE_TRACE_ID = Pattern.compile("^[a-zA-Z0-9._-]{8,64}$");

    private static final Logger log = LoggerFactory.getLogger(CorrelationIdFilter.class);

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String traceId = resolveTraceId(request);
        long startNanos = System.nanoTime();

        MDC.put(MDC_TRACE_ID, traceId);
        MDC.put(MDC_HTTP_METHOD, request.getMethod());
        MDC.put(MDC_REQUEST_PATH, request.getRequestURI());

        response.setHeader(HEADER_TRACE_ID, traceId);
        response.setHeader(HEADER_CORRELATION_ID, traceId);

        try {
            filterChain.doFilter(request, response);
        } finally {
            long durationMs = (System.nanoTime() - startNanos) / 1_000_000L;
            log.info("HTTP {} {} -> {} ({}ms)",
                    request.getMethod(),
                    request.getRequestURI(),
                    response.getStatus(),
                    durationMs);
            MDC.remove(MDC_TRACE_ID);
            MDC.remove(MDC_HTTP_METHOD);
            MDC.remove(MDC_REQUEST_PATH);
            MDC.remove(MDC_USER_ID);
        }
    }

    public static String resolveOrGenerate(String candidate) {
        if (candidate != null) {
            String trimmed = candidate.trim();
            if (SAFE_TRACE_ID.matcher(trimmed).matches()) {
                return trimmed;
            }
        }
        return UUID.randomUUID().toString();
    }

    private String resolveTraceId(HttpServletRequest request) {
        String[] headers = {HEADER_CORRELATION_ID, HEADER_TRACE_ID, HEADER_REQUEST_ID};
        for (String header : headers) {
            String value = request.getHeader(header);
            if (value != null && !value.isBlank()) {
                return resolveOrGenerate(value);
            }
        }
        return UUID.randomUUID().toString();
    }
}

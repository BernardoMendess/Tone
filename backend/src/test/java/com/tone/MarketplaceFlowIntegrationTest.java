package com.tone;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tone.audio.GuitarDemoSynthesizer;
import com.tone.domain.entity.PaymentSplit;
import com.tone.domain.enums.SplitStatus;
import com.tone.repository.PaymentSplitRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MarketplaceFlowIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private GuitarDemoSynthesizer synthesizer;
    @Autowired private PaymentSplitRepository paymentSplitRepository;

    @Test
    void fullMarketplaceLifecycleCoversAllCoreRequirements() throws Exception {
        // 1. RF01 + A4: Paginated cross-filtered catalog search
        MvcResult catalogRes = mockMvc.perform(get("/api/products")
                        .param("genre", "Worship")
                        .param("targetGear", "Line 6 Helix")
                        .param("pickupType", "SINGLE_COIL"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray())
                .andExpect(jsonPath("$.totalElements").isNumber())
                .andReturn();
        JsonNode products = objectMapper.readTree(catalogRes.getResponse().getContentAsString()).get("content");
        assertThat(products.size()).isGreaterThanOrEqualTo(1);
        String ac30Id = products.get(0).get("id").asText();

        // 2. RF02 + RNF03 + RNF04 + A6: Demo audio streaming with ResourceRegion & Range support
        mockMvc.perform(get("/api/audio/demo/" + ac30Id))
                .andExpect(status().isOk())
                .andExpect(header().exists("X-Audio-LUFS"))
                .andExpect(header().string("X-Audio-Protection", "COMPRESSED_PREVIEW_NO_RAW_IR"))
                .andExpect(header().string("Accept-Ranges", "bytes"));

        mockMvc.perform(get("/api/audio/demo/" + ac30Id).header("Range", "bytes=0-1023"))
                .andExpect(status().isPartialContent())
                .andExpect(header().exists("Content-Range"));

        // 3. Register a fresh buyer (10+ char password)
        String buyerToken = registerAndGetToken("Teste Comprador", "newbuyer@tone.com", "Secret1234!");

        // 4. RNF02 & RF05: Unpurchased buyer CANNOT presign download or submit a review
        mockMvc.perform(post("/api/library/downloads/" + ac30Id + "/presign")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/products/" + ac30Id + "/reviews")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("rating", 5, "comment", "Sem compra"))))
                .andExpect(status().isForbidden());

        // 5. RF06: Wishlist toggle
        mockMvc.perform(post("/api/wishlist/" + ac30Id + "/toggle")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.wishlisted").value(true));

        // 6. RF03 & RF13 & A1: Add to cart -> Idempotent PIX Checkout -> Sandbox Webhook confirmation
        mockMvc.perform(post("/api/cart/" + ac30Id)
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(1));

        String checkoutKey = UUID.randomUUID().toString();
        MvcResult checkoutRes = mockMvc.perform(post("/api/checkout")
                        .header("Authorization", "Bearer " + buyerToken)
                        .header("Idempotency-Key", checkoutKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("paymentMethod", "PIX"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING_PAYMENT"))
                .andExpect(jsonPath("$.pixCopyPaste").isNotEmpty())
                .andExpect(jsonPath("$.splits").doesNotExist())
                .andExpect(jsonPath("$.platformFeeTotal").doesNotExist())
                .andReturn();

        JsonNode orderJson = objectMapper.readTree(checkoutRes.getResponse().getContentAsString());
        String orderId = orderJson.get("id").asText();
        assertThat(orderJson.get("pixCopyPaste").asText()).startsWith("000201");

        List<PaymentSplit> scheduledSplits = paymentSplitRepository.findByOrderIdWithCreator(UUID.fromString(orderId));
        assertThat(scheduledSplits).hasSize(1);
        assertThat(scheduledSplits.getFirst().getTakeRatePercent()).isEqualByComparingTo("15.00");

        // Confirm PIX payment via isolated dev/test sandbox endpoint (C1)
        mockMvc.perform(post("/api/sandbox/orders/" + orderId + "/confirm-payment")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PAID"))
                .andExpect(jsonPath("$.splits").doesNotExist());

        List<PaymentSplit> settledSplits = paymentSplitRepository.findByOrderIdWithCreator(UUID.fromString(orderId));
        assertThat(settledSplits).hasSize(1);
        assertThat(settledSplits.getFirst().getStatus()).isEqualTo(SplitStatus.SETTLED);

        // 7. RF04 & RNF02 & B6: Single-use presigned URL download + tampered & replay rejected!
        MvcResult presignRes = mockMvc.perform(post("/api/library/downloads/" + ac30Id + "/presign")
                        .header("Authorization", "Bearer " + buyerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.downloadUrl").isNotEmpty())
                .andReturn();
        String fullDownloadUrl = objectMapper.readTree(presignRes.getResponse().getContentAsString())
                .get("downloadUrl").asText();
        String relativePath = fullDownloadUrl.substring(fullDownloadUrl.indexOf("/api/downloads/presigned"));

        mockMvc.perform(get(relativePath))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("attachment")));

        // Replay of single-use presigned link must be rejected
        mockMvc.perform(get(relativePath))
                .andExpect(status().isForbidden());

        // Tampered signature must be rejected
        mockMvc.perform(get(relativePath + "TAMPERED"))
                .andExpect(status().isForbidden());

        // 8. RF05: Verified buyer CAN submit a review
        mockMvc.perform(post("/api/products/" + ac30Id + "/reviews")
                        .header("Authorization", "Bearer " + buyerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("rating", 5, "comment", "Timbre excelente no Helix!"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.verifiedPurchase").value(true));

        // 9. RF12 + RF07 + RF09: Creator curation approval, product creation & version update
        String applicantToken = registerAndGetToken("Novo Criador", "newcreator@tone.com", "Secret1234!");
        MvcResult applyRes = mockMvc.perform(post("/api/creator/apply")
                        .header("Authorization", "Bearer " + applicantToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "displayName", "Studio Alpha Tones",
                                "bio", "Criador de timbres valvulados de estúdio.",
                                "mainGear", "Line 6 Helix",
                                "pixKey", "alpha@pix.com"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn();
        String creatorProfileId = objectMapper.readTree(applyRes.getResponse().getContentAsString()).get("id").asText();

        String adminToken = loginAndGetToken("admin@tone.com", "Admin@123");
        mockMvc.perform(post("/api/admin/creators/" + creatorProfileId + "/approve")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"));

        // Approved creator publishes a new product (RF07)
        byte[] wavDemo = synthesizer.synthesizeDemoWav(GuitarDemoSynthesizer.ToneProfile.BOUTIQUE_CLEAN);
        MockMultipartFile patchPart = new MockMultipartFile(
                "patchFile", "Alpha_Clean.hlx", "application/octet-stream",
                "{\"patch\":\"alpha\"}".getBytes(StandardCharsets.UTF_8));
        MockMultipartFile demoPart = new MockMultipartFile(
                "demoAudioFile", "alpha_demo.wav", "audio/wav", wavDemo);

        MvcResult createdProdRes = mockMvc.perform(multipart("/api/creator/products")
                        .file(patchPart)
                        .file(demoPart)
                        .param("title", "Alpha Boutique Clean")
                        .param("description", "Preset limpo boutique para Helix")
                        .param("price", "39.90")
                        .param("productType", "PATCH")
                        .param("genre", "Blues")
                        .param("targetGear", "Line 6 Helix")
                        .param("sourceGear", "Fender Deluxe Reverb")
                        .param("pickupType", "SINGLE_COIL")
                        .header("Authorization", "Bearer " + applicantToken))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.currentVersion").value("1.0.0"))
                .andReturn();
        String newProductId = objectMapper.readTree(createdProdRes.getResponse().getContentAsString()).get("id").asText();

        // Creator uploads v1.1.0 update (RF09)
        MockMultipartFile patchV2 = new MockMultipartFile(
                "patchFile", "Alpha_Clean_v1.1.hlx", "application/octet-stream",
                "{\"patch\":\"alpha-v1.1\"}".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/creator/products/" + newProductId + "/versions")
                        .file(patchV2)
                        .param("versionNumber", "1.1.0")
                        .param("changelog", "Ajuste de headroom")
                        .header("Authorization", "Bearer " + applicantToken))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.versionNumber").value("1.1.0"));

        // 10. RF10 + C5: Approved seeded creator checks Financial Dashboard and requests idempotent PIX payout
        String lucasToken = loginAndGetToken("lucas@tone.com", "Creator@123");
        MvcResult dashRes = mockMvc.perform(get("/api/creator/dashboard")
                        .header("Authorization", "Bearer " + lucasToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalSalesCount").isNumber())
                .andExpect(jsonPath("$.grossRevenue").isNumber())
                .andExpect(jsonPath("$.platformFeeRetained").isNumber())
                .andExpect(jsonPath("$.availableBalance").isNumber())
                .andReturn();
        double available = objectMapper.readTree(dashRes.getResponse().getContentAsString()).get("availableBalance").asDouble();
        assertThat(available).isGreaterThan(10.0);

        mockMvc.perform(post("/api/creator/payouts")
                        .header("Authorization", "Bearer " + lucasToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("amount", 10.00))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PROCESSING"))
                .andExpect(jsonPath("$.pixKey").value("lucas@tone.com"));

        // Overdraft payout must fail with 422 Unprocessable Entity
        mockMvc.perform(post("/api/creator/payouts")
                        .header("Authorization", "Bearer " + lucasToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("amount", 99999.00))))
                .andExpect(status().isUnprocessableEntity());

        // 11. RF08 + RF04: Seeded buyer purchased Heavy Studio Essentials Bundle -> all 3 included patches unlocked
        String seededBuyerToken = loginAndGetToken("buyer@tone.com", "Buyer@123");
        MvcResult libRes = mockMvc.perform(get("/api/library")
                        .header("Authorization", "Bearer " + seededBuyerToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode library = objectMapper.readTree(libRes.getResponse().getContentAsString());
        assertThat(library.size()).isGreaterThanOrEqualTo(5);
    }

    private String registerAndGetToken(String name, String email, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "fullName", name, "email", email, "password", password
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("token").asText();
    }

    private String loginAndGetToken(String email, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email, "password", password
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("token").asText();
    }
}

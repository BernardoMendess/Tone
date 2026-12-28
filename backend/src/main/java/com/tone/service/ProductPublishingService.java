package com.tone.service;

import com.tone.audio.AudioProcessingService;
import com.tone.audio.ProcessedAudio;
import com.tone.domain.entity.CreatorProfile;
import com.tone.domain.entity.Product;
import com.tone.domain.entity.ProductVersion;
import com.tone.domain.enums.ProductType;
import com.tone.dto.CatalogDtos;
import com.tone.dto.CreatorDtos;
import com.tone.dto.PageResponse;
import com.tone.exception.ApiException;
import com.tone.repository.BundleItemRepository;
import com.tone.repository.ProductRepository;
import com.tone.repository.ProductVersionRepository;
import com.tone.service.mapper.ProductCardMapper;
import com.tone.storage.FileStorageService;
import com.tone.storage.StorageSupport;
import com.tone.storage.StoredObject;
import com.tone.upload.UploadPolicy;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class ProductPublishingService {

    private static final BigDecimal MIN_BUNDLE_PRICE = new BigDecimal("5.00");

    private final CreatorProfileService creatorProfileService;
    private final ProductRepository productRepository;
    private final ProductVersionRepository productVersionRepository;
    private final BundleItemRepository bundleItemRepository;
    private final FileStorageService fileStorageService;
    private final AudioProcessingService audioProcessingService;
    private final UploadPolicy uploadPolicy;
    private final ProductCardMapper productCardMapper;
    private final TransactionTemplate transactionTemplate;

    public ProductPublishingService(
            CreatorProfileService creatorProfileService,
            ProductRepository productRepository,
            ProductVersionRepository productVersionRepository,
            BundleItemRepository bundleItemRepository,
            FileStorageService fileStorageService,
            AudioProcessingService audioProcessingService,
            UploadPolicy uploadPolicy,
            ProductCardMapper productCardMapper,
            TransactionTemplate transactionTemplate
    ) {
        this.creatorProfileService = creatorProfileService;
        this.productRepository = productRepository;
        this.productVersionRepository = productVersionRepository;
        this.bundleItemRepository = bundleItemRepository;
        this.fileStorageService = fileStorageService;
        this.audioProcessingService = audioProcessingService;
        this.uploadPolicy = uploadPolicy;
        this.productCardMapper = productCardMapper;
        this.transactionTemplate = transactionTemplate;
    }

    @CacheEvict(cacheNames = "catalog-filters", allEntries = true)
    public CatalogDtos.ProductCardDto createProduct(
            UUID userId,
            CreatorDtos.CreateProductForm form,
            MultipartFile patchFile,
            MultipartFile demoAudioFile
    ) throws IOException {
        creatorProfileService.requireApprovedCreator(userId);

        if (form.productType() == ProductType.BUNDLE) {
            throw ApiException.badRequest("Use o endpoint de Pacotes (Bundles) para criar pacotes promocionais.");
        }

        // A3: Validate upload extensions, sizes, and magic bytes before touching audio DSP or storage
        uploadPolicy.validatePatch(patchFile);
        uploadPolicy.validateAudio(demoAudioFile);

        // Execute CPU-heavy DSP and storage uploads outside any DB transaction to preserve JDBC pool health
        ProcessedAudio processedDemo = audioProcessingService.processDemoAudio(
                demoAudioFile.getBytes(),
                demoAudioFile.getOriginalFilename()
        );
        StoredObject storedDemo = fileStorageService.storePrivateFile(
                "demos",
                "demo." + processedDemo.extension(),
                processedDemo.bytes(),
                processedDemo.contentType()
        );

        String safePatchFilename = StorageSupport.sanitizeFilename(patchFile.getOriginalFilename());
        StoredObject storedPatch;
        try (InputStream patchStream = patchFile.getInputStream()) {
            storedPatch = fileStorageService.storePrivateFile(
                    "patches",
                    safePatchFilename,
                    patchStream,
                    patchFile.getSize(),
                    "application/octet-stream"
            );
        } catch (IOException | RuntimeException ex) {
            fileStorageService.deleteQuietly(storedDemo.storageKey());
            throw ex;
        }

        String versionLabel = (form.version() == null || form.version().isBlank()) ? "1.0.0" : form.version().trim();

        try {
            return transactionTemplate.execute(status -> {
                CreatorProfile creator = creatorProfileService.requireApprovedCreator(userId);

                Product product = new Product();
                product.setCreator(creator);
                product.setTitle(form.title().trim());
                product.setSlug(SlugUtils.generateUnique(form.title(), productRepository::existsBySlug));
                product.setDescription(form.description().trim());
                product.setPrice(form.price().setScale(2, RoundingMode.HALF_UP));
                product.setProductType(form.productType());
                product.setGenre(form.genre().trim());
                product.setTargetGear(form.targetGear().trim());
                product.setSourceGear(form.sourceGear().trim());
                product.setPickupType(form.pickupType());
                product.setTags(form.tags() != null ? form.tags().trim() : "");
                product.setVideoUrl(form.videoUrl() != null && !form.videoUrl().isBlank() ? form.videoUrl().trim() : null);
                product.setDemoAudioKey(storedDemo.storageKey());
                product.setDemoDurationSeconds(processedDemo.durationSeconds());
                product.setDemoLoudnessLufs(processedDemo.normalizedLufs());
                product.setDemoBitrateKbps(processedDemo.effectiveBitrateKbps());
                product.setCurrentVersion(versionLabel);
                product.setActive(true);
                product = productRepository.save(product);

                ProductVersion version = new ProductVersion();
                version.setProduct(product);
                version.setVersionNumber(versionLabel);
                version.setChangelog("Lançamento inicial do timbre.");
                version.setPatchFileKey(storedPatch.storageKey());
                version.setOriginalFilename(safePatchFilename);
                version.setFileSizeBytes(storedPatch.sizeBytes());
                version.setChecksumSha256(storedPatch.sha256Checksum());
                productVersionRepository.save(version);

                return productCardMapper.toCard(product);
            });
        } catch (RuntimeException ex) {
            fileStorageService.deleteQuietly(storedDemo.storageKey());
            fileStorageService.deleteQuietly(storedPatch.storageKey());
            throw ex;
        }
    }

    /**
     * M6: Anti-IDOR listing update — ownership enforced directly in repository query,
     * preserving bundle promotional price & active-item invariants.
     */
    @Transactional
    @CacheEvict(cacheNames = "catalog-filters", allEntries = true)
    public CatalogDtos.ProductCardDto updateProduct(UUID userId, UUID productId, CreatorDtos.UpdateProductRequest req) {
        creatorProfileService.requireApprovedCreator(userId);
        Product product = productRepository.findOwnedBy(productId, userId)
                .orElseThrow(() -> ApiException.notFound("Timbre não encontrado."));

        if (product.getProductType() == ProductType.BUNDLE) {
            if (Boolean.TRUE.equals(req.active()) && bundleItemRepository.countInactiveItemsInBundle(product.getId()) > 0) {
                throw ApiException.unprocessable(
                        "Não é possível ativar um pacote que contém timbres inativos. Reative os timbres individuais primeiro.");
            }
            if (req.price() != null) {
                if (req.price().compareTo(MIN_BUNDLE_PRICE) < 0) {
                    throw ApiException.badRequest("O preço mínimo de um pacote promocional é R$ 5,00.");
                }
                BigDecimal sumIndividual = bundleItemRepository.aggregateByBundleIds(List.of(product.getId()))
                        .stream()
                        .findFirst()
                        .map(BundleItemRepository.BundleAggregate::getOriginalPrice)
                        .orElse(BigDecimal.ZERO);
                if (sumIndividual.compareTo(BigDecimal.ZERO) > 0 && req.price().compareTo(sumIndividual) >= 0) {
                    throw ApiException.badRequest(String.format(
                            "O preço promocional do pacote (R$ %.2f) deve ser menor que a soma dos itens individuais (R$ %.2f).",
                            req.price(), sumIndividual
                    ));
                }
            }
        } else {
            if (req.price() != null && req.price().compareTo(product.getPrice()) < 0) {
                validateActiveBundlesAllowNewItemPrice(product, req.price());
            }
        }

        product.updateListing(
                req.title(),
                req.description(),
                req.price(),
                req.genre(),
                req.targetGear(),
                req.sourceGear(),
                req.pickupType(),
                req.tags(),
                req.videoUrl(),
                req.active()
        );
        Product saved = productRepository.save(product);
        if (saved.getProductType() != ProductType.BUNDLE && !saved.isActive()) {
            productRepository.deactivateBundlesContainingProduct(saved.getId());
        }
        return productCardMapper.toCard(saved);
    }

    /**
     * M6: Soft-delete listing (existing buyers retain lifetime access in their Digital Library).
     * Automatically pauses any active promotional bundles that included this item.
     */
    @Transactional
    @CacheEvict(cacheNames = "catalog-filters", allEntries = true)
    public void deactivateProduct(UUID userId, UUID productId) {
        creatorProfileService.requireApprovedCreator(userId);
        Product product = productRepository.findOwnedBy(productId, userId)
                .orElseThrow(() -> ApiException.notFound("Timbre não encontrado."));
        product.deactivate();
        productRepository.save(product);
        if (product.getProductType() != ProductType.BUNDLE) {
            productRepository.deactivateBundlesContainingProduct(product.getId());
        }
    }

    private void validateActiveBundlesAllowNewItemPrice(Product item, BigDecimal newPrice) {
        var activeLinks = bundleItemRepository.findActiveBundlesContainingProduct(item.getId());
        if (activeLinks.isEmpty()) {
            return;
        }
        List<UUID> bundleIds = activeLinks.stream().map(bi -> bi.getBundle().getId()).distinct().toList();
        Map<UUID, BigDecimal> sumByBundle = bundleItemRepository.aggregateByBundleIds(bundleIds).stream()
                .collect(Collectors.toMap(
                        BundleItemRepository.BundleAggregate::getBundleId,
                        BundleItemRepository.BundleAggregate::getOriginalPrice
                ));
        for (var link : activeLinks) {
            Product bundle = link.getBundle();
            BigDecimal currentSum = sumByBundle.getOrDefault(bundle.getId(), BigDecimal.ZERO);
            BigDecimal projectedSum = currentSum.subtract(item.getPrice()).add(newPrice);
            if (bundle.getPrice().compareTo(projectedSum) >= 0) {
                throw ApiException.unprocessable(String.format(
                        "Reduzir este preço para R$ %.2f deixaria o pacote ativo '%s' (R$ %.2f) sem desconto em relação à soma individual (R$ %.2f). Ajuste ou pause o pacote antes.",
                        newPrice, bundle.getTitle(), bundle.getPrice(), projectedSum
                ));
            }
        }
    }

    @Transactional(readOnly = true)
    public PageResponse<CatalogDtos.ProductCardDto> getMyProducts(UUID userId, Pageable pageable) {
        CreatorProfile creator = creatorProfileService.requireApprovedCreator(userId);
        Pageable effective = PageRequest.of(
                pageable.getPageNumber(),
                Math.min(pageable.getPageSize(), 100),
                Sort.by(Sort.Direction.DESC, "createdAt")
        );
        Page<Product> page = productRepository.findByCreatorId(creator.getId(), effective);
        List<CatalogDtos.ProductCardDto> cards = productCardMapper.toCards(page.getContent());
        return PageResponse.of(cards, page);
    }
}

import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/services/api.service';
import { AudioPlayerService } from '../../core/services/audio-player.service';
import { AuthService } from '../../core/services/auth.service';
import { CartService } from '../../core/services/cart.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { ToastService } from '../../core/services/toast.service';
import { PendingActionService } from '../../core/services/pending-action.service';
import { PICKUP_LABELS, ProductDetail, formatBRL } from '../../core/models';
import { productToAudioTrack } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';
import { ProductAudioDeckComponent } from './product-audio-deck.component';
import { ProductPurchaseCardComponent } from './product-purchase-card.component';
import { ProductReviewsSectionComponent } from './product-reviews-section.component';

@Component({
  selector: 'app-product-detail-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    ProductAudioDeckComponent,
    ProductPurchaseCardComponent,
    ProductReviewsSectionComponent
  ],
  template: `
    <div class="container detail-wrap" [class.with-mobile-bar]="detail() && !detail()!.ownedByCurrentUser">
      @if (loading()) {
        <div class="detail-grid">
          <div class="main-col">
            <div class="skeleton sk-deck card"></div>
            <div class="skeleton sk-specs card"></div>
          </div>
          <div class="skeleton sk-buy card"></div>
        </div>
      } @else if (errorMessage()) {
        <div class="empty-state error-state">
          <h3>Não foi possível carregar este timbre</h3>
          <p>{{ errorMessage() }}</p>
          <div class="btn-row center-row">
            <button type="button" class="btn btn-primary" (click)="reloadCurrent()">Tentar novamente</button>
            <a routerLink="/" class="btn btn-outline">Voltar ao catálogo</a>
          </div>
        </div>
      } @else {
        @if (detail(); as d) {
        <div class="top-nav-row">
          <button type="button" class="back-btn" (click)="goBack()">← Voltar</button>
          <nav class="breadcrumb" aria-label="Caminho de navegação">
            <a routerLink="/">Catálogo</a>
            <span aria-hidden="true">/</span>
            <a routerLink="/" [queryParams]="{ genre: d.product.genre }">{{ d.product.genre }}</a>
            <span aria-hidden="true">/</span>
            <span class="current" aria-current="page">{{ d.product.title }}</span>
          </nav>
        </div>

        <div class="detail-grid">
          <div class="main-col">
            <app-product-audio-deck [product]="d.product"></app-product-audio-deck>

            <!-- Rig Specs & Description -->
            <section class="card pad">
              <h2>Especificações do Rig</h2>
              <div class="rig-grid mono">
                <div class="rig-cell">
                  <span class="label">Equipamento de destino</span>
                  <strong>{{ d.product.targetGear }}</strong>
                </div>
                <div class="rig-cell">
                  <span class="label">Amplificador / Origem</span>
                  <strong>{{ d.product.sourceGear }}</strong>
                </div>
                <div class="rig-cell">
                  <span class="label">Captação recomendada</span>
                  <strong>{{ pickupLabels[d.product.pickupType] }}</strong>
                </div>
                <div class="rig-cell">
                  <span class="label">Gênero musical</span>
                  <strong>{{ d.product.genre }}</strong>
                </div>
              </div>

              <div class="desc-block">
                <h3>Sobre o timbre</h3>
                <p>{{ d.product.description }}</p>
              </div>

              @if (d.product.tags.length > 0) {
                <div class="tag-row">
                  @for (t of d.product.tags; track t) {
                    <a routerLink="/" [queryParams]="{ q: t }" class="badge tag-link">#{{ t }}</a>
                  }
                </div>
              }
            </section>

            <!-- Optional Video Demo -->
            @if (embedVideoUrl(); as vUrl) {
              <section class="card pad">
                <h2>Demonstração em vídeo</h2>
                <div class="video-frame">
                  <iframe
                    [src]="vUrl"
                    frameborder="0"
                    allowfullscreen
                    sandbox="allow-scripts allow-same-origin allow-presentation"
                    referrerpolicy="strict-origin-when-cross-origin"
                    title="Vídeo de demonstração"
                  ></iframe>
                </div>
              </section>
            } @else if (d.videoUrl) {
              <section class="card pad">
                <h2>Demonstração em vídeo</h2>
                <a [href]="d.videoUrl" target="_blank" rel="noopener noreferrer" class="btn btn-outline">
                  Assistir demonstração no YouTube ↗
                </a>
              </section>
            }

            <!-- Included Bundle Items -->
            @if (d.bundleItems.length > 0) {
              <section class="card pad">
                <h2>Timbres incluídos neste pacote ({{ d.bundleItems.length }})</h2>
                <div class="bundle-list">
                  @for (item of d.bundleItems; track item.id) {
                    <div class="bundle-row">
                      <button
                        type="button"
                        class="mini-play"
                        [disabled]="!item.demoAudioUrl"
                        (click)="playSubItem(item)"
                        [attr.aria-label]="player.isTrackPlaying(item.id) ? 'Pausar ' + item.title : 'Ouvir ' + item.title"
                      >
                        {{ player.isTrackPlaying(item.id) ? '❚❚' : '▶' }}
                      </button>
                      <div class="bundle-info">
                        <a [routerLink]="['/tones', item.slug]" class="b-title">{{ item.title }}</a>
                        <div class="b-sub mono">{{ item.targetGear }} · {{ item.sourceGear }}</div>
                      </div>
                      <span class="mono muted">{{ fmtPrice(item.price) }}</span>
                    </div>
                  }
                </div>
              </section>
            }

            <!-- Version History -->
            @if (d.versions.length > 0) {
              <section class="card pad">
                <h2>Histórico de atualizações</h2>
                <div class="version-list">
                  @for (v of d.versions; track v.id) {
                    <div class="version-item">
                      <div class="v-head">
                        <span class="badge badge-dark">v{{ v.versionNumber }}</span>
                        <span class="mono v-file">{{ v.originalFilename }}</span>
                        <span class="mono muted">{{ (v.fileSizeBytes / 1024) | number:'1.1-1' }} KB</span>
                      </div>
                      <p class="v-log">{{ v.changelog }}</p>
                    </div>
                  }
                </div>
              </section>
            }

            <!-- Verified Reviews -->
            <app-product-reviews-section
              [productId]="d.product.id"
              [reviews]="d.reviews"
              [canReview]="d.canReview"
              (reviewSubmitted)="reloadCurrent()"
            ></app-product-reviews-section>
          </div>

          <app-product-purchase-card
            [product]="d.product"
            [owned]="d.ownedByCurrentUser"
            [inCart]="cart.productIds().has(d.product.id)"
            [wishlisted]="wishlist.ids().has(d.product.id)"
            [busyBuyNow]="busyBuyNow()"
            [busyCart]="busyCart()"
            [busyWish]="busyWish()"
            (buyNow)="buyNow(d.product.id, d.product.title)"
            (addToCart)="addToCart(d.product.id, d.product.title)"
            (toggleWish)="toggleWish(d.product.id, d.product.title)"
          ></app-product-purchase-card>
        </div>

        <!-- Sticky Mobile Purchase Bar (visible < 960px) -->
        <div class="mobile-buy-bar" [class.above-player]="!!player.currentTrack()">
          <div class="mbb-price">
            @if (d.product.originalBundlePrice) {
              <span class="old-p mono">{{ fmtPrice(d.product.originalBundlePrice) }}</span>
            }
            <strong class="mono">{{ fmtPrice(d.product.price) }}</strong>
          </div>

          @if (d.ownedByCurrentUser) {
            <a routerLink="/library" class="btn btn-accent">Baixar na Biblioteca</a>
          } @else {
            <div class="mbb-actions">
              @if (cart.productIds().has(d.product.id)) {
                <a routerLink="/checkout" class="btn btn-outline btn-sm">Carrinho</a>
              } @else {
                <button type="button" class="btn btn-outline btn-sm" [disabled]="busyCart()" (click)="addToCart(d.product.id, d.product.title)">
                  + Carrinho
                </button>
              }
              <button type="button" class="btn btn-accent" [disabled]="busyBuyNow()" (click)="buyNow(d.product.id, d.product.title)">
                {{ busyBuyNow() ? 'Abrindo...' : 'Comprar agora' }}
              </button>
            </div>
          }
        </div>
        }
      }
    </div>
  `,
  styles: [`
    .detail-wrap {
      padding-top: 20px;
      &.with-mobile-bar {
        @media (max-width: 959px) { padding-bottom: 84px; }
      }
    }
    .top-nav-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
      .breadcrumb { margin-bottom: 0; }
    }
    .back-btn {
      padding: 6px 10px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      color: var(--ink-secondary);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      &:hover { background: var(--bg-subtle); color: var(--ink); }
    }
    .detail-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 20px;
      align-items: start;
      @media (min-width: 960px) {
        grid-template-columns: 1fr 336px;
        gap: 24px;
      }
    }
    .main-col { display: flex; flex-direction: column; gap: 18px; }
    .sk-deck { height: 220px; }
    .sk-specs { height: 240px; }
    .sk-buy { height: 320px; }
    .center-row { justify-content: center; }

    h2 { margin: 0 0 14px; font-size: 16px; font-weight: 600; }
    h3 { margin: 16px 0 6px; font-size: 14px; font-weight: 600; }

    .rig-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      @media (min-width: 520px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .rig-cell {
      padding: 12px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      .label { display: block; font-size: 10.5px; color: var(--ink-muted); text-transform: uppercase; margin-bottom: 4px; }
      strong { font-size: 13px; color: var(--ink); }
    }
    .desc-block p { margin: 0; color: var(--ink-secondary); white-space: pre-line; line-height: 1.6; }
    .tag-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
    .tag-link:hover { border-color: var(--ink-muted); color: var(--ink); }

    .video-frame {
      position: relative;
      padding-bottom: 56.25%;
      height: 0;
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: #000;
      iframe { position: absolute; inset: 0; width: 100%; height: 100%; }
    }

    .bundle-list { display: flex; flex-direction: column; gap: 8px; }
    .bundle-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .mini-play {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      cursor: pointer;
      font-size: 12px;
      flex-shrink: 0;
      &:hover:not(:disabled) { background: var(--bg-dark); color: #fff; }
      &:disabled { opacity: 0.4; cursor: not-allowed; }
    }
    .bundle-info { flex: 1; min-width: 0; }
    .b-title { font-weight: 600; font-size: 13.5px; display: block; &:hover { color: var(--accent); } }
    .b-sub { font-size: 11.5px; color: var(--ink-muted); }

    .version-list { display: flex; flex-direction: column; gap: 12px; }
    .version-item {
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
      &:last-child { border-bottom: none; padding-bottom: 0; }
    }
    .v-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; }
    .v-file { font-size: 12.5px; font-weight: 500; }
    .v-log { margin: 0; font-size: 13.5px; color: var(--ink-secondary); }

    .mobile-buy-bar {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 85;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 16px;
      background: rgba(255, 255, 255, 0.97);
      backdrop-filter: blur(8px);
      border-top: 1px solid var(--border);
      box-shadow: 0 -4px 16px rgba(17, 18, 21, 0.08);
      &.above-player { bottom: 70px; }
      @media (min-width: 960px) { display: none; }
    }
    .mbb-price {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
      .old-p { font-size: 11px; color: var(--ink-muted); text-decoration: line-through; }
      strong { font-size: 18px; }
    }
    .mbb-actions { display: flex; align-items: center; gap: 8px; }
  `]
})
export class ProductDetailPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(ApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly pendingAction = inject(PendingActionService);
  readonly player = inject(AudioPlayerService);
  readonly cart = inject(CartService);
  readonly wishlist = inject(WishlistService);

  readonly detail = signal<ProductDetail | null>(null);
  readonly loading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly embedVideoUrl = signal<SafeResourceUrl | null>(null);
  readonly busyBuyNow = signal(false);
  readonly busyCart = signal(false);
  readonly busyWish = signal(false);

  readonly pickupLabels = PICKUP_LABELS;
  readonly fmtPrice = formatBRL;

  private currentSlug = '';

  ngOnInit(): void {
    this.route.paramMap.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(params => {
      const slug = params.get('slug');
      if (slug) {
        this.currentSlug = slug;
        this.loadDetail(slug);
      }
    });
  }

  reloadCurrent(): void {
    if (this.currentSlug) this.loadDetail(this.currentSlug);
  }

  goBack(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate(['/']);
    }
  }

  loadDetail(slug: string): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.api.getProductDetail(slug).subscribe({
      next: d => {
        this.detail.set(d);
        this.embedVideoUrl.set(this.toYoutubeEmbed(d.videoUrl));
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.detail.set(null);
        this.errorMessage.set(humanizeHttpError(err, 'Timbre não encontrado ou indisponível.'));
      }
    });
  }

  playSubItem(p: ProductDetail['product']): void {
    const track = productToAudioTrack(p);
    if (track) this.player.playTrack(track);
  }

  addToCart(productId: string, title: string): void {
    if (this.busyCart()) return;
    if (!this.auth.isLoggedIn()) {
      this.pendingAction.set({ type: 'add-to-cart', productId, productTitle: title });
      this.router.navigate(['/auth'], { queryParams: { redirect: this.router.url } });
      return;
    }
    this.busyCart.set(true);
    this.cart.add(productId).subscribe({
      next: () => {
        this.busyCart.set(false);
        this.toast.show(`"${title}" adicionado ao carrinho!`, 'success');
      },
      error: err => {
        this.busyCart.set(false);
        this.toast.show(humanizeHttpError(err, 'Erro ao adicionar ao carrinho.'), 'error');
      }
    });
  }

  buyNow(productId: string, title: string): void {
    if (this.busyBuyNow()) return;
    if (!this.auth.isLoggedIn()) {
      this.pendingAction.set({ type: 'buy-now', productId, productTitle: title });
      this.router.navigate(['/auth'], { queryParams: { redirect: '/checkout' } });
      return;
    }
    if (this.cart.productIds().has(productId)) {
      this.router.navigate(['/checkout']);
      return;
    }
    this.busyBuyNow.set(true);
    this.cart.add(productId).subscribe({
      next: () => {
        this.busyBuyNow.set(false);
        this.router.navigate(['/checkout']);
      },
      error: err => {
        this.busyBuyNow.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível iniciar a compra.'), 'error');
      }
    });
  }

  toggleWish(productId: string, title: string): void {
    if (this.busyWish()) return;
    if (!this.auth.isLoggedIn()) {
      this.pendingAction.set({ type: 'toggle-wishlist', productId, productTitle: title });
      this.router.navigate(['/auth'], { queryParams: { redirect: this.router.url } });
      return;
    }
    this.busyWish.set(true);
    this.wishlist.toggle(productId).subscribe({
      next: res => {
        this.busyWish.set(false);
        this.toast.show(res.wishlisted ? 'Salvo nos favoritos.' : 'Removido dos favoritos.');
      },
      error: err => {
        this.busyWish.set(false);
        this.toast.show(humanizeHttpError(err, 'Erro ao atualizar favoritos.'), 'error');
      }
    });
  }

  private toYoutubeEmbed(url: string | null): SafeResourceUrl | null {
    if (!url) return null;
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      let videoId: string | null = null;
      if (host === 'youtu.be') {
        videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || null;
      } else if (host === 'youtube.com' || host === 'www.youtube.com') {
        videoId = parsed.searchParams.get('v');
      }
      if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
      return this.sanitizer.bypassSecurityTrustResourceUrl(`https://www.youtube.com/embed/${videoId}`);
    } catch {
      return null;
    }
  }
}

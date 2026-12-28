import { ChangeDetectionStrategy, Component, Input, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  PICKUP_LABELS,
  ProductCard,
  ProductType,
  formatBRL,
  formatDuration
} from '../../core/models';
import { AudioPlayerService, AudioTrack } from '../../core/services/audio-player.service';
import { AuthService } from '../../core/services/auth.service';
import { CartService } from '../../core/services/cart.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { ToastService } from '../../core/services/toast.service';
import { PendingActionService } from '../../core/services/pending-action.service';
import { PRODUCT_TYPE_SHORT_LABELS, productToAudioTrack } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-tone-card',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="tone-card card" [class.playing]="player.isTrackActive(product.id)">
      <!-- Audio-First Top Strip -->
      <div class="audio-strip">
        <button
          type="button"
          class="play-trigger"
          [class.active]="player.isTrackPlaying(product.id)"
          [disabled]="!product.demoAudioUrl"
          (click)="onPlay()"
          [attr.aria-label]="player.isTrackPlaying(product.id) ? 'Pausar demonstração de ' + product.title : 'Ouvir demonstração de ' + product.title"
        >
          @if (player.isTrackActive(product.id) && player.isLoading()) {
            <span class="spinner-xs"></span>
          } @else if (player.isTrackPlaying(product.id)) {
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
          } @else {
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
          }
        </button>

        <button
          type="button"
          class="wave-bars"
          [disabled]="!product.demoAudioUrl"
          (click)="onPlay()"
          [attr.aria-label]="'Ouvir prévia de ' + fmtDur(product.demoDurationSeconds)"
          title="Ouvir demonstração"
        >
          @for (h of barHeights; track $index) {
            <span
              class="bar"
              [style.height.%]="h"
              [class.lit]="isBarLit($index)"
              [class.anim]="player.isTrackPlaying(product.id)"
              [style.animation-delay.ms]="$index * 45"
            ></span>
          }
        </button>

        <span class="dur mono">{{ fmtDur(product.demoDurationSeconds) }}</span>

        <button
          type="button"
          class="wish-btn"
          [class.saved]="wishlist.ids().has(product.id)"
          [disabled]="togglingWish()"
          (click)="onToggleWishlist()"
          [attr.aria-pressed]="wishlist.ids().has(product.id)"
          [title]="wishlist.ids().has(product.id) ? 'Remover dos favoritos' : 'Salvar nos favoritos'"
          [attr.aria-label]="wishlist.ids().has(product.id) ? 'Remover dos favoritos' : 'Salvar nos favoritos'"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" [attr.fill]="wishlist.ids().has(product.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
        </button>
      </div>

      <!-- Scannable Body -->
      <div class="card-body">
        <div class="meta-row">
          <span class="badge" [class.badge-accent]="product.productType === 'BUNDLE'">
            {{ product.productType === 'BUNDLE' && product.includedCount > 0
                ? 'Pacote · ' + product.includedCount + ' timbres'
                : shortTypeLabel(product.productType) }}
          </span>
          @if (product.discountPercent) {
            <span class="badge badge-success">-{{ product.discountPercent }}%</span>
          } @else {
            <span class="genre-label">{{ product.genre }}</span>
          }
          @if (product.reviewCount > 0) {
            <span class="rating-pill mono" [title]="product.reviewCount + ' avaliações'">
              ★ {{ product.averageRating | number:'1.1-1' }}
            </span>
          }
        </div>

        <a [routerLink]="['/tones', product.slug]" class="tone-title">{{ product.title }}</a>

        <div class="creator-line">
          por <a [routerLink]="['/creators', product.creator.slug]" class="creator-link">{{ product.creator.displayName }}</a>
        </div>

        <!-- Readable Compatibility Summary -->
        <div class="compat-box">
          <div class="compat-primary" [title]="product.targetGear">
            <span class="compat-lbl">Para</span>
            <strong class="mono">{{ product.targetGear }}</strong>
          </div>
          <div class="compat-secondary">
            <span>{{ product.sourceGear }}</span>
            <span aria-hidden="true">·</span>
            <span>{{ pickupLabels[product.pickupType] }}</span>
          </div>
        </div>
      </div>

      <!-- Footer: Price + Single Clear Action -->
      <div class="card-footer">
        <div class="price-block">
          @if (product.originalBundlePrice) {
            <span class="old-price mono">{{ fmtPrice(product.originalBundlePrice) }}</span>
          }
          <span class="price mono">{{ fmtPrice(product.price) }}</span>
        </div>

        <div class="footer-actions">
          @if (cart.productIds().has(product.id)) {
            <a routerLink="/checkout" class="btn btn-accent-soft btn-sm">Ver no carrinho →</a>
          } @else {
            <button type="button" class="btn btn-primary btn-sm" [disabled]="addingToCart()" (click)="onAddToCart()">
              {{ addingToCart() ? 'Adicionando...' : '+ Carrinho' }}
            </button>
          }
        </div>
      </div>
    </article>
  `,
  styles: [`
    .tone-card {
      display: flex;
      flex-direction: column;
      height: 100%;
      overflow: hidden;
      transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
      &:hover {
        border-color: var(--border-strong);
        box-shadow: var(--shadow-md);
      }
      &.playing {
        border-color: var(--accent);
        box-shadow: 0 0 0 1px var(--accent-border), var(--shadow-md);
      }
    }
    .audio-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      background: var(--bg-subtle);
      border-bottom: 1px solid var(--border);
    }
    .play-trigger {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      border: none;
      background: var(--bg-dark);
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      transition: background 0.15s;
      &:hover:not(:disabled), &.active { background: var(--accent); }
      &:disabled { opacity: 0.4; cursor: not-allowed; }
    }
    .wave-bars {
      flex: 1;
      height: 36px;
      padding: 4px 2px;
      border: none;
      background: transparent;
      display: flex;
      align-items: center;
      gap: 2.5px;
      cursor: pointer;
    }
    .bar {
      flex: 1;
      background: #d4d4d8;
      border-radius: 2px;
      min-height: 4px;
      transition: background 0.15s;
      &.lit { background: var(--accent); }
      &.anim { animation: eqBounce 0.85s ease-in-out infinite; }
    }
    .dur {
      font-size: 11px;
      color: var(--ink-muted);
      flex-shrink: 0;
    }
    .wish-btn {
      width: 40px;
      height: 40px;
      border: none;
      background: transparent;
      color: var(--ink-muted);
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      transition: all 0.14s;
      &:hover:not(:disabled) { background: var(--border); color: var(--ink); }
      &.saved { color: var(--accent); }
    }

    .card-body {
      padding: 14px;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .meta-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 22px;
    }
    .genre-label {
      font-size: 12px;
      color: var(--ink-muted);
      font-weight: 500;
    }
    .rating-pill {
      margin-left: auto;
      font-size: 11.5px;
      font-weight: 600;
      color: var(--ink-secondary);
    }
    .tone-title {
      font-size: 15.5px;
      font-weight: 600;
      color: var(--ink);
      letter-spacing: -0.015em;
      line-height: 1.3;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      &:hover { color: var(--accent); }
    }
    .creator-line {
      font-size: 12.5px;
      color: var(--ink-muted);
      .creator-link {
        color: var(--ink-secondary);
        font-weight: 500;
        &:hover { text-decoration: underline; }
      }
    }
    .compat-box {
      margin-top: auto;
      padding: 9px 10px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .compat-primary {
      display: flex;
      align-items: baseline;
      gap: 6px;
      font-size: 12.5px;
      min-width: 0;
      .compat-lbl {
        font-size: 11px;
        color: var(--ink-muted);
        flex-shrink: 0;
      }
      strong {
        color: var(--ink);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }
    .compat-secondary {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      font-size: 11.5px;
      color: var(--ink-muted);
      line-height: 1.35;
    }

    .card-footer {
      padding: 12px 14px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--bg-surface);
    }
    .price-block {
      display: flex;
      flex-direction: column;
      line-height: 1.2;
    }
    .old-price {
      font-size: 11px;
      color: var(--ink-muted);
      text-decoration: line-through;
    }
    .price {
      font-size: 17px;
      font-weight: 600;
      color: var(--ink);
    }
  `]
})
export class ToneCardComponent {
  @Input({ required: true }) product!: ProductCard;
  @Input() siblingProducts: ProductCard[] = [];

  readonly player = inject(AudioPlayerService);
  readonly cart = inject(CartService);
  readonly wishlist = inject(WishlistService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly pendingAction = inject(PendingActionService);
  private readonly router = inject(Router);

  readonly addingToCart = signal(false);
  readonly togglingWish = signal(false);

  readonly pickupLabels = PICKUP_LABELS;
  readonly fmtPrice = formatBRL;
  readonly fmtDur = formatDuration;

  readonly barHeights = [26, 48, 72, 42, 85, 60, 95, 55, 78, 38, 66, 88, 52, 74, 44, 62, 34, 48];

  shortTypeLabel(type: ProductType): string {
    return PRODUCT_TYPE_SHORT_LABELS[type] ?? type;
  }

  isBarLit(index: number): boolean {
    if (!this.player.isTrackActive(this.product.id)) return false;
    const pct = this.player.progressPercent();
    return ((index + 1) / this.barHeights.length) * 100 <= pct;
  }

  onPlay(): void {
    const track = productToAudioTrack(this.product);
    if (!track) return;
    const queue = this.siblingProducts
      .map(productToAudioTrack)
      .filter((t): t is AudioTrack => t !== null);
    this.player.playTrack(track, queue.length > 0 ? queue : undefined);
  }

  onAddToCart(): void {
    if (this.addingToCart()) return;
    if (!this.auth.isLoggedIn()) {
      this.pendingAction.set({
        type: 'add-to-cart',
        productId: this.product.id,
        productTitle: this.product.title
      });
      this.router.navigate(['/auth'], { queryParams: { redirect: this.router.url } });
      return;
    }
    this.addingToCart.set(true);
    this.cart.add(this.product.id).subscribe({
      next: () => {
        this.addingToCart.set(false);
        this.toast.show(`"${this.product.title}" adicionado ao carrinho.`, 'success');
      },
      error: err => {
        this.addingToCart.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível adicionar ao carrinho.'), 'error');
      }
    });
  }

  onToggleWishlist(): void {
    if (this.togglingWish()) return;
    if (!this.auth.isLoggedIn()) {
      this.pendingAction.set({
        type: 'toggle-wishlist',
        productId: this.product.id,
        productTitle: this.product.title
      });
      this.router.navigate(['/auth'], { queryParams: { redirect: this.router.url } });
      return;
    }
    this.togglingWish.set(true);
    this.wishlist.toggle(this.product.id).subscribe({
      next: res => {
        this.togglingWish.set(false);
        this.toast.show(
          res.wishlisted ? 'Salvo na sua lista de favoritos.' : 'Removido dos favoritos.',
          'info'
        );
      },
      error: err => {
        this.togglingWish.set(false);
        this.toast.show(humanizeHttpError(err, 'Erro ao atualizar favoritos.'), 'error');
      }
    });
  }
}

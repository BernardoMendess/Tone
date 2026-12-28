import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PICKUP_LABELS, ProductCard, formatBRL } from '../../core/models';

@Component({
  selector: 'app-product-purchase-card',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="buy-sidebar card pad">
      <div class="compat-strip">
        <span class="badge badge-dark mono">{{ product().targetGear }}</span>
        <span class="badge">{{ pickupLabels[product().pickupType] }}</span>
      </div>

      @if (product().originalBundlePrice) {
        <div class="discount-row">
          <span class="old-p mono">De {{ fmtPrice(product().originalBundlePrice) }}</span>
          @if (product().discountPercent) {
            <span class="badge badge-success">-{{ product().discountPercent }}%</span>
          }
        </div>
      }
      <div class="buy-price mono">{{ fmtPrice(product().price) }}</div>
      <p class="pix-hint">PIX com liberação imediata ou Cartão de Crédito</p>

      @if (owned()) {
        <div class="owned-note">✓ Você já possui este timbre na sua conta</div>
        <a routerLink="/library" class="btn btn-accent btn-lg full">
          Baixar na Minha Biblioteca
        </a>
      } @else {
        <div class="buy-actions">
          <button
            type="button"
            class="btn btn-accent btn-lg full"
            [disabled]="busyBuyNow()"
            (click)="buyNow.emit()"
          >
            {{ busyBuyNow() ? 'Abrindo checkout...' : 'Comprar agora' }}
          </button>

          @if (inCart()) {
            <a routerLink="/checkout" class="btn btn-primary full">
              Ir para o carrinho →
            </a>
          } @else {
            <button
              type="button"
              class="btn btn-outline full"
              [disabled]="busyCart()"
              (click)="addToCart.emit()"
            >
              {{ busyCart() ? 'Adicionando...' : 'Adicionar ao carrinho' }}
            </button>
          }
        </div>
      }

      <button
        type="button"
        class="btn btn-ghost full wish-action"
        [disabled]="busyWish()"
        (click)="toggleWish.emit()"
      >
        {{ wishlisted() ? '♥ Salvo nos favoritos' : '♡ Salvar nos favoritos' }}
      </button>

      <ul class="guarantees">
        <li>Download vitalício na sua Biblioteca Digital</li>
        <li>Atualizações futuras do criador liberadas gratuitamente</li>
        <li>Arquivo original pronto para {{ product().targetGear }}</li>
      </ul>
    </aside>
  `,
  styles: [`
    .buy-sidebar {
      @media (min-width: 960px) { position: sticky; top: 78px; }
    }
    .compat-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 14px;
    }
    .discount-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 2px;
    }
    .old-p { font-size: 13px; color: var(--ink-muted); text-decoration: line-through; }
    .buy-price { font-size: 30px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 4px; }
    .pix-hint { margin: 0 0 16px; font-size: 12.5px; color: var(--ink-muted); }
    .owned-note {
      padding: 9px 12px;
      border-radius: var(--radius-sm);
      background: var(--success-soft);
      border: 1px solid #bbf7d0;
      color: var(--success);
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 10px;
    }
    .buy-actions { display: flex; flex-direction: column; gap: 8px; }
    .wish-action { margin-top: 8px; }
    .guarantees {
      margin: 18px 0 0;
      padding: 16px 0 0 18px;
      border-top: 1px solid var(--border);
      font-size: 12.5px;
      color: var(--ink-secondary);
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
  `]
})
export class ProductPurchaseCardComponent {
  readonly product = input.required<ProductCard>();
  readonly owned = input<boolean>(false);
  readonly inCart = input<boolean>(false);
  readonly wishlisted = input<boolean>(false);
  readonly busyBuyNow = input<boolean>(false);
  readonly busyCart = input<boolean>(false);
  readonly busyWish = input<boolean>(false);

  readonly buyNow = output<void>();
  readonly addToCart = output<void>();
  readonly toggleWish = output<void>();

  readonly pickupLabels = PICKUP_LABELS;
  readonly fmtPrice = formatBRL;
}

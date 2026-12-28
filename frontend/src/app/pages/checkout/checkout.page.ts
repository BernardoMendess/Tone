import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, catchError, interval, of, switchMap, take, takeWhile, timer } from 'rxjs';
import { CartService } from '../../core/services/cart.service';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { OrderDto, PaymentMethod, formatBRL } from '../../core/models';
import { PixQrComponent } from '../../shared/components/pix-qr.component';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-checkout-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PixQrComponent],
  template: `
    <div class="container checkout-wrap">
      <div class="checkout-top">
        <a routerLink="/" class="back-link">← Continuar explorando</a>
        <ol class="stepper" aria-label="Etapas da compra">
          <li [class.active]="step() === 1" [class.done]="step() > 1">
            <span class="step-num">{{ step() > 1 ? '✓' : '1' }}</span>
            <span>Carrinho</span>
          </li>
          <li [class.active]="step() === 2" [class.done]="step() > 2">
            <span class="step-num">{{ step() > 2 ? '✓' : '2' }}</span>
            <span>Pagamento</span>
          </li>
          <li [class.active]="step() === 3">
            <span class="step-num">3</span>
            <span>Liberado</span>
          </li>
        </ol>
      </div>

      @if (loadingInitial()) {
        <div class="checkout-grid">
          <div class="skeleton card sk-tall"></div>
          <div class="skeleton card sk-side"></div>
        </div>
      } @else {
        @if (activeOrder(); as order) {
        <section class="order-stage card">
          @if (order.status === 'PAID') {
            <div class="paid-banner">
              <div class="check-circle" aria-hidden="true">✓</div>
              <span class="badge badge-success">Pagamento aprovado · Pedido {{ order.orderCode }}</span>
              <h1>Seus timbres já estão liberados!</h1>
              <p>Os arquivos originais foram adicionados à sua Biblioteca Digital com acesso vitalício e atualizações gratuitas.</p>
              <div class="paid-actions">
                <a routerLink="/library" class="btn btn-accent btn-lg">Baixar na Minha Biblioteca</a>
                <a routerLink="/" class="btn btn-outline btn-lg">Explorar mais timbres</a>
              </div>
            </div>
          } @else if (order.status !== 'PENDING_PAYMENT') {
            <div class="paid-banner">
              <span class="badge badge-danger">{{ orderStatusLabels[order.status] }} · {{ order.orderCode }}</span>
              <h1>Este pagamento não foi concluído</h1>
              <p>Nenhum valor foi cobrado. Você pode retornar ao catálogo ou gerar um novo pedido quando quiser.</p>
              <div class="paid-actions">
                <button type="button" class="btn btn-primary" (click)="resetOrder()">Voltar ao carrinho</button>
                <a routerLink="/" class="btn btn-outline">Explorar catálogo</a>
              </div>
            </div>
          } @else {
            <div class="pix-stage">
              <div class="pix-left">
                <div class="pending-head">
                  <span class="badge badge-accent">Aguardando pagamento · {{ order.orderCode }}</span>
                  @if (pixCountdown(); as cd) {
                    <span class="countdown mono">Expira em {{ cd }}</span>
                  }
                </div>

                <h1>Pague {{ fmtPrice(order.totalAmount) }} via {{ paymentMethodLabels[order.paymentMethod] }}</h1>
                <p class="sync-note">
                  <span class="pulse-dot" aria-hidden="true"></span>
                  Assim que o pagamento for aprovado, liberamos seus downloads automaticamente nesta tela.
                </p>

                @if (order.pixCopyPaste) {
                  <app-pix-qr [payload]="order.pixCopyPaste"></app-pix-qr>

                  <ol class="pix-steps">
                    <li>Abra o aplicativo do seu banco e acesse <strong>PIX → QR Code ou Copia e Cola</strong>.</li>
                    <li>Confira o valor de <strong>{{ fmtPrice(order.totalAmount) }}</strong> e confirme o pagamento.</li>
                    <li>Mantenha esta tela aberta — seus timbres serão liberados em poucos segundos.</li>
                  </ol>
                } @else {
                  <div class="card-wait-box">
                    <strong>Aguardando autorização do cartão</strong>
                    <p>Estamos confirmando a transação com a operadora. Você pode acompanhar o status aqui ou em <em>Minha Biblioteca → Pedidos</em>.</p>
                  </div>
                }

                @if (sandboxEnabled()) {
                  <div class="sandbox-box">
                    <div class="mono sb-label">MODO DEMONSTRAÇÃO · AMBIENTE DE TESTES</div>
                    <button type="button" class="btn btn-accent btn-lg full" (click)="confirmSandbox(order.id)" [disabled]="confirming()">
                      {{ confirming() ? 'Confirmando pagamento...' : 'Simular aprovação do pagamento agora' }}
                    </button>
                  </div>
                }
              </div>

              <aside class="pix-right">
                <h2>Resumo do pedido</h2>
                @for (item of order.items; track item.id) {
                  <div class="mini-row">
                    <div>
                      <strong class="item-name">{{ item.title }}</strong>
                      <div class="muted">por {{ item.creatorName }}</div>
                    </div>
                    <strong class="mono">{{ fmtPrice(item.unitPrice) }}</strong>
                  </div>
                }

                <div class="mini-total">
                  <span>Total</span>
                  <strong class="mono">{{ fmtPrice(order.totalAmount) }}</strong>
                </div>

                <ul class="trust-list">
                  <li>Liberação instantânea na Biblioteca Digital</li>
                  <li>Atualizações futuras do criador incluídas</li>
                  <li>Pagamento protegido e criptografado</li>
                </ul>

                <div class="pending-footer">
                  <a routerLink="/library" class="btn btn-outline btn-sm full">Ver meus pedidos</a>
                  <button type="button" class="btn btn-ghost btn-sm full" (click)="resetOrder()">
                    Voltar ao carrinho
                  </button>
                </div>
              </aside>
            </div>
          }
        </section>
      } @else if (cart.count() === 0) {
        <div class="empty-state">
          <h3>Seu carrinho está vazio</h3>
          <p>Explore o catálogo, ouça as demonstrações e adicione os timbres que quiser levar para o seu rig.</p>
          <a routerLink="/" class="btn btn-primary">Explorar catálogo</a>
        </div>
      } @else {
        <div class="page-header compact-header">
          <h1>Revisar carrinho</h1>
          <p>{{ cart.count() }} {{ cart.count() === 1 ? 'timbre selecionado' : 'timbres selecionados' }} · Liberação imediata após o pagamento.</p>
        </div>

        <div class="checkout-grid">
          <section class="card items-box">
            @for (ci of cart.cart().items; track ci.productId) {
              <div class="cart-row">
                <div class="cart-info">
                  <a [routerLink]="['/tones', ci.product.slug]" class="c-title">{{ ci.product.title }}</a>
                  <div class="c-meta">
                    por {{ ci.product.creator.displayName }} · <span class="mono">{{ ci.product.targetGear }}</span>
                  </div>
                </div>
                <div class="cart-right">
                  <strong class="mono price-item">{{ fmtPrice(ci.product.price) }}</strong>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    [disabled]="removingId() === ci.productId"
                    (click)="removeItem(ci.productId)"
                  >
                    {{ removingId() === ci.productId ? 'Removendo...' : 'Remover' }}
                  </button>
                </div>
              </div>
            }
          </section>

          <aside class="card summary-box">
            <h2>Forma de pagamento</h2>

            <div class="method-list">
              <label class="method-option" [class.selected]="paymentMethod === 'PIX'">
                <input type="radio" name="pm" value="PIX" [(ngModel)]="paymentMethod"/>
                <div>
                  <strong>PIX Instantâneo <span class="badge badge-accent">RECOMENDADO</span></strong>
                  <div class="muted">QR Code e Copia e Cola com download liberado na hora</div>
                </div>
              </label>

              <label class="method-option" [class.selected]="paymentMethod === 'CREDIT_CARD'">
                <input type="radio" name="pm" value="CREDIT_CARD" [(ngModel)]="paymentMethod"/>
                <div>
                  <strong>Cartão de Crédito</strong>
                  <div class="muted">
                    {{ sandboxEnabled()
                        ? 'Cobrança processada com confirmação simulável na próxima tela'
                        : 'Processamento seguro pela operadora de pagamentos' }}
                  </div>
                </div>
              </label>
            </div>

            <div class="totals">
              <div class="t-row">
                <span>Subtotal ({{ cart.count() }} {{ cart.count() === 1 ? 'item' : 'itens' }})</span>
                <span class="mono">{{ fmtPrice(cart.subtotal()) }}</span>
              </div>
              <div class="t-row muted">
                <span>Entrega digital</span>
                <span class="free-tag">Imediata · Grátis</span>
              </div>
              <div class="t-row total">
                <span>Total</span>
                <strong class="mono">{{ fmtPrice(cart.subtotal()) }}</strong>
              </div>
            </div>

            <button type="button" class="btn btn-accent btn-lg full" (click)="placeOrder()" [disabled]="placing()">
              {{ placing()
                  ? 'Preparando pagamento...'
                  : (paymentMethod === 'PIX' ? 'Gerar QR Code PIX' : 'Continuar para pagamento') }}
            </button>

            <p class="checkout-reassurance">
              Acesso vitalício garantido na sua Biblioteca assim que o pagamento for confirmado.
            </p>
          </aside>
        </div>
        }
      }
    </div>
  `,
  styles: [`
    .checkout-wrap { padding-top: 20px; }
    .checkout-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 20px;
    }
    .back-link {
      font-size: 13.5px;
      color: var(--ink-muted);
      font-weight: 500;
      &:hover { color: var(--ink); }
    }
    .stepper {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      align-items: center;
      gap: 14px;
      li {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        color: var(--ink-muted);
        &.active { color: var(--ink); font-weight: 600; .step-num { background: var(--accent); color: #fff; border-color: var(--accent); } }
        &.done { color: var(--success); .step-num { background: var(--success-soft); color: var(--success); border-color: #bbf7d0; } }
      }
    }
    .step-num {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 1px solid var(--border-strong);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-family: var(--font-mono);
      font-weight: 600;
    }
    .compact-header { padding-top: 4px; }

    .checkout-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 20px;
      align-items: start;
      @media (min-width: 900px) {
        grid-template-columns: 1fr 370px;
      }
    }
    .sk-tall { height: 220px; }
    .sk-side { height: 280px; }

    .items-box { overflow: hidden; }
    .cart-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 16px 18px;
      border-bottom: 1px solid var(--border);
      &:last-child { border-bottom: none; }
    }
    .cart-info { min-width: 0; flex: 1; }
    .c-title { font-weight: 600; font-size: 15px; display: block; &:hover { color: var(--accent); } }
    .c-meta { font-size: 12.5px; color: var(--ink-muted); margin-top: 3px; }
    .cart-right { display: flex; align-items: center; gap: 10px; }
    .price-item { font-size: 15px; }

    .summary-box { padding: 20px; h2 { margin: 0 0 14px; font-size: 16px; } }
    .method-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
    .method-option {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: all 0.14s;
      input { margin-top: 3px; }
      &.selected { border-color: var(--bg-dark); background: var(--bg-subtle); box-shadow: inset 0 0 0 1px var(--bg-dark); }
      strong { font-size: 13.5px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 2px; }
    }
    .totals {
      padding-top: 14px;
      border-top: 1px solid var(--border);
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .t-row { display: flex; justify-content: space-between; font-size: 13.5px; }
    .t-row.total { font-size: 18px; padding-top: 10px; border-top: 1px solid var(--border); }
    .free-tag { color: var(--success); font-weight: 600; font-size: 12.5px; }
    .checkout-reassurance {
      margin: 12px 0 0;
      font-size: 12px;
      color: var(--ink-muted);
      text-align: center;
      line-height: 1.45;
    }

    .order-stage { padding: 24px; }
    .pix-stage {
      display: grid;
      grid-template-columns: 1fr;
      gap: 24px;
      @media (min-width: 860px) { grid-template-columns: 1.15fr 0.85fr; }
    }
    .pending-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .countdown {
      font-size: 12px;
      font-weight: 600;
      color: var(--warning);
      background: var(--warning-soft);
      border: 1px solid #fef08a;
      padding: 3px 8px;
      border-radius: 4px;
    }
    .pix-left h1, .paid-banner h1 { margin: 8px 0; font-size: clamp(20px, 2.5vw, 24px); letter-spacing: -0.02em; }
    .sync-note {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 16px;
      font-size: 13.5px;
      color: var(--ink-secondary);
    }
    .pulse-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--success);
      flex-shrink: 0;
      box-shadow: 0 0 0 4px rgba(21, 128, 61, 0.18);
    }
    .pix-steps {
      margin: 16px 0 0;
      padding-left: 18px;
      font-size: 13px;
      color: var(--ink-secondary);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .card-wait-box {
      padding: 16px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      p { margin: 6px 0 0; font-size: 13.5px; color: var(--ink-secondary); }
    }
    .sandbox-box {
      margin-top: 16px;
      padding: 14px;
      border: 1px dashed var(--accent-border);
      background: var(--accent-soft);
      border-radius: var(--radius-sm);
    }
    .sb-label { font-size: 10.5px; color: var(--accent-hover); font-weight: 600; margin-bottom: 8px; letter-spacing: 0.04em; }

    .pix-right {
      padding: 18px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      align-self: start;
      h2 { margin: 0 0 12px; font-size: 15px; }
    }
    .mini-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      padding: 9px 0;
      border-bottom: 1px solid var(--border);
      font-size: 13.5px;
    }
    .item-name { display: block; font-size: 13.5px; }
    .mini-total {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 0;
      font-size: 16px;
    }
    .trust-list {
      margin: 6px 0 16px;
      padding-left: 18px;
      font-size: 12.5px;
      color: var(--ink-secondary);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .pending-footer { display: flex; flex-direction: column; gap: 6px; }

    .paid-banner {
      text-align: center;
      padding: 24px 12px;
      p { margin: 0 auto 20px; max-width: 500px; color: var(--ink-secondary); font-size: 14.5px; }
    }
    .check-circle {
      width: 54px;
      height: 54px;
      margin: 0 auto 14px;
      border-radius: 50%;
      background: var(--success-soft);
      color: var(--success);
      border: 2px solid #bbf7d0;
      font-size: 26px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .paid-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  `]
})
export class CheckoutPage implements OnInit {
  readonly cart = inject(CartService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeOrder = signal<OrderDto | null>(null);
  readonly loadingOrder = signal(false);
  readonly placing = signal(false);
  readonly confirming = signal(false);
  readonly removingId = signal<string | null>(null);
  readonly sandboxEnabled = signal(false);
  readonly pixCountdown = signal<string | null>(null);

  readonly orderStatusLabels = ORDER_STATUS_LABELS;
  readonly paymentMethodLabels = PAYMENT_METHOD_LABELS;
  readonly fmtPrice = formatBRL;

  paymentMethod: PaymentMethod = 'PIX';
  private idempotencyKey = crypto.randomUUID();
  private pollSub: Subscription | null = null;
  private countdownSub: Subscription | null = null;

  readonly loadingInitial = computed(() =>
    this.loadingOrder() || (!this.activeOrder() && !this.cart.initialized())
  );

  readonly step = computed<1 | 2 | 3>(() => {
    const o = this.activeOrder();
    if (!o) return 1;
    if (o.status === 'PAID') return 3;
    return 2;
  });

  ngOnInit(): void {
    this.cart.refresh();
    this.api.getPublicConfig().subscribe({
      next: cfg => this.sandboxEnabled.set(!!cfg.sandboxEnabled),
      error: () => this.sandboxEnabled.set(false)
    });

    const existingOrderId = this.route.snapshot.queryParamMap.get('order');
    if (existingOrderId) {
      this.loadOrderById(existingOrderId);
    }
  }

  private loadOrderById(orderId: string): void {
    this.loadingOrder.set(true);
    this.api.getOrder(orderId).subscribe({
      next: order => {
        this.loadingOrder.set(false);
        this.activateOrder(order, false);
      },
      error: err => {
        this.loadingOrder.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível carregar este pedido.'), 'error');
        this.clearOrderParam();
      }
    });
  }

  removeItem(productId: string): void {
    if (this.removingId()) return;
    this.removingId.set(productId);
    this.idempotencyKey = crypto.randomUUID();
    this.cart.remove(productId).subscribe({
      next: () => {
        this.removingId.set(null);
        this.toast.show('Item removido do carrinho.');
      },
      error: err => {
        this.removingId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível remover o item.'), 'error');
      }
    });
  }

  resetOrder(): void {
    this.stopWatchers();
    this.activeOrder.set(null);
    this.pixCountdown.set(null);
    this.idempotencyKey = crypto.randomUUID();
    this.clearOrderParam();
    this.cart.refresh();
  }

  placeOrder(): void {
    if (this.placing()) return;
    this.placing.set(true);
    this.api.checkout(this.paymentMethod, this.idempotencyKey).subscribe({
      next: order => {
        this.placing.set(false);
        this.idempotencyKey = crypto.randomUUID();
        this.cart.refresh();
        this.activateOrder(order, true);
      },
      error: err => {
        this.placing.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível gerar o pagamento.'), 'error');
      }
    });
  }

  confirmSandbox(orderId: string): void {
    if (this.confirming()) return;
    this.confirming.set(true);
    this.api.confirmSandboxPayment(orderId).subscribe({
      next: order => {
        this.confirming.set(false);
        this.activateOrder(order, false);
        this.toast.show('Pagamento confirmado! Seus timbres já estão liberados na Biblioteca.', 'success');
      },
      error: err => {
        this.confirming.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível confirmar o pagamento.'), 'error');
      }
    });
  }

  private activateOrder(order: OrderDto, syncUrl: boolean): void {
    this.activeOrder.set(order);
    if (syncUrl) {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { order: order.id },
        replaceUrl: true
      });
    }

    if (order.status === 'PENDING_PAYMENT') {
      this.startCountdown(order.pixExpiresAt);
      this.watchPaymentStatus(order.id);
    } else {
      this.stopWatchers();
      this.pixCountdown.set(null);
      if (order.status === 'PAID' && syncUrl) {
        this.toast.show('Compra confirmada! Timbres liberados na sua Biblioteca.', 'success');
      }
    }
  }

  private watchPaymentStatus(orderId: string): void {
    this.pollSub?.unsubscribe();
    this.pollSub = timer(3000, 3000).pipe(
      switchMap(() => this.api.getOrder(orderId).pipe(catchError(() => of(null)))),
      takeWhile(order => order === null || order.status === 'PENDING_PAYMENT', true),
      take(200),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(order => {
      if (!order) return;
      this.activeOrder.set(order);
      if (order.status === 'PAID') {
        this.stopWatchers();
        this.pixCountdown.set(null);
        this.toast.show('Pagamento confirmado! Seus timbres já estão liberados na Biblioteca.', 'success');
      } else if (order.status === 'EXPIRED') {
        this.stopWatchers();
        this.pixCountdown.set(null);
        this.toast.show('O código PIX expirou. Gere um novo pedido quando quiser.', 'error');
      }
    });
  }

  private startCountdown(expiresAtIso: string | null): void {
    this.countdownSub?.unsubscribe();
    if (!expiresAtIso) {
      this.pixCountdown.set(null);
      return;
    }
    const targetMs = new Date(expiresAtIso).getTime();
    if (!isFinite(targetMs)) return;

    const update = () => {
      const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
      const mins = Math.floor(diffSec / 60);
      const secs = diffSec % 60;
      this.pixCountdown.set(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
    };
    update();
    this.countdownSub = interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(update);
  }

  private stopWatchers(): void {
    this.pollSub?.unsubscribe();
    this.pollSub = null;
    this.countdownSub?.unsubscribe();
    this.countdownSub = null;
  }

  private clearOrderParam(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { order: null },
      replaceUrl: true
    });
  }
}

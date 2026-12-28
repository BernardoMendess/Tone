import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { CreatorDashboard, formatBRL } from '../../core/models';
import { PAYOUT_STATUS_LABELS, payoutStatusBadgeClass } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-creator-finance-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dashboard(); as dash) {
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Vendas realizadas</div>
          <div class="kpi-value">{{ dash.totalSalesCount }}</div>
          <div class="kpi-sub">{{ dash.activeProductsCount }} {{ dash.activeProductsCount === 1 ? 'anúncio ativo' : 'anúncios ativos' }}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Receita bruta</div>
          <div class="kpi-value">{{ fmtPrice(dash.grossRevenue) }}</div>
          <div class="kpi-sub">Taxa plataforma ({{ dash.currentTakeRatePercent }}%): {{ fmtPrice(dash.platformFeeRetained) }}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Em liberação</div>
          <div class="kpi-value">{{ fmtPrice(dash.heldBalance) }}</div>
          <div class="kpi-sub">Disponível após prazo de segurança</div>
        </div>
        <div class="kpi-card highlight">
          <div class="kpi-label">Disponível para saque</div>
          <div class="kpi-value accent">{{ fmtPrice(dash.availableBalance) }}</div>
          <div class="kpi-sub">Já sacado: {{ fmtPrice(dash.totalWithdrawn) }}</div>
        </div>
      </div>

      <div class="fin-grid">
        <div class="card pad">
          <h3>Evolução mensal (líquido)</h3>
          @if (dash.monthlySeries.length === 0) {
            <div class="mini-empty">
              Suas receitas mensais aparecerão aqui assim que o primeiro pedido for pago.
            </div>
          } @else {
            <div class="bar-chart">
              @for (pt of dash.monthlySeries; track pt.month) {
                <div class="bar-col">
                  <div class="bar-val mono">{{ fmtPrice(pt.net) }}</div>
                  <div class="bar-track">
                    <div class="bar-fill" [style.height.%]="barPercent(pt.net, dash.monthlySeries)"></div>
                  </div>
                  <div class="bar-lbl mono">{{ pt.month }}</div>
                </div>
              }
            </div>
          }
        </div>

        <div class="card pad">
          <h3>Solicitar saque via PIX</h3>
          <p class="muted-p">
            Disponível: <strong class="mono">{{ fmtPrice(dash.availableBalance) }}</strong><br/>
            Chave PIX de destino: <strong class="mono">{{ registeredPixKey() || 'Não cadastrada' }}</strong>
          </p>

          @if (dash.availableBalance < 10) {
            <div class="min-note">
              O valor mínimo para solicitar saque via PIX é de <strong>R$ 10,00</strong>.
            </div>
          } @else {
            <form (ngSubmit)="submitPayout()">
              <div class="field">
                <div class="label-row">
                  <label for="payout-val">Valor do saque (R$)</label>
                  <button type="button" class="link-max" (click)="payoutAmount = dash.availableBalance">
                    Usar saldo total
                  </button>
                </div>
                <input
                  id="payout-val"
                  type="number"
                  step="0.01"
                  min="10"
                  [max]="dash.availableBalance"
                  class="input mono"
                  [class.is-invalid]="!!payoutValidationError(dash.availableBalance)"
                  [(ngModel)]="payoutAmount"
                  name="payoutAmount"
                  required
                />
                @if (payoutValidationError(dash.availableBalance); as err) {
                  <span class="field-error">{{ err }}</span>
                } @else {
                  <span class="field-hint">Enviado exclusivamente para a chave PIX salva no seu perfil.</span>
                }
              </div>

              <button
                type="submit"
                class="btn btn-primary full"
                [disabled]="saving() || !!payoutValidationError(dash.availableBalance)"
              >
                {{ saving() ? 'Solicitando transferência...' : 'Solicitar saque via PIX' }}
              </button>
            </form>
          }

          @if (dash.payouts.length > 0) {
            <div class="payout-hist">
              <div class="mono sub-h">HISTÓRICO DE SAQUES</div>
              @for (po of dash.payouts; track po.id) {
                <div class="po-row">
                  <div>
                    <span class="mono">{{ po.requestedAt | date:'dd/MM/yy' }}</span>
                    <span class="badge" [class]="payoutStatusBadgeClass(po.status)">
                      {{ payoutStatusLabels[po.status] }}
                    </span>
                  </div>
                  <strong class="mono">{{ fmtPrice(po.amount) }}</strong>
                </div>
              }
            </div>
          }
        </div>
      </div>

      <h3 class="mt-24">Extrato de vendas</h3>
      <div class="table-wrap">
        <table class="studio-table responsive-cards">
          <thead>
            <tr>
              <th>Pedido</th>
              <th>Data</th>
              <th>Timbre</th>
              <th>Comprador</th>
              <th>Valor pago</th>
              <th>Taxa</th>
              <th>Você recebe</th>
            </tr>
          </thead>
          <tbody>
            @if (dash.recentSales.length === 0) {
              <tr><td colspan="7" class="center-td">Nenhuma venda registrada ainda.</td></tr>
            }
            @for (s of dash.recentSales; track s.orderId + s.productTitle) {
              <tr>
                <td data-label="Pedido" class="mono">{{ s.orderCode }}</td>
                <td data-label="Data" class="mono">{{ s.paidAt | date:'dd/MM/yyyy' }}</td>
                <td data-label="Timbre"><strong>{{ s.productTitle }}</strong></td>
                <td data-label="Comprador">{{ s.buyerName }}</td>
                <td data-label="Valor pago" class="mono">{{ fmtPrice(s.grossAmount) }}</td>
                <td data-label="Taxa" class="mono muted">-{{ fmtPrice(s.platformFeeAmount) }} ({{ s.takeRatePercent }}%)</td>
                <td data-label="Você recebe" class="mono"><strong class="green">{{ fmtPrice(s.creatorNetAmount) }}</strong></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [`
    h3 { margin: 0 0 12px; font-size: 16px; }
    .muted-p { color: var(--ink-muted); font-size: 13.5px; margin: 0 0 14px; line-height: 1.5; }
    .kpi-card.highlight { border-color: var(--accent-border); background: var(--accent-soft); }
    .kpi-value.accent { color: var(--accent); }
    .fin-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 16px;
      margin-top: 18px;
      @media (min-width: 860px) { grid-template-columns: 1.2fr 0.8fr; }
    }
    .mini-empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--ink-muted);
      font-size: 13.5px;
      background: var(--bg-subtle);
      border-radius: var(--radius-sm);
    }
    .min-note {
      padding: 12px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      font-size: 13px;
      color: var(--ink-secondary);
    }
    .link-max {
      background: none;
      border: none;
      color: var(--accent);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      &:hover { text-decoration: underline; }
    }
    .bar-chart { display: flex; align-items: flex-end; gap: 14px; height: 190px; padding-top: 20px; }
    .bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; }
    .bar-val { font-size: 11px; color: var(--ink-secondary); margin-bottom: 6px; }
    .bar-track { flex: 1; width: 100%; max-width: 48px; background: var(--bg-subtle); border-radius: 4px; display: flex; align-items: flex-end; overflow: hidden; }
    .bar-fill { width: 100%; background: var(--bg-dark); border-radius: 4px 4px 0 0; min-height: 6px; }
    .bar-lbl { font-size: 11px; color: var(--ink-muted); margin-top: 6px; }
    .payout-hist { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border); }
    .sub-h { font-size: 10.5px; color: var(--ink-muted); margin-bottom: 8px; }
    .po-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      padding: 6px 0;
      > div { display: flex; align-items: center; gap: 6px; }
    }
    .mt-24 { margin: 24px 0 12px; font-size: 16px; }
    .green { color: var(--success); }
    .center-td { text-align: center; color: var(--ink-muted); padding: 24px; }
  `]
})
export class CreatorFinanceTabComponent {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly dashboard = input<CreatorDashboard | null>(null);
  readonly registeredPixKey = input<string | null>(null);
  readonly payoutCompleted = output<void>();

  readonly saving = signal(false);
  readonly fmtPrice = formatBRL;
  readonly payoutStatusLabels = PAYOUT_STATUS_LABELS;
  readonly payoutStatusBadgeClass = payoutStatusBadgeClass;

  payoutAmount = 0;
  private idempotencyKey = crypto.randomUUID();

  constructor() {
    effect(() => {
      const d = this.dashboard();
      if (d) {
        this.payoutAmount = d.availableBalance;
      }
    });
  }

  payoutValidationError(available: number): string | null {
    const val = Number(this.payoutAmount);
    if (!isFinite(val) || val < 10) return 'O saque mínimo é de R$ 10,00.';
    if (val > available) return `O valor excede seu saldo disponível (${formatBRL(available)}).`;
    return null;
  }

  submitPayout(): void {
    const avail = this.dashboard()?.availableBalance ?? 0;
    if (this.saving() || this.payoutValidationError(avail)) return;
    this.saving.set(true);
    this.api.requestPayout(Number(this.payoutAmount), this.idempotencyKey).subscribe({
      next: po => {
        this.saving.set(false);
        this.idempotencyKey = crypto.randomUUID();
        this.toast.show(`Saque de ${formatBRL(po.amount)} solicitado para sua chave PIX!`, 'success');
        this.payoutCompleted.emit();
      },
      error: err => {
        this.saving.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível solicitar o saque.'), 'error');
      }
    });
  }

  barPercent(val: number, series: { net: number }[]): number {
    const max = Math.max(...series.map(s => s.net), 1);
    return Math.max(8, Math.round((val / max) * 100));
  }
}

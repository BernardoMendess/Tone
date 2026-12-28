import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { AdminOverview, CreatorProfileDto, CreatorStatus, formatBRL } from '../../core/models';
import { CREATOR_STATUS_LABELS, creatorStatusBadgeClass } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';
import { ConfirmModalComponent } from '../../shared/components/confirm-modal.component';

@Component({
  selector: 'app-admin-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ConfirmModalComponent],
  template: `
    <div class="container">
      <div class="page-header">
        <h1>Painel Administrativo & Curadoria</h1>
        <p>Aprove novos criadores, gerencie contas ativas e ajuste a comissão da plataforma.</p>
      </div>

      @if (loading()) {
        <div class="kpi-grid">
          @for (s of [1,2,3,4]; track s) {
            <div class="skeleton card sk-kpi"></div>
          }
        </div>
        <div class="admin-grid">
          <div class="skeleton card sk-panel"></div>
          <div class="skeleton card sk-side"></div>
        </div>
      } @else if (errorMsg()) {
        <div class="empty-state error-state">
          <h3>Não foi possível carregar o painel administrativo</h3>
          <p>{{ errorMsg() }}</p>
          <button type="button" class="btn btn-primary" (click)="load()">Tentar novamente</button>
        </div>
      } @else {
        @if (overview(); as ov) {
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Volume total (GMV)</div>
            <div class="kpi-value">{{ fmtPrice(ov.gmvTotal) }}</div>
            <div class="kpi-sub">{{ ov.paidOrdersCount }} pedidos pagos</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Receita da plataforma</div>
            <div class="kpi-value accent">{{ fmtPrice(ov.platformRevenueTotal) }}</div>
            <div class="kpi-sub">Comissão atual: {{ ov.currentTakeRatePercent }}%</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Criadores aprovados</div>
            <div class="kpi-value">{{ ov.approvedCreators }}</div>
            <div class="kpi-sub">{{ ov.activeProducts }} timbres publicados</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Fila de curadoria</div>
            <div class="kpi-value">{{ ov.pendingCreators }}</div>
            <div class="kpi-sub">Aguardando revisão</div>
          </div>
        </div>

        <div class="admin-grid">
          <section class="card pad">
            <h2>Fila de aprovação de criadores ({{ ov.pendingQueue.length }})</h2>
            @if (ov.pendingQueue.length === 0) {
              <div class="mini-empty">
                Tudo em dia! Nenhum criador aguardando análise no momento.
              </div>
            } @else {
              <div class="queue-list">
                @for (c of ov.pendingQueue; track c.id) {
                  <article class="queue-card">
                    <div class="qc-head">
                      <div>
                        <h3>{{ c.displayName }}</h3>
                        <div class="mono muted">{{ c.userFullName }} ({{ c.userEmail }}) · {{ c.mainGear }}</div>
                      </div>
                      <span class="badge badge-warning">Em análise</span>
                    </div>
                    <p class="qc-bio">{{ c.bio }}</p>
                    <div class="qc-meta mono">
                      PIX: {{ c.pixKey }}
                      @if (c.portfolioDemoUrl) {
                        · <a [href]="c.portfolioDemoUrl" target="_blank" rel="noopener noreferrer">Ouvir portfólio ↗</a>
                      }
                    </div>
                    <div class="qc-actions">
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        [disabled]="busyCreatorId() === c.id"
                        (click)="approve(c)"
                      >
                        {{ busyCreatorId() === c.id ? 'Aprovando...' : '✓ Aprovar criador' }}
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        [disabled]="busyCreatorId() === c.id"
                        (click)="openModerationModal(c, 'reject')"
                      >
                        ✕ Recusar
                      </button>
                    </div>
                  </article>
                }
              </div>
            }
          </section>

          <aside class="card pad">
            <h2>Comissão da plataforma</h2>
            <p class="muted">
              Define o percentual retido automaticamente em cada venda. O restante vai direto para o saldo do criador.
            </p>
            <form (ngSubmit)="saveTakeRate()">
              <div class="field">
                <label for="adm-rate">Taxa da plataforma (%)</label>
                <input
                  id="adm-rate"
                  type="number"
                  step="0.5"
                  min="1"
                  max="40"
                  class="input mono"
                  [class.is-invalid]="!!takeRateError()"
                  [(ngModel)]="takeRate"
                  name="takeRate"
                  required
                />
                @if (takeRateError(); as err) {
                  <span class="field-error">{{ err }}</span>
                }
              </div>
              <div class="split-preview mono">
                <div>Criador recebe: <strong>{{ (100 - takeRate) | number:'1.1-2' }}%</strong></div>
                <div>Plataforma retém: <strong>{{ takeRate | number:'1.1-2' }}%</strong></div>
              </div>
              <button
                type="submit"
                class="btn btn-primary full"
                [disabled]="savingTakeRate() || !!takeRateError()"
              >
                {{ savingTakeRate() ? 'Salvando...' : 'Atualizar comissão' }}
              </button>
            </form>
          </aside>
        </div>

        <div class="creators-head">
          <h2>Todos os criadores ({{ filteredCreators().length }})</h2>
          <div class="creators-filters">
            <input
              type="search"
              class="input filter-input"
              [ngModel]="creatorQuery()"
              (ngModelChange)="creatorQuery.set($event)"
              placeholder="Buscar estúdio, responsável ou e-mail..."
              aria-label="Buscar criadores"
            />
            <select
              class="select filter-select"
              [ngModel]="statusFilter()"
              (ngModelChange)="statusFilter.set($event)"
              aria-label="Filtrar por status"
            >
              <option value="">Todos os status</option>
              <option value="APPROVED">Aprovados</option>
              <option value="PENDING">Em análise</option>
              <option value="SUSPENDED">Suspensos</option>
              <option value="REJECTED">Recusados</option>
            </select>
          </div>
        </div>

        @if (filteredCreators().length === 0) {
          <div class="empty-state">
            <h3>Nenhum criador encontrado</h3>
            <p>Ajuste a busca ou o filtro de status para visualizar os criadores cadastrados.</p>
            <button type="button" class="btn btn-outline" (click)="creatorQuery.set(''); statusFilter.set('')">
              Limpar filtros
            </button>
          </div>
        } @else {
          <div class="table-wrap">
            <table class="studio-table responsive-cards">
              <thead>
                <tr>
                  <th>Estúdio</th>
                  <th>Responsável</th>
                  <th>Equipamento</th>
                  <th>Chave PIX</th>
                  <th>Status</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                @for (c of filteredCreators(); track c.id) {
                  <tr>
                    <td data-label="Estúdio"><strong>{{ c.displayName }}</strong></td>
                    <td data-label="Responsável">{{ c.userFullName }} <span class="muted">({{ c.userEmail }})</span></td>
                    <td data-label="Equipamento" class="mono">{{ c.mainGear }}</td>
                    <td data-label="Chave PIX" class="mono">{{ c.pixKey }}</td>
                    <td data-label="Status">
                      <span class="badge" [class]="creatorStatusBadgeClass(c.status)">
                        {{ creatorStatusLabels[c.status] }}
                      </span>
                    </td>
                    <td data-label="Ação">
                      @if (c.status === 'APPROVED') {
                        <button
                          type="button"
                          class="btn btn-danger btn-sm"
                          [disabled]="busyCreatorId() === c.id"
                          (click)="openModerationModal(c, 'suspend')"
                        >
                          Suspender
                        </button>
                      } @else if (c.status === 'SUSPENDED') {
                        <button
                          type="button"
                          class="btn btn-outline btn-sm"
                          [disabled]="busyCreatorId() === c.id"
                          (click)="approve(c)"
                        >
                          {{ busyCreatorId() === c.id ? 'Reativando...' : 'Reativar' }}
                        </button>
                      } @else if (c.status === 'PENDING') {
                        <button
                          type="button"
                          class="btn btn-primary btn-sm"
                          [disabled]="busyCreatorId() === c.id"
                          (click)="approve(c)"
                        >
                          Aprovar
                        </button>
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        }
      }
    </div>

    <!-- Accessible Moderation Modal (replaces native window.prompt) -->
    <app-confirm-modal
      [open]="!!modalTarget()"
      [title]="modalMode() === 'suspend' ? 'Suspender criador?' : 'Recusar candidatura?'"
      [description]="modalMode() === 'suspend'
        ? 'Os anúncios de ' + (modalTarget()?.displayName || '') + ' serão pausados no catálogo e o criador será notificado.'
        : 'Informe a ' + (modalTarget()?.displayName || '') + ' o motivo da recusa para que possa corrigir e reenviar.'"
      [confirmLabel]="modalMode() === 'suspend' ? 'Confirmar suspensão' : 'Confirmar recusa'"
      variant="danger"
      [requireReason]="true"
      [reasonLabel]="modalMode() === 'suspend' ? 'Motivo da suspensão' : 'Motivo da recusa'"
      reasonPlaceholder="Descreva claramente o motivo para o criador..."
      [busy]="!!busyCreatorId()"
      (confirmed)="confirmModeration($event)"
      (cancelled)="modalTarget.set(null)"
    ></app-confirm-modal>
  `,
  styles: [`
    .sk-kpi { height: 96px; }
    .sk-panel { height: 280px; }
    .sk-side { height: 220px; }
    .accent { color: var(--accent); }
    .admin-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 20px;
      margin-top: 20px;
      align-items: start;
      @media (min-width: 900px) { grid-template-columns: 1.45fr 0.75fr; }
    }
    h2 { margin: 0 0 14px; font-size: 16px; }
    .mini-empty {
      padding: 24px 16px;
      text-align: center;
      color: var(--ink-muted);
      font-size: 13.5px;
      background: var(--bg-subtle);
      border-radius: var(--radius-sm);
    }
    .queue-list { display: flex; flex-direction: column; gap: 12px; }
    .queue-card {
      padding: 16px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      h3 { margin: 0 0 4px; font-size: 15.5px; }
    }
    .qc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .qc-bio { margin: 10px 0; font-size: 13.5px; color: var(--ink-secondary); line-height: 1.5; }
    .qc-meta { font-size: 12px; color: var(--ink-muted); margin-bottom: 12px; a { color: var(--accent); text-decoration: underline; } }
    .qc-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .split-preview {
      padding: 12px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      font-size: 12.5px;
      margin-bottom: 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .creators-head {
      margin: 26px 0 14px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      h2 { margin: 0; }
    }
    .creators-filters {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      width: 100%;
      @media (min-width: 768px) { width: auto; }
    }
    .filter-input {
      flex: 1;
      min-width: 220px;
      @media (min-width: 768px) { width: 260px; }
    }
    .filter-select {
      width: auto;
      min-width: 160px;
    }
  `]
})
export class AdminPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly overview = signal<AdminOverview | null>(null);
  readonly allCreators = signal<CreatorProfileDto[]>([]);
  readonly busyCreatorId = signal<string | null>(null);
  readonly savingTakeRate = signal(false);

  readonly modalTarget = signal<CreatorProfileDto | null>(null);
  readonly modalMode = signal<'reject' | 'suspend'>('reject');

  readonly creatorQuery = signal('');
  readonly statusFilter = signal<CreatorStatus | ''>('');

  readonly fmtPrice = formatBRL;
  readonly creatorStatusLabels = CREATOR_STATUS_LABELS;
  readonly creatorStatusBadgeClass = creatorStatusBadgeClass;

  takeRate = 15;

  readonly filteredCreators = computed(() => {
    const q = this.creatorQuery().trim().toLowerCase();
    const st = this.statusFilter();
    return this.allCreators().filter(c => {
      if (st && c.status !== st) return false;
      if (!q) return true;
      return c.displayName.toLowerCase().includes(q)
        || c.userFullName.toLowerCase().includes(q)
        || c.userEmail.toLowerCase().includes(q)
        || (c.mainGear || '').toLowerCase().includes(q);
    });
  });

  ngOnInit(): void {
    this.load();
  }

  takeRateError(): string | null {
    const n = Number(this.takeRate);
    if (!isFinite(n) || n < 1 || n > 40) return 'Informe uma taxa entre 1% e 40%.';
    return null;
  }

  load(): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.api.getAdminOverview().subscribe({
      next: ov => {
        this.overview.set(ov);
        this.takeRate = ov.currentTakeRatePercent;
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.errorMsg.set(humanizeHttpError(err, 'Não foi possível carregar os dados administrativos.'));
      }
    });
    this.api.getAdminCreators().subscribe({
      next: page => this.allCreators.set(page.content),
      error: () => {}
    });
  }

  approve(c: CreatorProfileDto): void {
    if (this.busyCreatorId()) return;
    this.busyCreatorId.set(c.id);
    this.api.approveCreator(c.id).subscribe({
      next: () => {
        this.busyCreatorId.set(null);
        this.toast.show(`Criador "${c.displayName}" aprovado!`, 'success');
        this.load();
      },
      error: err => {
        this.busyCreatorId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível aprovar o criador.'), 'error');
      }
    });
  }

  openModerationModal(c: CreatorProfileDto, mode: 'reject' | 'suspend'): void {
    this.modalMode.set(mode);
    this.modalTarget.set(c);
  }

  confirmModeration(reason: string): void {
    const c = this.modalTarget();
    if (!c || this.busyCreatorId()) return;
    this.busyCreatorId.set(c.id);

    const req$ = this.modalMode() === 'suspend'
      ? this.api.suspendCreator(c.id, reason)
      : this.api.rejectCreator(c.id, reason);

    req$.subscribe({
      next: () => {
        this.busyCreatorId.set(null);
        this.modalTarget.set(null);
        const msg = this.modalMode() === 'suspend'
          ? `Criador "${c.displayName}" suspenso e anúncios pausados.`
          : `Solicitação de "${c.displayName}" recusada.`;
        this.toast.show(msg);
        this.load();
      },
      error: err => {
        this.busyCreatorId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível concluir a ação.'), 'error');
      }
    });
  }

  saveTakeRate(): void {
    if (this.savingTakeRate() || this.takeRateError()) return;
    this.savingTakeRate.set(true);
    this.api.updateTakeRate(Number(this.takeRate)).subscribe({
      next: res => {
        this.savingTakeRate.set(false);
        this.toast.show(`Comissão atualizada para ${res.takeRatePercent}%!`, 'success');
        this.load();
      },
      error: err => {
        this.savingTakeRate.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível atualizar a taxa.'), 'error');
      }
    });
  }
}

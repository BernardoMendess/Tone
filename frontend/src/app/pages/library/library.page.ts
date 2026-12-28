import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AudioPlayerService } from '../../core/services/audio-player.service';
import { ToastService } from '../../core/services/toast.service';
import { LibraryItem, OrderDto, PresignedDownload, formatBRL } from '../../core/models';
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  libraryItemToAudioTrack,
  orderStatusBadgeClass,
  productTypeLabel
} from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-library-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="container">
      <div class="page-header">
        <h1>Minha Biblioteca</h1>
        <p>Acesse seus timbres comprados, baixe atualizações gratuitas dos criadores e acompanhe seus pedidos.</p>
      </div>

      <div class="tabs-bar">
        <button type="button" class="tab-btn" [class.active]="tab() === 'assets'" (click)="tab.set('assets')">
          Meus Timbres ({{ items().length }})
        </button>
        <button type="button" class="tab-btn" [class.active]="tab() === 'orders'" (click)="tab.set('orders')">
          Histórico de Pedidos ({{ orders().length }})
        </button>
      </div>

      @if (lastPresigned(); as pre) {
        <div class="download-banner card" role="status">
          <div>
            <strong>Download iniciado:</strong> <span class="mono">{{ pre.filename }}</span> (v{{ pre.versionNumber }})
            <div class="muted">Se o navegador não iniciou automaticamente, clique ao lado (link válido até {{ pre.expiresAt | date:'HH:mm' }}).</div>
          </div>
          <div class="btn-row">
            <a [href]="pre.downloadUrl" class="btn btn-primary btn-sm" target="_blank" rel="noopener noreferrer">
              Baixar novamente
            </a>
            <button type="button" class="btn btn-ghost btn-sm" (click)="lastPresigned.set(null)" aria-label="Fechar aviso">
              ✕
            </button>
          </div>
        </div>
      }

      @if (tab() === 'assets') {
        @if (loading()) {
          <div class="lib-list">
            @for (s of [1,2,3]; track s) {
              <div class="skeleton card sk-lib"></div>
            }
          </div>
        } @else if (errorMsg()) {
          <div class="empty-state error-state">
            <h3>Não foi possível carregar sua biblioteca</h3>
            <p>{{ errorMsg() }}</p>
            <button type="button" class="btn btn-primary" (click)="loadAll()">Tentar novamente</button>
          </div>
        } @else if (items().length === 0) {
          <div class="empty-state">
            <h3>Sua biblioteca ainda está vazia</h3>
            <p>Adquira seu primeiro timbre ou pacote para liberar downloads vitalícios e todas as futuras atualizações.</p>
            <a routerLink="/" class="btn btn-primary">Explorar catálogo</a>
          </div>
        } @else {
          <!-- Filter toolbar inside Library -->
          <div class="lib-toolbar">
            <input
              type="search"
              class="input lib-search"
              [ngModel]="searchQuery()"
              (ngModelChange)="searchQuery.set($event)"
              placeholder="Filtrar por nome, pedaleira ou criador..."
              aria-label="Filtrar meus timbres"
            />
            @if (updatesCount() > 0) {
              <button
                type="button"
                class="btn btn-sm"
                [class.btn-accent]="onlyUpdates()"
                [class.btn-outline]="!onlyUpdates()"
                (click)="onlyUpdates.set(!onlyUpdates())"
              >
                Com atualização ({{ updatesCount() }})
              </button>
            }
          </div>

          @if (filteredItems().length === 0) {
            <div class="empty-state">
              <h3>Nenhum timbre corresponde ao filtro</h3>
              <p>Limpe a busca para visualizar todos os seus timbres adquiridos.</p>
              <button type="button" class="btn btn-outline" (click)="searchQuery.set(''); onlyUpdates.set(false)">
                Mostrar todos
              </button>
            </div>
          } @else {
            <div class="lib-list">
              @for (item of filteredItems(); track item.productId) {
                <article class="lib-card card">
                  <div class="lib-main">
                    <div class="lib-badges">
                      <span class="badge">{{ productTypeLabel(item.productType) }}</span>
                      <span class="badge mono">{{ item.targetGear }}</span>
                      @if (item.unlockedViaBundleTitle) {
                        <span class="badge badge-dark">Incluído em: {{ item.unlockedViaBundleTitle }}</span>
                      }
                      @if (item.hasUpdate) {
                        <span class="badge badge-accent">Nova versão v{{ item.latestVersion }}</span>
                      }
                    </div>

                    <h3>
                      <a [routerLink]="['/tones', item.slug]">{{ item.title }}</a>
                    </h3>
                    <div class="lib-sub">
                      por <a [routerLink]="['/creators', item.creatorSlug]">{{ item.creatorName }}</a>
                      · {{ item.sourceGear }}
                      · Comprado em {{ item.purchasedAt | date:'dd/MM/yyyy' }}
                    </div>

                    @if (item.hasUpdate && item.latestChangelog) {
                      <div class="changelog-alert">
                        <strong>Novidade na v{{ item.latestVersion }}:</strong> {{ item.latestChangelog }}
                      </div>
                    }
                  </div>

                  <div class="lib-controls">
                    @if (item.versions.length > 0) {
                      <select
                        class="select ver-select mono"
                        [(ngModel)]="selectedVersion[item.productId]"
                        [attr.aria-label]="'Selecionar versão de ' + item.title"
                      >
                        @for (v of item.versions; track v.id) {
                          <option [value]="v.id">v{{ v.versionNumber }} — {{ v.originalFilename }}</option>
                        }
                      </select>
                    }

                    <div class="btn-row">
                      @if (item.demoAudioUrl) {
                        <button type="button" class="btn btn-outline btn-sm" (click)="playDemo(item)">
                          {{ player.isTrackPlaying(item.productId) ? '❚❚ Pausar' : '▶ Ouvir demo' }}
                        </button>
                      }
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        [disabled]="downloadingId() === item.productId"
                        (click)="downloadPatch(item)"
                      >
                        {{ downloadingId() === item.productId ? 'Preparando download...' : '↓ Baixar arquivo' }}
                      </button>
                      <a [routerLink]="['/tones', item.slug]" class="btn btn-ghost btn-sm">Avaliar ★</a>
                    </div>
                  </div>
                </article>
              }
            </div>
          }
        }
      } @else {
        @if (ordersLoading()) {
          <div class="skeleton card sk-lib"></div>
        } @else if (orders().length === 0) {
          <div class="empty-state">
            <h3>Você ainda não realizou pedidos</h3>
            <p>Quando comprar seus primeiros timbres, todos os recibos e pedidos pendentes ficarão registrados aqui.</p>
            <a routerLink="/" class="btn btn-primary">Explorar catálogo</a>
          </div>
        } @else {
          <div class="table-wrap">
            <table class="studio-table responsive-cards">
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Data</th>
                  <th>Pagamento</th>
                  <th>Itens</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                @for (o of orders(); track o.id) {
                  <tr>
                    <td data-label="Pedido" class="mono"><strong>{{ o.orderCode }}</strong></td>
                    <td data-label="Data" class="mono">{{ o.createdAt | date:'dd/MM/yyyy HH:mm' }}</td>
                    <td data-label="Pagamento">{{ paymentMethodLabels[o.paymentMethod] }}</td>
                    <td data-label="Itens">{{ o.items.length }} {{ o.items.length === 1 ? 'timbre' : 'timbres' }}</td>
                    <td data-label="Total" class="mono"><strong>{{ fmtPrice(o.totalAmount) }}</strong></td>
                    <td data-label="Status">
                      <span class="badge" [class]="orderStatusBadgeClass(o.status)">
                        {{ orderStatusLabels[o.status] }}
                      </span>
                    </td>
                    <td data-label="Ação">
                      @if (o.status === 'PENDING_PAYMENT') {
                        <a [routerLink]="['/checkout']" [queryParams]="{ order: o.id }" class="btn btn-accent btn-sm">
                          Retomar pagamento
                        </a>
                      } @else if (o.status === 'PAID') {
                        <button type="button" class="btn btn-outline btn-sm" (click)="tab.set('assets')">Ver arquivos</button>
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
    </div>
  `,
  styles: [`
    .sk-lib { height: 120px; }
    .download-banner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      margin-bottom: 18px;
      background: var(--success-soft);
      border-color: #bbf7d0;
    }
    .lib-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 16px;
    }
    .lib-search {
      flex: 1;
      min-width: 220px;
      max-width: 420px;
    }
    .lib-list { display: flex; flex-direction: column; gap: 14px; }
    .lib-card {
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      @media (min-width: 860px) {
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
      }
    }
    .lib-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .lib-main h3 { margin: 0 0 4px; font-size: 17px; a:hover { color: var(--accent); } }
    .lib-sub { font-size: 13px; color: var(--ink-muted); a { color: var(--ink-secondary); text-decoration: underline; } }
    .changelog-alert {
      margin-top: 10px;
      padding: 9px 12px;
      background: var(--accent-soft);
      border: 1px solid var(--accent-border);
      border-radius: var(--radius-sm);
      font-size: 12.5px;
      color: var(--ink-secondary);
    }
    .lib-controls {
      display: flex;
      flex-direction: column;
      gap: 8px;
      @media (min-width: 860px) { min-width: 280px; }
    }
    .ver-select { font-size: 12px; min-height: 36px; padding: 6px 10px; }
  `]
})
export class LibraryPage implements OnInit {
  private readonly api = inject(ApiService);
  readonly player = inject(AudioPlayerService);
  private readonly toast = inject(ToastService);

  readonly tab = signal<'assets' | 'orders'>('assets');
  readonly items = signal<LibraryItem[]>([]);
  readonly orders = signal<OrderDto[]>([]);
  readonly loading = signal(true);
  readonly ordersLoading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly downloadingId = signal<string | null>(null);
  readonly lastPresigned = signal<PresignedDownload | null>(null);
  readonly searchQuery = signal('');
  readonly onlyUpdates = signal(false);

  readonly fmtPrice = formatBRL;
  readonly orderStatusLabels = ORDER_STATUS_LABELS;
  readonly paymentMethodLabels = PAYMENT_METHOD_LABELS;
  readonly orderStatusBadgeClass = orderStatusBadgeClass;
  readonly productTypeLabel = productTypeLabel;

  selectedVersion: Record<string, string> = {};

  readonly updatesCount = computed(() => this.items().filter(i => i.hasUpdate).length);

  readonly filteredItems = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const updatesOnly = this.onlyUpdates();
    return this.items().filter(item => {
      if (updatesOnly && !item.hasUpdate) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q)
        || item.targetGear.toLowerCase().includes(q)
        || item.sourceGear.toLowerCase().includes(q)
        || item.creatorName.toLowerCase().includes(q);
    });
  });

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading.set(true);
    this.ordersLoading.set(true);
    this.errorMsg.set(null);

    this.api.getLibrary().subscribe({
      next: list => {
        this.items.set(list);
        for (const item of list) {
          if (item.versions.length > 0 && !this.selectedVersion[item.productId]) {
            this.selectedVersion[item.productId] = item.versions[0].id;
          }
        }
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.errorMsg.set(humanizeHttpError(err, 'Não foi possível carregar seus timbres.'));
      }
    });

    this.api.getMyOrders().subscribe({
      next: page => {
        this.orders.set(page.content);
        this.ordersLoading.set(false);
      },
      error: () => {
        this.ordersLoading.set(false);
      }
    });
  }

  playDemo(item: LibraryItem): void {
    const track = libraryItemToAudioTrack(item);
    if (track) this.player.playTrack(track);
  }

  downloadPatch(item: LibraryItem): void {
    if (this.downloadingId()) return;
    this.downloadingId.set(item.productId);
    const versionId = this.selectedVersion[item.productId];
    this.api.presignDownload(item.productId, versionId).subscribe({
      next: res => {
        this.downloadingId.set(null);
        this.lastPresigned.set(res);
        this.toast.show(`Iniciando download de ${res.filename}...`, 'success');
        const link = document.createElement('a');
        link.href = res.downloadUrl;
        link.download = res.filename;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
      },
      error: err => {
        this.downloadingId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível gerar seu download agora.'), 'error');
      }
    });
  }
}

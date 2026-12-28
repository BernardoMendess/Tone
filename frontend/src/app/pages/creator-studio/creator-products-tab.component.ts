import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { ProductCard, formatBRL } from '../../core/models';
import { productTypeLabel } from '../../core/utils/domain-labels';
import { humanizeHttpError } from '../../core/utils/http-error.util';
import { ConfirmModalComponent } from '../../shared/components/confirm-modal.component';
import { CreatorProductWizardComponent } from './creator-product-wizard.component';
import { CreatorProductEditModalComponent } from './creator-product-edit-modal.component';
import { CreatorVersionModalComponent } from './creator-version-modal.component';

@Component({
  selector: 'app-creator-products-tab',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    ConfirmModalComponent,
    CreatorProductWizardComponent,
    CreatorProductEditModalComponent,
    CreatorVersionModalComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (wizardOpen()) {
      <app-creator-product-wizard
        (published)="onWizardPublished()"
        (cancelled)="closeWizard()"
      ></app-creator-product-wizard>
    } @else {
      <div class="products-header">
        <div class="search-filters">
          <input
            type="search"
            class="input prod-search"
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
            placeholder="Buscar nos seus timbres..."
            aria-label="Buscar nos seus timbres"
          />
          <div class="status-pills">
            <button type="button" class="pill" [class.active]="statusFilter() === 'all'" (click)="statusFilter.set('all')">
              Todos ({{ products().length }})
            </button>
            <button type="button" class="pill" [class.active]="statusFilter() === 'active'" (click)="statusFilter.set('active')">
              Ativos
            </button>
            <button type="button" class="pill" [class.active]="statusFilter() === 'paused'" (click)="statusFilter.set('paused')">
              Pausados
            </button>
          </div>
        </div>

        <button type="button" class="btn btn-accent" (click)="wizardOpen.set(true)">
          + Publicar novo timbre
        </button>
      </div>

      @if (products().length === 0) {
        <div class="empty-state">
          <h3>Você ainda não publicou nenhum timbre</h3>
          <p>Publique seu primeiro preset, captura ou IR em 3 passos simples e comece a vender com recebimento via PIX.</p>
          <button type="button" class="btn btn-accent btn-lg" (click)="wizardOpen.set(true)">
            + Publicar meu primeiro timbre
          </button>
        </div>
      } @else if (filteredProducts().length === 0) {
        <div class="empty-state">
          <h3>Nenhum timbre encontrado com esse filtro</h3>
          <button type="button" class="btn btn-outline" (click)="query.set(''); statusFilter.set('all')">
            Limpar filtros
          </button>
        </div>
      } @else {
        <div class="prod-grid">
          @for (p of filteredProducts(); track p.id) {
            <article class="prod-card card" [class.inactive]="!p.active">
              <div class="pc-top">
                <div class="pc-main">
                  <div class="pc-badges">
                    <span class="badge" [class.badge-accent]="p.productType === 'BUNDLE'">
                      {{ productTypeLabel(p.productType) }}
                    </span>
                    <span class="badge mono">v{{ p.currentVersion }}</span>
                    @if (p.active) {
                      <span class="badge badge-success">Ativo</span>
                    } @else {
                      <span class="badge badge-danger">Pausado</span>
                    }
                  </div>
                  <a [routerLink]="['/tones', p.slug]" class="pc-title">{{ p.title }}</a>
                  <div class="pc-meta mono">
                    {{ p.targetGear }} · {{ p.sourceGear }} · {{ p.salesCount }} {{ p.salesCount === 1 ? 'venda' : 'vendas' }}
                  </div>
                </div>
                <strong class="mono pc-price">{{ fmtPrice(p.price) }}</strong>
              </div>

              <div class="pc-actions">
                <button type="button" class="btn btn-outline btn-sm" (click)="editTarget.set(p)">
                  Editar anúncio
                </button>
                @if (p.productType !== 'BUNDLE') {
                  <button type="button" class="btn btn-outline btn-sm" (click)="versionTarget.set(p)">
                    ↑ Nova versão
                  </button>
                }
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  [disabled]="togglingId() === p.id"
                  (click)="onToggleClick(p)"
                >
                  {{ p.active ? 'Pausar' : 'Reativar' }}
                </button>
              </div>
            </article>
          }
        </div>
      }
    }

    <app-creator-product-edit-modal
      [product]="editTarget()"
      (saved)="onEdited()"
      (closed)="editTarget.set(null)"
    ></app-creator-product-edit-modal>

    <app-creator-version-modal
      [product]="versionTarget()"
      (published)="onVersionPublished()"
      (closed)="versionTarget.set(null)"
    ></app-creator-version-modal>

    <app-confirm-modal
      [open]="!!pauseTarget()"
      title="Pausar anúncio no catálogo?"
      [description]="'“' + (pauseTarget()?.title || '') + '” deixará de aparecer nas buscas para novos compradores. Quem já comprou continuará com acesso vitalício na Biblioteca.'"
      confirmLabel="Sim, pausar anúncio"
      variant="danger"
      [busy]="!!togglingId()"
      (confirmed)="confirmPause()"
      (cancelled)="pauseTarget.set(null)"
    ></app-confirm-modal>
  `,
  styles: [`
    .products-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
    }
    .search-filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      flex: 1;
    }
    .prod-search {
      min-width: 200px;
      max-width: 300px;
    }
    .status-pills { display: flex; gap: 6px; }
    .pill {
      padding: 6px 12px;
      border-radius: 99px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--ink-secondary);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      &.active { background: var(--bg-dark); border-color: var(--bg-dark); color: #fff; }
    }

    .prod-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 12px;
      @media (min-width: 820px) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .prod-card {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      &.inactive { background: var(--bg-subtle); opacity: 0.85; }
    }
    .pc-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .pc-main { min-width: 0; flex: 1; }
    .pc-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
    .pc-title {
      display: block;
      font-size: 15.5px;
      font-weight: 600;
      margin-bottom: 4px;
      &:hover { color: var(--accent); }
    }
    .pc-meta { font-size: 12px; color: var(--ink-muted); }
    .pc-price { font-size: 16px; white-space: nowrap; }
    .pc-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
    }
  `]
})
export class CreatorProductsTabComponent {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly products = input<ProductCard[]>([]);
  readonly startInWizard = input<boolean>(false);
  readonly productsChanged = output<void>();
  readonly wizardClosed = output<void>();

  readonly wizardOpen = signal(false);

  constructor() {
    effect(() => {
      if (this.startInWizard()) {
        this.wizardOpen.set(true);
      }
    });
  }
  readonly editTarget = signal<ProductCard | null>(null);
  readonly versionTarget = signal<ProductCard | null>(null);
  readonly pauseTarget = signal<ProductCard | null>(null);
  readonly togglingId = signal<string | null>(null);
  readonly query = signal('');
  readonly statusFilter = signal<'all' | 'active' | 'paused'>('all');

  readonly fmtPrice = formatBRL;
  readonly productTypeLabel = productTypeLabel;

  readonly filteredProducts = computed(() => {
    const q = this.query().trim().toLowerCase();
    const st = this.statusFilter();
    return this.products().filter(p => {
      if (st === 'active' && !p.active) return false;
      if (st === 'paused' && p.active) return false;
      if (!q) return true;
      return p.title.toLowerCase().includes(q)
        || p.targetGear.toLowerCase().includes(q)
        || p.sourceGear.toLowerCase().includes(q);
    });
  });

  openWizard(): void {
    this.wizardOpen.set(true);
  }

  closeWizard(): void {
    this.wizardOpen.set(false);
    this.wizardClosed.emit();
  }

  onWizardPublished(): void {
    this.wizardOpen.set(false);
    this.wizardClosed.emit();
    this.productsChanged.emit();
  }

  onEdited(): void {
    this.editTarget.set(null);
    this.productsChanged.emit();
  }

  onVersionPublished(): void {
    this.versionTarget.set(null);
    this.productsChanged.emit();
  }

  onToggleClick(p: ProductCard): void {
    if (p.active) {
      this.pauseTarget.set(p);
      return;
    }
    this.togglingId.set(p.id);
    this.api.updateProduct(p.id, { active: true }).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.toast.show(`"${p.title}" reativado no catálogo!`, 'success');
        this.productsChanged.emit();
      },
      error: err => {
        this.togglingId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível reativar o anúncio.'), 'error');
      }
    });
  }

  confirmPause(): void {
    const target = this.pauseTarget();
    if (!target || this.togglingId()) return;
    this.togglingId.set(target.id);
    this.api.deactivateProduct(target.id).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.pauseTarget.set(null);
        this.toast.show(`"${target.title}" pausado no catálogo.`);
        this.productsChanged.emit();
      },
      error: err => {
        this.togglingId.set(null);
        this.toast.show(humanizeHttpError(err, 'Não foi possível pausar o anúncio.'), 'error');
      }
    });
  }
}

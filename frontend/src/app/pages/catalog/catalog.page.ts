import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, of, switchMap, tap } from 'rxjs';
import { ApiService, CatalogSearchParams } from '../../core/services/api.service';
import {
  FilterOptions,
  PICKUP_LABELS,
  PRODUCT_TYPE_LABELS,
  PageResponse,
  PickupType,
  ProductCard,
  ProductType
} from '../../core/models';
import { ToneCardComponent } from '../../shared/components/tone-card.component';
import { humanizeHttpError } from '../../core/utils/http-error.util';

interface FilterChip {
  key: 'q' | 'genre' | 'targetGear' | 'sourceGear' | 'pickupType' | 'productType';
  label: string;
  value: string;
}

@Component({
  selector: 'app-catalog-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ToneCardComponent],
  template: `
    <!-- Clean Audio-First Hero Strip -->
    <section class="hero-strip">
      <div class="container hero-inner">
        <div class="hero-copy">
          <div class="eyebrow mono">TIMBRES PRONTOS PARA TOCAR · VOLUME NIVELADO EM TODAS AS DEMOS</div>
          <h1>Ouça o timbre antes de tocar. Baixe na hora.</h1>
          <p>
            Presets de pedaleiras, capturas neurais e Impulse Responses de criadores verificados —
            com demonstrações reais, pagamento via PIX e acesso vitalício na sua biblioteca.
          </p>
        </div>

        <form class="search-bar" (ngSubmit)="applyFilters(true)" role="search">
          <div class="search-input-wrap">
            <input
              type="search"
              class="input search-input"
              [(ngModel)]="filters.q"
              (ngModelChange)="onSearchInput()"
              name="q"
              placeholder="Buscar por amp, pedaleira, gênero ou criador..."
              aria-label="Buscar timbres"
            />
          </div>
          <div class="search-btns">
            <button type="submit" class="btn btn-primary">Buscar</button>
            <button
              type="button"
              class="btn btn-outline mobile-filter-btn"
              (click)="mobileFiltersOpen.set(true)"
            >
              Filtros
              @if (activeFilterCount() > 0) {
                <span class="filter-count mono">{{ activeFilterCount() }}</span>
              }
            </button>
          </div>
        </form>

        <!-- Quick discovery chips -->
        @if ((filterOptions()?.targetGears?.length ?? 0) > 0) {
          <div class="quick-pills" aria-label="Atalhos de equipamento">
            <button
              type="button"
              class="quick-pill"
              [class.active]="filters.productType === 'BUNDLE'"
              (click)="toggleQuickBundle()"
            >
              Pacotes com desconto
            </button>
            @for (gear of (filterOptions()?.targetGears ?? []).slice(0, 5); track gear) {
              <button
                type="button"
                class="quick-pill"
                [class.active]="filters.targetGear === gear"
                (click)="toggleQuickGear(gear)"
              >
                {{ gear }}
              </button>
            }
          </div>
        }
      </div>
    </section>

    <div class="container catalog-layout">
      <!-- Mobile Drawer Backdrop -->
      @if (mobileFiltersOpen()) {
        <div class="filter-backdrop" (click)="mobileFiltersOpen.set(false)" role="presentation"></div>
      }

      <aside class="filter-sidebar card" [class.open]="mobileFiltersOpen()" aria-label="Filtros do catálogo">
        <div class="filter-head">
          <h2>Filtrar timbres</h2>
          <div class="filter-head-actions">
            @if (activeFilterCount() > 0) {
              <button type="button" class="clear-btn" (click)="clearFilters()">Limpar tudo</button>
            }
            <button type="button" class="close-drawer-btn" (click)="mobileFiltersOpen.set(false)" aria-label="Fechar filtros">
              ✕
            </button>
          </div>
        </div>

        <div class="field">
          <label for="f-target">Sua pedaleira / plugin</label>
          <select id="f-target" class="select" [(ngModel)]="filters.targetGear" (change)="applyFilters(true)">
            <option value="">Todos os equipamentos</option>
            @for (t of filterOptions()?.targetGears ?? []; track t) {
              <option [value]="t">{{ t }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="f-genre">Estilo / Gênero</label>
          <select id="f-genre" class="select" [(ngModel)]="filters.genre" (change)="applyFilters(true)">
            <option value="">Todos os gêneros</option>
            @for (g of filterOptions()?.genres ?? []; track g) {
              <option [value]="g">{{ g }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="f-source">Amplificador / Gabinete</label>
          <select id="f-source" class="select" [(ngModel)]="filters.sourceGear" (change)="applyFilters(true)">
            <option value="">Todos os amplificadores</option>
            @for (s of filterOptions()?.sourceGears ?? []; track s) {
              <option [value]="s">{{ s }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="f-pickup">Captação da guitarra</label>
          <select id="f-pickup" class="select" [(ngModel)]="filters.pickupType" (change)="applyFilters(true)">
            <option value="">Qualquer captação</option>
            @for (p of pickupTypes; track p) {
              <option [value]="p">{{ pickupLabels[p] }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="f-type">Tipo de produto</label>
          <select id="f-type" class="select" [(ngModel)]="filters.productType" (change)="applyFilters(true)">
            <option value="">Todos os formatos</option>
            @for (pt of productTypes; track pt) {
              <option [value]="pt">{{ productTypeLabels[pt] }}</option>
            }
          </select>
        </div>

        <div class="drawer-apply">
          <button type="button" class="btn btn-primary full" (click)="mobileFiltersOpen.set(false)">
            Ver {{ totalElements() }} {{ totalElements() === 1 ? 'timbre' : 'timbres' }}
          </button>
        </div>
      </aside>

      <section class="results-col">
        @if (activeChips().length > 0) {
          <div class="active-chips" role="region" aria-label="Filtros ativos">
            @for (chip of activeChips(); track chip.key) {
              <button type="button" class="active-chip" (click)="removeFilter(chip.key)">
                <span>{{ chip.label }}: <strong>{{ chip.value }}</strong></span>
                <span class="chip-x" aria-hidden="true">×</span>
              </button>
            }
            <button type="button" class="clear-btn" (click)="clearFilters()">Limpar todos</button>
          </div>
        }

        <div class="results-toolbar">
          <div class="results-count mono">
            @if (loading()) {
              Buscando timbres...
            } @else {
              {{ totalElements() }} {{ totalElements() === 1 ? 'timbre encontrado' : 'timbres encontrados' }}
            }
          </div>

          <div class="sort-wrap">
            <label for="sort-sel">Ordenar:</label>
            <select id="sort-sel" class="select select-sm" [(ngModel)]="filters.sort" (change)="applyFilters(true)">
              <option value="popular">Mais vendidos</option>
              <option value="newest">Mais recentes</option>
              <option value="rating">Melhor avaliados</option>
              <option value="price_asc">Menor preço</option>
              <option value="price_desc">Maior preço</option>
            </select>
          </div>
        </div>

        @if (loading()) {
          <div class="tone-grid-3">
            @for (s of [1,2,3,4,5,6]; track s) {
              <div class="card skeleton-card">
                <div class="skeleton sk-top"></div>
                <div class="sk-body">
                  <div class="skeleton-line sk-w40"></div>
                  <div class="skeleton-line sk-w80"></div>
                  <div class="skeleton-line sk-w60"></div>
                  <div class="skeleton sk-box"></div>
                </div>
              </div>
            }
          </div>
        } @else if (errorMessage()) {
          <div class="empty-state error-state">
            <h3>Não foi possível carregar o catálogo</h3>
            <p>{{ errorMessage() }}</p>
            <button type="button" class="btn btn-primary" (click)="retry()">Tentar novamente</button>
          </div>
        } @else if (products().length === 0) {
          <div class="empty-state">
            <h3>Nenhum timbre encontrado com esses filtros</h3>
            <p>Experimente remover um dos critérios selecionados ou limpar a busca para ver todos os timbres disponíveis.</p>
            <button type="button" class="btn btn-primary" (click)="clearFilters()">Ver todos os timbres</button>
          </div>
        } @else {
          <div class="tone-grid-3">
            @for (p of products(); track p.id) {
              <app-tone-card [product]="p" [siblingProducts]="products()"></app-tone-card>
            }
          </div>

          @if (totalPages() > 1) {
            <div class="pager">
              <button type="button" class="btn btn-outline btn-sm" (click)="goToPage(currentPage() - 1)" [disabled]="currentPage() === 0">
                ← Anterior
              </button>
              <span class="mono pager-info">Página {{ currentPage() + 1 }} de {{ totalPages() }}</span>
              <button type="button" class="btn btn-outline btn-sm" (click)="goToPage(currentPage() + 1)" [disabled]="currentPage() + 1 >= totalPages()">
                Próxima →
              </button>
            </div>
          }
        }
      </section>
    </div>
  `,
  styles: [`
    .hero-strip {
      background: var(--bg-surface);
      border-bottom: 1px solid var(--border);
      padding: 26px 0 22px;
      margin-bottom: 22px;
    }
    .hero-inner {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .eyebrow {
      font-size: 11px;
      letter-spacing: 0.05em;
      color: var(--accent);
      font-weight: 600;
      margin-bottom: 8px;
    }
    .hero-copy h1 {
      margin: 0 0 8px;
      font-size: clamp(22px, 3vw, 31px);
      line-height: 1.16;
      letter-spacing: -0.025em;
      max-width: 720px;
    }
    .hero-copy p {
      margin: 0;
      color: var(--ink-secondary);
      font-size: 14.5px;
      max-width: 680px;
    }

    .search-bar {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 760px;
      @media (min-width: 640px) {
        flex-direction: row;
        align-items: center;
      }
    }
    .search-input-wrap { flex: 1; }
    .search-input {
      height: 44px;
      font-size: 14.5px;
    }
    .search-btns {
      display: flex;
      gap: 8px;
      button { flex: 1; }
      @media (min-width: 640px) {
        button { flex: none; }
      }
    }
    .mobile-filter-btn {
      display: inline-flex;
      @media (min-width: 960px) { display: none; }
    }
    .filter-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 99px;
      background: var(--accent);
      color: #fff;
      font-size: 11px;
    }

    .quick-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .quick-pill {
      padding: 6px 12px;
      border-radius: 99px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--ink-secondary);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.14s;
      &:hover { border-color: var(--border-strong); color: var(--ink); }
      &.active {
        background: var(--bg-dark);
        border-color: var(--bg-dark);
        color: #fff;
      }
    }

    .catalog-layout {
      display: grid;
      grid-template-columns: 1fr;
      gap: 22px;
      align-items: start;
      @media (min-width: 960px) {
        grid-template-columns: 264px 1fr;
      }
    }

    .filter-backdrop {
      position: fixed;
      inset: 0;
      z-index: 95;
      background: rgba(17, 18, 21, 0.48);
      @media (min-width: 960px) { display: none; }
    }

    .filter-sidebar {
      padding: 18px;
      display: none;
      &.open {
        display: block;
        position: fixed;
        z-index: 100;
        left: 0;
        right: 0;
        bottom: 0;
        max-height: 84vh;
        overflow-y: auto;
        border-radius: 16px 16px 0 0;
        box-shadow: var(--shadow-lg);
      }
      @media (min-width: 960px) {
        display: block;
        position: sticky;
        top: 78px;
        max-height: none;
        border-radius: var(--radius-md);
      }
    }
    .filter-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      h2 { margin: 0; font-size: 15px; font-weight: 600; }
    }
    .filter-head-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .close-drawer-btn {
      width: 34px;
      height: 34px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      border-radius: 8px;
      cursor: pointer;
      @media (min-width: 960px) { display: none; }
    }
    .drawer-apply {
      margin-top: 16px;
      @media (min-width: 960px) { display: none; }
    }
    .clear-btn {
      background: transparent;
      border: none;
      color: var(--accent);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      padding: 4px 2px;
      &:hover { text-decoration: underline; }
    }

    .active-chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      margin-bottom: 14px;
    }
    .active-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 99px;
      border: 1px solid var(--accent-border);
      background: var(--accent-soft);
      color: var(--ink);
      font-size: 12.5px;
      cursor: pointer;
      &:hover { background: #ffedd5; }
      .chip-x { font-weight: 700; color: var(--accent); }
    }

    .results-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .results-count {
      font-size: 12.5px;
      color: var(--ink-muted);
    }
    .sort-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
      label { font-size: 12.5px; color: var(--ink-muted); }
    }
    .select-sm {
      width: auto;
      min-height: 34px;
      padding: 5px 10px;
      font-size: 12.5px;
    }

    .skeleton-card {
      overflow: hidden;
      .sk-top { height: 62px; border-radius: 0; }
      .sk-body {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .sk-w40 { width: 40%; }
      .sk-w80 { width: 85%; height: 18px; }
      .sk-w60 { width: 60%; }
      .sk-box { height: 52px; margin-top: 6px; }
    }

    .pager {
      margin-top: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
    }
    .pager-info { font-size: 12.5px; color: var(--ink-muted); }
  `]
})
export class CatalogPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly products = signal<ProductCard[]>([]);
  readonly totalElements = signal(0);
  readonly currentPage = signal(0);
  readonly totalPages = signal(0);
  readonly filterOptions = signal<FilterOptions | null>(null);
  readonly loading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly mobileFiltersOpen = signal(false);

  readonly pickupLabels = PICKUP_LABELS;
  readonly productTypeLabels = PRODUCT_TYPE_LABELS;
  readonly pickupTypes: PickupType[] = ['SINGLE_COIL', 'HUMBUCKER', 'P90', 'ACTIVE', 'PIEZO', 'ANY'];
  readonly productTypes: ProductType[] = ['PATCH', 'CAPTURE', 'IR', 'BUNDLE'];

  filters: CatalogSearchParams = {
    q: '',
    genre: '',
    targetGear: '',
    sourceGear: '',
    pickupType: '',
    productType: '',
    sort: 'popular',
    page: 0,
    size: 24
  };

  private readonly filtersSnapshot = signal<CatalogSearchParams>({ ...this.filters });
  private readonly searchDebounce$ = new Subject<void>();
  private readonly fetchTrigger$ = new Subject<CatalogSearchParams>();

  readonly activeChips = computed<FilterChip[]>(() => {
    const f = this.filtersSnapshot();
    const chips: FilterChip[] = [];
    if (f.q?.trim()) chips.push({ key: 'q', label: 'Busca', value: f.q.trim() });
    if (f.targetGear) chips.push({ key: 'targetGear', label: 'Pedaleira', value: f.targetGear });
    if (f.genre) chips.push({ key: 'genre', label: 'Gênero', value: f.genre });
    if (f.sourceGear) chips.push({ key: 'sourceGear', label: 'Amp', value: f.sourceGear });
    if (f.pickupType) chips.push({ key: 'pickupType', label: 'Captação', value: PICKUP_LABELS[f.pickupType] });
    if (f.productType) chips.push({ key: 'productType', label: 'Tipo', value: PRODUCT_TYPE_LABELS[f.productType] });
    return chips;
  });

  readonly activeFilterCount = computed(() =>
    this.activeChips().filter(c => c.key !== 'q').length
  );

  ngOnInit(): void {
    this.api.getFilterOptions().subscribe({
      next: opts => this.filterOptions.set(opts),
      error: () => {}
    });

    this.searchDebounce$.pipe(
      debounceTime(280),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.applyFilters(true));

    this.fetchTrigger$.pipe(
      tap(() => {
        this.loading.set(true);
        this.errorMessage.set(null);
      }),
      switchMap(params =>
        this.api.searchProducts(params).pipe(
          catchError(err => {
            this.errorMessage.set(humanizeHttpError(err, 'Não foi possível carregar os timbres no momento.'));
            return of<PageResponse<ProductCard> | null>(null);
          })
        )
      ),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(page => {
      if (page) {
        this.products.set(page.content);
        this.totalElements.set(page.totalElements);
        this.currentPage.set(page.page);
        this.totalPages.set(page.totalPages);
      }
      this.loading.set(false);
    });

    // Bidirectional sync with URL queryParams (preserves filters on Back navigation & navbar search)
    this.route.queryParamMap.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(qp => {
      this.filters = {
        q: qp.get('q') || '',
        genre: qp.get('genre') || '',
        targetGear: qp.get('targetGear') || '',
        sourceGear: qp.get('sourceGear') || '',
        pickupType: (qp.get('pickupType') as PickupType) || '',
        productType: (qp.get('productType') as ProductType) || '',
        sort: qp.get('sort') || 'popular',
        page: Math.max(0, Number(qp.get('page') || 0) || 0),
        size: 24
      };
      this.filtersSnapshot.set({ ...this.filters });
      this.fetchTrigger$.next({ ...this.filters });
    });
  }

  onSearchInput(): void {
    this.searchDebounce$.next();
  }

  applyFilters(resetPage = false): void {
    if (resetPage) {
      this.filters.page = 0;
    }
    this.syncUrl();
  }

  toggleQuickGear(gear: string): void {
    this.filters.targetGear = this.filters.targetGear === gear ? '' : gear;
    this.applyFilters(true);
  }

  toggleQuickBundle(): void {
    this.filters.productType = this.filters.productType === 'BUNDLE' ? '' : 'BUNDLE';
    this.applyFilters(true);
  }

  removeFilter(key: FilterChip['key']): void {
    this.filters[key] = '' as never;
    this.applyFilters(true);
  }

  goToPage(page: number): void {
    if (page < 0 || page >= this.totalPages()) return;
    this.filters.page = page;
    this.syncUrl();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  clearFilters(): void {
    this.filters = {
      q: '',
      genre: '',
      targetGear: '',
      sourceGear: '',
      pickupType: '',
      productType: '',
      sort: 'popular',
      page: 0,
      size: 24
    };
    this.mobileFiltersOpen.set(false);
    this.syncUrl();
  }

  retry(): void {
    this.fetchTrigger$.next({ ...this.filters });
  }

  private syncUrl(): void {
    const queryParams: Record<string, string | number | null> = {
      q: this.filters.q?.trim() || null,
      genre: this.filters.genre || null,
      targetGear: this.filters.targetGear || null,
      sourceGear: this.filters.sourceGear || null,
      pickupType: this.filters.pickupType || null,
      productType: this.filters.productType || null,
      sort: this.filters.sort && this.filters.sort !== 'popular' ? this.filters.sort : null,
      page: this.filters.page && this.filters.page > 0 ? this.filters.page : null
    };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      replaceUrl: true
    });
  }
}

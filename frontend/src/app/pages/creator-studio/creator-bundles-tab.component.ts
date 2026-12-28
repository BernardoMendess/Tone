import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { ProductCard, formatBRL } from '../../core/models';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';
import { formatCurrencyInput, parseCurrencyInput } from '../../core/utils/input-masks';

@Component({
  selector: 'app-creator-bundles-tab',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card pad narrow">
      <h2>Criar pacote promocional</h2>
      <p class="muted-p">
        Agrupe 2 ou mais dos seus timbres individuais ativos com desconto especial para aumentar o ticket médio das suas vendas.
      </p>

      @if (individualProducts().length < 2) {
        <div class="empty-state">
          <h3>Você precisa de pelo menos 2 timbres ativos</h3>
          <p>
            No momento você tem {{ individualProducts().length }} {{ individualProducts().length === 1 ? 'timbre individual ativo' : 'timbres individuais ativos' }}.
            Publique mais timbres para montar pacotes promocionais com desconto.
          </p>
          <button type="button" class="btn btn-accent" (click)="goPublishProduct.emit()">
            + Publicar timbre
          </button>
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="publishBundle()" novalidate>
          <div class="field">
            <label>1. Selecione os timbres incluídos (mínimo 2) *</label>
            <div class="check-list">
              @for (p of individualProducts(); track p.id) {
                <label class="check-row" [class.checked]="selectedIds().has(p.id)">
                  <input type="checkbox" [checked]="selectedIds().has(p.id)" (change)="toggleItem(p.id)"/>
                  <span class="item-main">
                    <strong>{{ p.title }}</strong>
                    <span class="mono muted">{{ p.targetGear }}</span>
                  </span>
                  <strong class="mono">{{ fmtPrice(p.price) }}</strong>
                </label>
              }
            </div>
            @if (selectedIds().size > 0 && selectedIds().size < 2) {
              <span class="field-hint">Selecione pelo menos mais 1 timbre para formar um pacote.</span>
            }
          </div>

          @if (selectedIds().size >= 2) {
            <div class="bundle-math">
              <div class="math-row">
                <span>Soma dos {{ selectedIds().size }} timbres separados:</span>
                <strong class="mono">{{ fmtPrice(bundleSum()) }}</strong>
              </div>
              @if (bundleDiscount() > 0) {
                <div class="math-row ok">
                  <span>Desconto exibido ao comprador:</span>
                  <span class="badge badge-success">-{{ bundleDiscount() }}% (economiza {{ fmtPrice(bundleSum() - currentPromoPrice()) }})</span>
                </div>
              } @else if (currentPromoPrice() >= bundleSum()) {
                <div class="field-error">
                  O preço do pacote precisa ser menor que a soma individual ({{ fmtPrice(bundleSum()) }}) para oferecer desconto real.
                </div>
              }
            </div>
          }

          <div class="grid-2">
            <div class="field">
              <label for="bun-title">2. Nome do pacote *</label>
              <input
                id="bun-title"
                class="input"
                [class.is-invalid]="!!errorFor('title')"
                formControlName="title"
                placeholder="Ex.: Pack Completo Estúdio 2026"
              />
              @if (errorFor('title'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="bun-price">3. Preço promocional (R$) *</label>
              <div class="money-wrap">
                <span class="money-prefix mono">R$</span>
                <input
                  id="bun-price"
                  type="text"
                  inputmode="numeric"
                  class="input mono money-input"
                  [class.is-invalid]="!!errorFor('promotionalPrice') || priceTooHigh()"
                  [value]="priceDisplay()"
                  (input)="onPriceInput($event)"
                  (blur)="form.controls.promotionalPrice.markAsTouched()"
                />
              </div>
              @if (errorFor('promotionalPrice'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>

          <div class="field">
            <div class="label-row">
              <label for="bun-desc">Descrição do pacote *</label>
              <span class="mono muted">{{ (form.controls.description.value || '').length }} / 4000</span>
            </div>
            <textarea
              id="bun-desc"
              class="textarea"
              [class.is-invalid]="!!errorFor('description')"
              formControlName="description"
              rows="3"
              placeholder="Explique o que o comprador ganha ao levar este pacote completo..."
            ></textarea>
            @if (errorFor('description'); as err) { <span class="field-error">{{ err }}</span> }
          </div>

          <button
            type="submit"
            class="btn btn-accent btn-lg"
            [disabled]="saving() || selectedIds().size < 2 || priceTooHigh()"
          >
            {{ saving() ? 'Publicando pacote...' : 'Publicar pacote promocional' }}
          </button>
        </form>
      }
    </section>
  `,
  styles: [`
    .narrow { max-width: 760px; }
    h2 { margin: 0 0 6px; font-size: 18px; }
    .muted-p { color: var(--ink-muted); font-size: 14px; margin: 0 0 18px; }
    .check-list { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
    .check-row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 11px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: all 0.14s;
      &:hover { border-color: var(--border-strong); background: var(--bg-subtle); }
      &.checked { border-color: var(--accent); background: var(--accent-soft); }
    }
    .item-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      strong { font-size: 13.5px; color: var(--ink); }
    }
    .bundle-math {
      margin: 4px 0 16px;
      padding: 12px 14px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 13px;
    }
    .math-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .money-wrap { position: relative; display: flex; align-items: center; }
    .money-prefix { position: absolute; left: 12px; font-size: 13px; color: var(--ink-muted); pointer-events: none; }
    .money-input { padding-left: 38px; }
  `]
})
export class CreatorBundlesTabComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly products = input<ProductCard[]>([]);
  readonly bundleCreated = output<void>();
  readonly goPublishProduct = output<void>();

  readonly saving = signal(false);
  readonly selectedIds = signal<Set<string>>(new Set());
  readonly currentPromoPrice = signal(0);
  readonly priceDisplay = signal('0,00');
  readonly fmtPrice = formatBRL;

  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(180)]],
    description: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(4000)]],
    promotionalPrice: [0, [Validators.required, Validators.min(5)]]
  });

  readonly individualProducts = computed(() =>
    this.products().filter(p => p.productType !== 'BUNDLE' && p.active)
  );

  readonly bundleSum = computed(() => {
    const ids = this.selectedIds();
    return this.individualProducts()
      .filter(p => ids.has(p.id))
      .reduce((s, p) => s + p.price, 0);
  });

  readonly priceTooHigh = computed(() =>
    this.selectedIds().size >= 2 && this.currentPromoPrice() >= this.bundleSum()
  );

  readonly bundleDiscount = computed(() => {
    const sum = this.bundleSum();
    const promo = this.currentPromoPrice();
    if (sum <= 0 || promo <= 0 || promo >= sum) return 0;
    return Math.round(((sum - promo) / sum) * 100);
  });

  errorFor(field: keyof typeof this.form.controls): string | null {
    return getControlErrorMessage(this.form.controls[field]);
  }

  toggleItem(productId: string): void {
    const next = new Set(this.selectedIds());
    if (next.has(productId)) next.delete(productId);
    else next.add(productId);
    this.selectedIds.set(next);

    // Suggest an automatic 20% discount whenever selection updates
    const newSum = this.bundleSum();
    if (newSum > 0) {
      const suggested = Math.max(5, Math.round(newSum * 0.8 * 100) / 100);
      this.currentPromoPrice.set(suggested);
      this.priceDisplay.set(formatCurrencyInput(suggested));
      this.form.controls.promotionalPrice.setValue(suggested);
    }
  }

  onPriceInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const numeric = parseCurrencyInput(input.value);
    const formatted = formatCurrencyInput(numeric);
    this.priceDisplay.set(formatted);
    input.value = formatted;
    this.currentPromoPrice.set(numeric);
    this.form.controls.promotionalPrice.setValue(numeric);
    this.form.controls.promotionalPrice.markAsDirty();
  }

  publishBundle(): void {
    if (this.saving()) return;
    if (this.selectedIds().size < 2) {
      this.toast.show('Selecione pelo menos 2 timbres para criar o pacote.', 'error');
      return;
    }
    if (this.form.invalid || this.priceTooHigh()) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    this.saving.set(true);
    this.api.createBundle({
      title: v.title.trim(),
      description: v.description.trim(),
      promotionalPrice: Number(v.promotionalPrice.toFixed(2)),
      includedProductIds: Array.from(this.selectedIds())
    }).subscribe({
      next: b => {
        this.saving.set(false);
        this.selectedIds.set(new Set());
        this.currentPromoPrice.set(0);
        this.priceDisplay.set('0,00');
        this.form.reset({ title: '', description: '', promotionalPrice: 0 });
        this.toast.show(`Pacote "${b.title}" publicado com sucesso!`, 'success');
        this.bundleCreated.emit();
      },
      error: err => {
        this.saving.set(false);
        applyServerFieldErrors(this.form, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível publicar o pacote.'), 'error');
      }
    });
  }
}

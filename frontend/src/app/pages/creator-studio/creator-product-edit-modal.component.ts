import { ChangeDetectionStrategy, Component, HostListener, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { PICKUP_LABELS, PickupType, ProductCard } from '../../core/models';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';
import {
  formatCurrencyInput,
  httpsUrlValidator,
  parseCurrencyInput
} from '../../core/utils/input-masks';

@Component({
  selector: 'app-creator-product-edit-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (product(); as p) {
      <div class="modal-backdrop" (click)="close()" role="presentation">
        <div class="modal-card card" role="dialog" aria-modal="true" aria-labelledby="edit-title" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3 id="edit-title">Editar anúncio</h3>
              <span class="muted">{{ p.title }}</span>
            </div>
            <button type="button" class="close-x" [disabled]="saving()" (click)="close()" aria-label="Fechar">✕</button>
          </div>

          <form [formGroup]="form" (ngSubmit)="save(p.id)" novalidate>
            <div class="grid-2">
              <div class="field">
                <label for="ed-title">Nome do timbre *</label>
                <input id="ed-title" class="input" [class.is-invalid]="!!errorFor('title')" formControlName="title"/>
                @if (errorFor('title'); as err) { <span class="field-error">{{ err }}</span> }
              </div>

              <div class="field">
                <label for="ed-price">Preço (R$) *</label>
                <div class="money-wrap">
                  <span class="money-prefix mono">R$</span>
                  <input
                    id="ed-price"
                    type="text"
                    inputmode="numeric"
                    class="input mono money-input"
                    [class.is-invalid]="!!errorFor('price')"
                    [value]="priceDisplay()"
                    (input)="onPriceInput($event)"
                  />
                </div>
                @if (errorFor('price'); as err) { <span class="field-error">{{ err }}</span> }
              </div>
            </div>

            <div class="field">
              <label for="ed-desc">Descrição técnica *</label>
              <textarea id="ed-desc" class="textarea" [class.is-invalid]="!!errorFor('description')" formControlName="description" rows="4"></textarea>
              @if (errorFor('description'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="ed-target">Equipamento de destino *</label>
                <input id="ed-target" class="input" [class.is-invalid]="!!errorFor('targetGear')" formControlName="targetGear"/>
                @if (errorFor('targetGear'); as err) { <span class="field-error">{{ err }}</span> }
              </div>
              <div class="field">
                <label for="ed-source">Amplificador de origem *</label>
                <input id="ed-source" class="input" [class.is-invalid]="!!errorFor('sourceGear')" formControlName="sourceGear"/>
                @if (errorFor('sourceGear'); as err) { <span class="field-error">{{ err }}</span> }
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="ed-genre">Gênero musical *</label>
                <input id="ed-genre" class="input" [class.is-invalid]="!!errorFor('genre')" formControlName="genre"/>
                @if (errorFor('genre'); as err) { <span class="field-error">{{ err }}</span> }
              </div>
              <div class="field">
                <label for="ed-pickup">Captação *</label>
                <select id="ed-pickup" class="select" formControlName="pickupType">
                  @for (pt of pickupTypes; track pt) {
                    <option [value]="pt">{{ pickupLabels[pt] }}</option>
                  }
                </select>
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="ed-tags">Tags</label>
                <input id="ed-tags" class="input" formControlName="tags" placeholder="worship, clean, helix"/>
              </div>
              <div class="field">
                <label for="ed-yt">Vídeo YouTube (opcional)</label>
                <input id="ed-yt" class="input" [class.is-invalid]="!!errorFor('videoUrl')" formControlName="videoUrl" placeholder="https://youtube.com/..."/>
                @if (errorFor('videoUrl'); as err) { <span class="field-error">{{ err }}</span> }
              </div>
            </div>

            <div class="modal-actions">
              <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="close()">Cancelar</button>
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Salvando...' : 'Salvar alterações' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 140;
      background: rgba(17, 18, 21, 0.52);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .modal-card {
      width: 100%;
      max-width: 640px;
      max-height: 90vh;
      overflow-y: auto;
      padding: 22px;
      box-shadow: var(--shadow-lg);
    }
    .modal-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 16px;
      h3 { margin: 0 0 2px; font-size: 17px; }
    }
    .close-x {
      width: 34px;
      height: 34px;
      border: none;
      background: transparent;
      color: var(--ink-muted);
      border-radius: 6px;
      cursor: pointer;
      &:hover { background: var(--bg-subtle); color: var(--ink); }
    }
    .money-wrap { position: relative; display: flex; align-items: center; }
    .money-prefix { position: absolute; left: 12px; font-size: 13px; color: var(--ink-muted); pointer-events: none; }
    .money-input { padding-left: 38px; }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
    }
  `]
})
export class CreatorProductEditModalComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly product = input<ProductCard | null>(null);
  readonly saved = output<ProductCard>();
  readonly closed = output<void>();

  readonly saving = signal(false);
  readonly priceDisplay = signal('0,00');
  readonly pickupLabels = PICKUP_LABELS;
  readonly pickupTypes: PickupType[] = ['SINGLE_COIL', 'HUMBUCKER', 'P90', 'ACTIVE', 'PIEZO', 'ANY'];

  readonly form = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(180)]],
    price: [1, [Validators.required, Validators.min(1)]],
    description: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(4000)]],
    targetGear: ['', [Validators.required, Validators.maxLength(120)]],
    sourceGear: ['', [Validators.required, Validators.maxLength(120)]],
    genre: ['', [Validators.required, Validators.maxLength(80)]],
    pickupType: ['HUMBUCKER' as PickupType, [Validators.required]],
    tags: ['', [Validators.maxLength(500)]],
    videoUrl: ['', [Validators.maxLength(500), httpsUrlValidator(['youtube.com', 'www.youtube.com', 'youtu.be'])]]
  });

  constructor() {
    effect(() => {
      const p = this.product();
      if (p) {
        this.form.reset({
          title: p.title,
          price: p.price,
          description: p.description,
          targetGear: p.targetGear,
          sourceGear: p.sourceGear,
          genre: p.genre,
          pickupType: p.pickupType,
          tags: (p.tags ?? []).join(', '),
          videoUrl: ''
        });
        this.priceDisplay.set(formatCurrencyInput(p.price));
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.product() && !this.saving()) this.close();
  }

  errorFor(field: keyof typeof this.form.controls): string | null {
    return getControlErrorMessage(this.form.controls[field]);
  }

  onPriceInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const numeric = parseCurrencyInput(input.value);
    const formatted = formatCurrencyInput(numeric);
    this.priceDisplay.set(formatted);
    input.value = formatted;
    this.form.controls.price.setValue(numeric);
    this.form.controls.price.markAsDirty();
  }

  close(): void {
    if (this.saving()) return;
    this.closed.emit();
  }

  save(productId: string): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const val = this.form.getRawValue();
    const payload: Record<string, unknown> = {
      title: val.title.trim(),
      price: Number(val.price.toFixed(2)),
      description: val.description.trim(),
      targetGear: val.targetGear.trim(),
      sourceGear: val.sourceGear.trim(),
      genre: val.genre.trim(),
      pickupType: val.pickupType,
      tags: val.tags.trim()
    };
    if (val.videoUrl.trim()) {
      payload['videoUrl'] = val.videoUrl.trim();
    }

    this.saving.set(true);
    this.api.updateProduct(productId, payload).subscribe({
      next: updated => {
        this.saving.set(false);
        this.toast.show(`Anúncio "${updated.title}" atualizado!`, 'success');
        this.saved.emit(updated);
      },
      error: err => {
        this.saving.set(false);
        applyServerFieldErrors(this.form, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível salvar as alterações.'), 'error');
      }
    });
  }
}

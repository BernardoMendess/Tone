import { ChangeDetectionStrategy, Component, forwardRef, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  PixKeyKind,
  detectPixKeyKind,
  formatPixKeyDisplay,
  normalizePixKeyForApi
} from '../../core/utils/input-masks';

interface PixKindOption {
  kind: PixKeyKind;
  label: string;
  placeholder: string;
  inputMode: string;
  hint: string;
}

const PIX_OPTIONS: PixKindOption[] = [
  { kind: 'CPF', label: 'CPF', placeholder: '000.000.000-00', inputMode: 'numeric', hint: 'Apenas números — formatamos automaticamente para você.' },
  { kind: 'CNPJ', label: 'CNPJ', placeholder: '00.000.000/0000-00', inputMode: 'numeric', hint: 'Informe os 14 dígitos do CNPJ.' },
  { kind: 'PHONE', label: 'Celular', placeholder: '(11) 99999-9999', inputMode: 'tel', hint: 'Informe DDD + número (adicionamos +55 automaticamente).' },
  { kind: 'EMAIL', label: 'E-mail', placeholder: 'voce@exemplo.com', inputMode: 'email', hint: 'E-mail cadastrado como chave PIX no seu banco.' },
  { kind: 'EVP', label: 'Aleatória', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', inputMode: 'text', hint: 'Cole a chave aleatória (UUID) gerada pelo seu banco.' }
];

@Component({
  selector: 'app-pix-key-input',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PixKeyInputComponent),
      multi: true
    }
  ],
  template: `
    <div class="pix-input-wrap">
      <div class="kind-pills" role="radiogroup" aria-label="Tipo de chave PIX">
        @for (opt of options; track opt.kind) {
          <button
            type="button"
            class="kind-pill"
            [class.active]="kind() === opt.kind"
            [disabled]="disabled()"
            (click)="selectKind(opt.kind)"
          >
            {{ opt.label }}
          </button>
        }
      </div>

      <input
        [id]="inputId()"
        type="text"
        class="input"
        [class.mono]="kind() !== 'EMAIL'"
        [class.is-invalid]="invalid()"
        [attr.inputmode]="currentOption().inputMode"
        [placeholder]="currentOption().placeholder"
        [value]="displayValue()"
        [disabled]="disabled()"
        (input)="onRawInput($event)"
        (blur)="onBlur()"
      />
      <span class="field-hint">{{ currentOption().hint }}</span>
    </div>
  `,
  styles: [`
    .pix-input-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .kind-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .kind-pill {
      padding: 4px 10px;
      border-radius: 99px;
      border: 1px solid var(--border-strong);
      background: var(--bg-surface);
      color: var(--ink-secondary);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.14s ease;
      &:hover:not(:disabled) { border-color: var(--ink-muted); color: var(--ink); }
      &.active {
        background: var(--bg-dark);
        border-color: var(--bg-dark);
        color: #fff;
      }
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }
  `]
})
export class PixKeyInputComponent implements ControlValueAccessor {
  readonly inputId = input<string>('pix-key-field');
  readonly invalid = input<boolean>(false);

  readonly options = PIX_OPTIONS;
  readonly kind = signal<PixKeyKind>('CPF');
  readonly displayValue = signal<string>('');
  readonly disabled = signal<boolean>(false);

  private onChange: (val: string) => void = () => {};
  private onTouched: () => void = () => {};

  currentOption(): PixKindOption {
    return this.options.find(o => o.kind === this.kind()) ?? this.options[0];
  }

  writeValue(value: string | null): void {
    const str = value ?? '';
    if (str) {
      const detected = detectPixKeyKind(str);
      this.kind.set(detected);
      this.displayValue.set(formatPixKeyDisplay(str, detected));
    } else {
      this.displayValue.set('');
    }
  }

  registerOnChange(fn: (val: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  selectKind(nextKind: PixKeyKind): void {
    if (this.kind() === nextKind) return;
    this.kind.set(nextKind);
    this.displayValue.set('');
    this.onChange('');
    this.onTouched();
  }

  onRawInput(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const formatted = formatPixKeyDisplay(inputEl.value, this.kind());
    this.displayValue.set(formatted);
    if (inputEl.value !== formatted) {
      inputEl.value = formatted;
    }
    const normalized = normalizePixKeyForApi(formatted, this.kind());
    this.onChange(normalized);
  }

  onBlur(): void {
    this.onTouched();
  }
}

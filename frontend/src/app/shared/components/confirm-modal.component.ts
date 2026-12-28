import { ChangeDetectionStrategy, Component, HostListener, input, output, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-confirm-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="modal-backdrop" (click)="onCancel()" role="presentation">
        <div
          class="modal-card card"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="'modal-title'"
          (click)="$event.stopPropagation()"
        >
          <div class="modal-head">
            <h3 id="modal-title">{{ title() }}</h3>
            <button type="button" class="close-x" (click)="onCancel()" [disabled]="busy()" aria-label="Fechar janela">
              ✕
            </button>
          </div>

          @if (description()) {
            <p class="modal-desc">{{ description() }}</p>
          }

          @if (requireReason()) {
            <div class="field">
              <label for="modal-reason">{{ reasonLabel() }} *</label>
              <textarea
                id="modal-reason"
                class="textarea"
                [class.is-invalid]="reasonError()"
                [(ngModel)]="reasonValue"
                (ngModelChange)="reasonError.set(null)"
                [placeholder]="reasonPlaceholder()"
                rows="3"
              ></textarea>
              @if (reasonError(); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>
          }

          <div class="modal-actions">
            <button type="button" class="btn btn-outline" [disabled]="busy()" (click)="onCancel()">
              {{ cancelLabel() }}
            </button>
            <button
              type="button"
              class="btn"
              [class.btn-danger]="variant() === 'danger'"
              [class.btn-primary]="variant() === 'primary'"
              [class.btn-accent]="variant() === 'accent'"
              [disabled]="busy()"
              (click)="onConfirm()"
            >
              {{ busy() ? busyLabel() : confirmLabel() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 150;
      background: rgba(17, 18, 21, 0.52);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      animation: fadeIn 0.14s ease-out;
    }
    .modal-card {
      width: 100%;
      max-width: 460px;
      padding: 22px;
      box-shadow: 0 20px 50px rgba(17, 18, 21, 0.22);
    }
    .modal-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 10px;
      h3 {
        margin: 0;
        font-size: 17px;
        font-weight: 600;
        line-height: 1.3;
      }
    }
    .close-x {
      width: 32px;
      height: 32px;
      border: none;
      background: transparent;
      color: var(--ink-muted);
      border-radius: 6px;
      cursor: pointer;
      flex-shrink: 0;
      &:hover:not(:disabled) { background: var(--bg-subtle); color: var(--ink); }
    }
    .modal-desc {
      margin: 0 0 16px;
      font-size: 14px;
      color: var(--ink-secondary);
      line-height: 1.5;
    }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 18px;
    }
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
  `]
})
export class ConfirmModalComponent {
  readonly open = input<boolean>(false);
  readonly title = input<string>('Confirmar ação');
  readonly description = input<string>('');
  readonly confirmLabel = input<string>('Confirmar');
  readonly cancelLabel = input<string>('Cancelar');
  readonly busyLabel = input<string>('Processando...');
  readonly variant = input<'primary' | 'accent' | 'danger'>('primary');
  readonly busy = input<boolean>(false);
  readonly requireReason = input<boolean>(false);
  readonly reasonLabel = input<string>('Motivo');
  readonly reasonPlaceholder = input<string>('Descreva o motivo...');

  readonly confirmed = output<string>();
  readonly cancelled = output<void>();

  reasonValue = '';
  readonly reasonError = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.open()) {
        this.reasonValue = '';
        this.reasonError.set(null);
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open() && !this.busy()) {
      this.onCancel();
    }
  }

  onCancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }

  onConfirm(): void {
    if (this.busy()) return;
    if (this.requireReason()) {
      const trimmed = this.reasonValue.trim();
      if (trimmed.length < 5) {
        this.reasonError.set('Informe um motivo com pelo menos 5 caracteres.');
        return;
      }
      this.confirmed.emit(trimmed);
      return;
    }
    this.confirmed.emit('');
  }
}

import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { ProductCard } from '../../core/models';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';
import { formatFileSize, suggestNextVersions } from '../../core/utils/input-masks';

const ALLOWED_PATCH_EXTS = new Set(['hlx', 'qcc', 'kipr', 'syx', 'tsl', 'nam', 'txp', 'wav', 'zip']);
const MAX_PATCH_BYTES = 20 * 1024 * 1024;

@Component({
  selector: 'app-creator-version-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (product(); as p) {
      <div class="modal-backdrop" (click)="close()" role="presentation">
        <div class="modal-card card" role="dialog" aria-modal="true" aria-labelledby="ver-title" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h3 id="ver-title">Publicar atualização</h3>
              <span class="muted">{{ p.title }} · versão atual <strong class="mono">v{{ p.currentVersion }}</strong></span>
            </div>
            <button type="button" class="close-x" [disabled]="saving()" (click)="close()" aria-label="Fechar">✕</button>
          </div>

          <form [formGroup]="form" (ngSubmit)="submit(p.id)" novalidate>
            <div class="field">
              <div class="label-row">
                <label for="ver-num">Nova versão *</label>
                <div class="quick-vers">
                  <button type="button" class="ver-chip mono" (click)="pickVersion(suggestions().patch)">
                    v{{ suggestions().patch }} (ajuste)
                  </button>
                  <button type="button" class="ver-chip mono" (click)="pickVersion(suggestions().minor)">
                    v{{ suggestions().minor }} (melhoria)
                  </button>
                </div>
              </div>
              <input
                id="ver-num"
                class="input mono"
                [class.is-invalid]="!!errorFor('versionNumber')"
                formControlName="versionNumber"
                placeholder="Ex.: 1.3.0"
              />
              @if (errorFor('versionNumber'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="ver-log">O que mudou nesta versão?</label>
              <textarea
                id="ver-log"
                class="textarea"
                formControlName="changelog"
                rows="3"
                placeholder="Ex.: Compatibilidade com novo firmware, ajuste de EQ e novo snapshot Lead..."
              ></textarea>
              <span class="field-hint">Todos os compradores deste timbre serão notificados gratuitamente.</span>
            </div>

            <div class="field">
              <label>Novo arquivo do timbre *</label>
              <label class="dropzone" [class.has-file]="!!file()" [class.has-error]="!!fileError()">
                <input type="file" accept=".hlx,.qcc,.kipr,.syx,.tsl,.nam,.txp,.wav,.zip" (change)="onFile($event)"/>
                @if (file(); as f) {
                  <strong class="ok-file mono">✓ {{ f.name }}</strong>
                  <span class="muted">{{ formatSize(f.size) }} · Clique para trocar</span>
                } @else {
                  <strong>Clique para selecionar o novo arquivo</strong>
                  <span class="muted">.hlx, .qcc, .kipr, .syx, .tsl, .nam, .txp, .wav ou .zip (máx. 20 MB)</span>
                }
              </label>
              @if (fileError(); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="modal-actions">
              <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="close()">Cancelar</button>
              <button type="submit" class="btn btn-accent" [disabled]="saving()">
                {{ saving() ? 'Publicando...' : 'Publicar e notificar compradores' }}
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
      max-width: 500px;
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
    .quick-vers { display: flex; flex-wrap: wrap; gap: 6px; }
    .ver-chip {
      padding: 3px 8px;
      border-radius: 99px;
      border: 1px solid var(--border-strong);
      background: var(--bg-subtle);
      font-size: 11px;
      color: var(--ink-secondary);
      cursor: pointer;
      &:hover { border-color: var(--ink); color: var(--ink); }
    }
    .dropzone {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 4px;
      padding: 18px 14px;
      border: 1.5px dashed var(--border-strong);
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
      cursor: pointer;
      input[type='file'] { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
      &.has-file { border-style: solid; border-color: #86efac; background: var(--success-soft); }
      &.has-error { border-style: solid; border-color: var(--danger); background: var(--danger-soft); }
    }
    .ok-file { color: var(--success); word-break: break-all; }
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
export class CreatorVersionModalComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly product = input<ProductCard | null>(null);
  readonly published = output<void>();
  readonly closed = output<void>();

  readonly saving = signal(false);
  readonly file = signal<File | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly formatSize = formatFileSize;

  readonly suggestions = computed(() =>
    suggestNextVersions(this.product()?.currentVersion || '1.0.0')
  );

  readonly form = this.fb.nonNullable.group({
    versionNumber: ['', [Validators.required, Validators.pattern(/^\d+\.\d+\.\d+$/)]],
    changelog: ['']
  });

  constructor() {
    effect(() => {
      const p = this.product();
      if (p) {
        const next = suggestNextVersions(p.currentVersion);
        this.form.reset({ versionNumber: next.patch, changelog: '' });
        this.file.set(null);
        this.fileError.set(null);
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.product() && !this.saving()) this.close();
  }

  pickVersion(v: string): void {
    this.form.controls.versionNumber.setValue(v);
  }

  errorFor(field: 'versionNumber' | 'changelog'): string | null {
    return getControlErrorMessage(this.form.controls[field], {
      pattern: 'Use o formato numérico X.Y.Z (ex.: 1.2.1).'
    });
  }

  onFile(event: Event): void {
    const f = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.fileError.set(null);
    if (!f) {
      this.file.set(null);
      return;
    }
    const ext = f.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_PATCH_EXTS.has(ext)) {
      this.file.set(null);
      this.fileError.set(`Formato .${ext || '?'} não permitido.`);
      return;
    }
    if (f.size > MAX_PATCH_BYTES) {
      this.file.set(null);
      this.fileError.set('Arquivo excede o limite de 20 MB.');
      return;
    }
    this.file.set(f);
  }

  close(): void {
    if (this.saving()) return;
    this.closed.emit();
  }

  submit(productId: string): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (!this.file()) {
      this.fileError.set('Selecione o novo arquivo antes de publicar.');
      return;
    }
    const { versionNumber, changelog } = this.form.getRawValue();
    const fd = new FormData();
    fd.append('versionNumber', versionNumber.trim());
    fd.append('changelog', changelog.trim());
    fd.append('patchFile', this.file()!);

    this.saving.set(true);
    this.api.publishNewVersion(productId, fd).subscribe({
      next: v => {
        this.saving.set(false);
        this.toast.show(`Versão v${v.versionNumber} liberada aos compradores!`, 'success');
        this.published.emit();
      },
      error: err => {
        this.saving.set(false);
        applyServerFieldErrors(this.form, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível publicar a nova versão.'), 'error');
      }
    });
  }
}

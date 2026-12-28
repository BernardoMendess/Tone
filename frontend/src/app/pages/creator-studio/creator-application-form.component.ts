import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { CreatorProfileDto } from '../../core/models';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';
import { httpsUrlValidator, pixKeyValidator } from '../../core/utils/input-masks';
import { PixKeyInputComponent } from '../../shared/components/pix-key-input.component';

@Component({
  selector: 'app-creator-application-form',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, PixKeyInputComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card pad narrow">
      @if (rejectedReason()) {
        <div class="reject-alert" role="alert">
          <strong>Solicitação anterior não aprovada:</strong> {{ rejectedReason() }}
          <div class="reject-sub">Ajuste os pontos indicados abaixo e envie novamente quando estiver pronto.</div>
        </div>
      }

      <h2>Venda seus timbres no Tone</h2>
      <p class="muted-p">
        Nosso time analisa cada novo criador para manter a qualidade sonora do catálogo. Preencha seu perfil abaixo — a análise costuma ser rápida.
      </p>

      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="app-name">Nome do Estúdio ou Marca *</label>
          <input
            id="app-name"
            class="input"
            [class.is-invalid]="!!errorFor('displayName')"
            formControlName="displayName"
            placeholder="Ex.: Studio Valve Tones"
          />
          @if (errorFor('displayName'); as err) { <span class="field-error">{{ err }}</span> }
        </div>

        <div class="field">
          <div class="label-row">
            <label for="app-bio">Sobre seu trabalho e equipamentos *</label>
            <span class="mono muted">{{ (form.controls.bio.value || '').length }} / 2000</span>
          </div>
          <textarea
            id="app-bio"
            class="textarea"
            [class.is-invalid]="!!errorFor('bio')"
            formControlName="bio"
            rows="4"
            placeholder="Conte sua experiência como guitarrista/produtor, amplificadores que utiliza e estilos em que é especialista..."
          ></textarea>
          @if (errorFor('bio'); as err) {
            <span class="field-error">{{ err }}</span>
          } @else {
            <span class="field-hint">Mínimo de 10 caracteres. Este texto aparecerá na sua página pública de criador.</span>
          }
        </div>

        <div class="field">
          <label for="app-gear">Equipamento Principal *</label>
          <input
            id="app-gear"
            class="input"
            [class.is-invalid]="!!errorFor('mainGear')"
            formControlName="mainGear"
            placeholder="Ex.: Line 6 Helix, Neural DSP Quad Cortex, Kemper, Vox AC30"
          />
          @if (errorFor('mainGear'); as err) { <span class="field-error">{{ err }}</span> }
        </div>

        <div class="field">
          <label for="app-pix">Chave PIX para receber suas vendas *</label>
          <app-pix-key-input
            inputId="app-pix"
            formControlName="pixKey"
            [invalid]="!!errorFor('pixKey')"
          ></app-pix-key-input>
          @if (errorFor('pixKey'); as err) { <span class="field-error">{{ err }}</span> }
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="app-demo">Link de portfólio / demonstração (opcional)</label>
            <input
              id="app-demo"
              class="input"
              [class.is-invalid]="!!errorFor('portfolioDemoUrl')"
              formControlName="portfolioDemoUrl"
              placeholder="https://youtube.com/..."
            />
            @if (errorFor('portfolioDemoUrl'); as err) { <span class="field-error">{{ err }}</span> }
          </div>

          <div class="field">
            <label for="app-ig">Instagram (opcional)</label>
            <input
              id="app-ig"
              class="input"
              [class.is-invalid]="!!errorFor('instagramUrl')"
              formControlName="instagramUrl"
              placeholder="https://instagram.com/seuperfil"
            />
            @if (errorFor('instagramUrl'); as err) { <span class="field-error">{{ err }}</span> }
          </div>
        </div>

        <div class="submit-row">
          <button type="submit" class="btn btn-accent btn-lg" [disabled]="saving()">
            {{ saving() ? 'Enviando solicitação...' : 'Enviar cadastro de criador' }}
          </button>
        </div>
      </form>
    </section>
  `,
  styles: [`
    .narrow { max-width: 720px; }
    h2 { margin: 0 0 6px; font-size: 20px; }
    .muted-p { color: var(--ink-muted); font-size: 14px; margin: 0 0 20px; line-height: 1.5; }
    .reject-alert {
      padding: 12px 14px;
      background: var(--danger-soft);
      border: 1px solid #fecaca;
      color: var(--danger);
      border-radius: var(--radius-sm);
      margin-bottom: 18px;
      font-size: 13.5px;
    }
    .reject-sub { margin-top: 4px; font-size: 12.5px; opacity: 0.9; }
    .submit-row { margin-top: 8px; }
  `]
})
export class CreatorApplicationFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly rejectedReason = input<string | null>(null);
  readonly applied = output<CreatorProfileDto>();

  readonly saving = signal(false);

  readonly form = this.fb.nonNullable.group({
    displayName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    bio: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(2000)]],
    mainGear: ['', [Validators.required, Validators.maxLength(255)]],
    pixKey: ['', [Validators.required, pixKeyValidator()]],
    portfolioDemoUrl: ['', [Validators.maxLength(500), httpsUrlValidator()]],
    instagramUrl: ['', [Validators.maxLength(500), httpsUrlValidator(['instagram.com', 'www.instagram.com'])]]
  });

  errorFor(field: keyof typeof this.form.controls): string | null {
    return getControlErrorMessage(this.form.controls[field]);
  }

  submit(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.show('Revise os campos destacados antes de enviar.', 'error');
      return;
    }

    const v = this.form.getRawValue();
    const payload: Record<string, string | null> = {
      displayName: v.displayName.trim(),
      bio: v.bio.trim(),
      mainGear: v.mainGear.trim(),
      pixKey: v.pixKey.trim(),
      portfolioDemoUrl: v.portfolioDemoUrl.trim() || null,
      instagramUrl: v.instagramUrl.trim() || null
    };

    this.saving.set(true);
    this.api.applyCreator(payload).subscribe({
      next: prof => {
        this.saving.set(false);
        this.auth.refreshMe().subscribe({ error: () => {} });
        this.toast.show('Solicitação enviada! Avisaremos assim que a análise for concluída.', 'success');
        this.applied.emit(prof);
      },
      error: err => {
        this.saving.set(false);
        applyServerFieldErrors(this.form, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível enviar sua solicitação.'), 'error');
      }
    });
  }
}

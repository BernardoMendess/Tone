import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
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
  selector: 'app-creator-profile-tab',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, PixKeyInputComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (profile(); as prof) {
      <section class="card pad narrow">
        <div class="prof-head">
          <div>
            <h2>Perfil público e dados de recebimento</h2>
            <p class="muted">Essas informações aparecem na sua vitrine de criador.</p>
          </div>
          <a [routerLink]="['/creators', prof.slug]" class="btn btn-outline btn-sm">Ver minha página ↗</a>
        </div>

        <form [formGroup]="form" (ngSubmit)="saveProfile()" novalidate>
          <div class="grid-2">
            <div class="field">
              <label for="prof-name">Nome de exibição / Estúdio *</label>
              <input id="prof-name" class="input" [class.is-invalid]="!!errorFor('displayName')" formControlName="displayName"/>
              @if (errorFor('displayName'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="prof-slug">Endereço da sua página *</label>
              <div class="slug-wrap">
                <span class="slug-prefix mono">/creators/</span>
                <input id="prof-slug" class="input mono slug-input" [class.is-invalid]="!!errorFor('slug')" formControlName="slug"/>
              </div>
              @if (errorFor('slug'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>

          <div class="field">
            <div class="label-row">
              <label for="prof-bio">Biografia</label>
              <span class="mono muted">{{ (form.controls.bio.value || '').length }} / 2000</span>
            </div>
            <textarea id="prof-bio" class="textarea" [class.is-invalid]="!!errorFor('bio')" formControlName="bio" rows="3"></textarea>
            @if (errorFor('bio'); as err) { <span class="field-error">{{ err }}</span> }
          </div>

          <div class="field">
            <label for="prof-gear">Equipamento principal</label>
            <input id="prof-gear" class="input" formControlName="mainGear" placeholder="Helix, Quad Cortex, Kemper..."/>
          </div>

          <div class="field">
            <label for="prof-pix">Chave PIX para repasses *</label>
            <app-pix-key-input
              inputId="prof-pix"
              formControlName="pixKey"
              [invalid]="!!errorFor('pixKey')"
            ></app-pix-key-input>
            @if (errorFor('pixKey'); as err) { <span class="field-error">{{ err }}</span> }
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="prof-yt">YouTube (opcional)</label>
              <input id="prof-yt" class="input" [class.is-invalid]="!!errorFor('youtubeUrl')" formControlName="youtubeUrl" placeholder="https://youtube.com/@seucanal"/>
              @if (errorFor('youtubeUrl'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="prof-ig">Instagram (opcional)</label>
              <input id="prof-ig" class="input" [class.is-invalid]="!!errorFor('instagramUrl')" formControlName="instagramUrl" placeholder="https://instagram.com/seuperfil"/>
              @if (errorFor('instagramUrl'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>

          <div class="field">
            <label for="prof-web">Website (opcional)</label>
            <input id="prof-web" class="input" [class.is-invalid]="!!errorFor('websiteUrl')" formControlName="websiteUrl" placeholder="https://seusite.com.br"/>
            @if (errorFor('websiteUrl'); as err) { <span class="field-error">{{ err }}</span> }
          </div>

          <button type="submit" class="btn btn-primary" [disabled]="saving()">
            {{ saving() ? 'Salvando...' : 'Salvar alterações' }}
          </button>
        </form>
      </section>
    }
  `,
  styles: [`
    .narrow { max-width: 720px; }
    .prof-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 18px;
      h2 { margin: 0 0 3px; font-size: 18px; }
      p { margin: 0; }
    }
    .slug-wrap {
      display: flex;
      align-items: center;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      overflow: hidden;
      &:focus-within { border-color: var(--bg-dark); box-shadow: 0 0 0 3px rgba(17, 18, 21, 0.08); }
    }
    .slug-prefix {
      padding: 0 8px 0 10px;
      font-size: 12px;
      color: var(--ink-muted);
      white-space: nowrap;
    }
    .slug-input {
      border: none;
      border-radius: 0;
      box-shadow: none !important;
      padding-left: 4px;
    }
  `]
})
export class CreatorProfileTabComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly profile = input<CreatorProfileDto | null>(null);
  readonly profileUpdated = output<CreatorProfileDto>();

  readonly saving = signal(false);

  readonly form = this.fb.nonNullable.group({
    displayName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    slug: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120), Validators.pattern(/^[a-z0-9-]+$/)]],
    bio: ['', [Validators.maxLength(2000)]],
    mainGear: ['', [Validators.maxLength(255)]],
    pixKey: ['', [Validators.required, pixKeyValidator()]],
    youtubeUrl: ['', [Validators.maxLength(500), httpsUrlValidator(['youtube.com', 'www.youtube.com', 'youtu.be'])]],
    instagramUrl: ['', [Validators.maxLength(500), httpsUrlValidator(['instagram.com', 'www.instagram.com'])]],
    websiteUrl: ['', [Validators.maxLength(500), httpsUrlValidator()]]
  });

  constructor() {
    effect(() => {
      const prof = this.profile();
      if (prof) {
        this.form.reset({
          displayName: prof.displayName,
          slug: prof.slug,
          bio: prof.bio || '',
          mainGear: prof.mainGear || '',
          pixKey: prof.pixKey || '',
          youtubeUrl: prof.youtubeUrl || '',
          instagramUrl: prof.instagramUrl || '',
          websiteUrl: prof.websiteUrl || ''
        });
      }
    });
  }

  errorFor(field: keyof typeof this.form.controls): string | null {
    return getControlErrorMessage(this.form.controls[field], {
      pattern: 'Use apenas letras minúsculas, números e hífens (sem espaços).'
    });
  }

  saveProfile(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.show('Revise os campos destacados antes de salvar.', 'error');
      return;
    }
    const v = this.form.getRawValue();
    const payload: Record<string, string | null> = {
      displayName: v.displayName.trim(),
      slug: v.slug.trim().toLowerCase(),
      bio: v.bio.trim() || null,
      mainGear: v.mainGear.trim() || null,
      pixKey: v.pixKey.trim(),
      youtubeUrl: v.youtubeUrl.trim() || null,
      instagramUrl: v.instagramUrl.trim() || null,
      websiteUrl: v.websiteUrl.trim() || null
    };

    this.saving.set(true);
    this.api.updateMyCreatorProfile(payload).subscribe({
      next: updated => {
        this.saving.set(false);
        this.toast.show('Perfil público atualizado!', 'success');
        this.profileUpdated.emit(updated);
      },
      error: err => {
        this.saving.set(false);
        applyServerFieldErrors(this.form, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível salvar seu perfil.'), 'error');
      }
    });
  }
}

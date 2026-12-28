import { ChangeDetectionStrategy, Component, OnDestroy, inject, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { PICKUP_LABELS, PickupType, ProductCard, ProductType, formatBRL } from '../../core/models';
import { PRODUCT_TYPE_SHORT_LABELS } from '../../core/utils/domain-labels';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';
import {
  formatCurrencyInput,
  formatFileSize,
  httpsUrlValidator,
  parseCurrencyInput
} from '../../core/utils/input-masks';

const ALLOWED_PATCH_EXTS = new Set(['hlx', 'qcc', 'kipr', 'syx', 'tsl', 'nam', 'txp', 'wav', 'zip']);
const ALLOWED_AUDIO_EXTS = new Set(['wav', 'mp3', 'flac', 'ogg']);
const MAX_PATCH_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

@Component({
  selector: 'app-creator-product-wizard',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card wizard-shell">
      <div class="wizard-head">
        <div>
          <h2>Publicar novo timbre</h2>
          <p class="muted">Preencha em 3 etapas rápidas e confira como seu anúncio aparecerá no catálogo.</p>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" [disabled]="saving()" (click)="cancelled.emit()">
          ✕ Cancelar
        </button>
      </div>

      <ol class="wizard-steps" aria-label="Progresso da publicação">
        <li>
          <button type="button" class="step-pill" [class.active]="step() === 1" [class.done]="step() > 1" (click)="tryJump(1)">
            <span>{{ step() > 1 ? '✓' : '1' }}</span> Básico & Preço
          </button>
        </li>
        <li>
          <button type="button" class="step-pill" [class.active]="step() === 2" [class.done]="step() > 2" (click)="tryJump(2)">
            <span>{{ step() > 2 ? '✓' : '2' }}</span> Rig & Compatibilidade
          </button>
        </li>
        <li>
          <button type="button" class="step-pill" [class.active]="step() === 3" (click)="tryJump(3)">
            <span>3</span> Arquivos & Prévia
          </button>
        </li>
      </ol>

      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <!-- STEP 1 -->
        @if (step() === 1) {
          <div class="field">
            <label>Formato do timbre *</label>
            <div class="type-grid" role="radiogroup" aria-label="Formato do timbre">
              @for (opt of typeOptions; track opt.value) {
                <button
                  type="button"
                  class="type-tile"
                  [class.selected]="form.controls.productType.value === opt.value"
                  (click)="form.controls.productType.setValue(opt.value)"
                >
                  <strong>{{ opt.label }}</strong>
                  <span>{{ opt.desc }}</span>
                </button>
              }
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="wiz-title">Nome do timbre *</label>
              <input
                id="wiz-title"
                class="input"
                [class.is-invalid]="!!errorFor('title')"
                formControlName="title"
                placeholder="Ex.: AC30 Worship Shimmer Pack"
              />
              @if (errorFor('title'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="wiz-price">Preço de venda (R$) *</label>
              <div class="money-wrap">
                <span class="money-prefix mono">R$</span>
                <input
                  id="wiz-price"
                  type="text"
                  inputmode="numeric"
                  class="input mono money-input"
                  [class.is-invalid]="!!errorFor('price')"
                  [value]="priceDisplay()"
                  (input)="onPriceInput($event)"
                  (blur)="form.controls.price.markAsTouched()"
                  placeholder="49,90"
                />
              </div>
              @if (errorFor('price'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>

          <div class="field">
            <div class="label-row">
              <label for="wiz-desc">Descrição técnica *</label>
              <span class="mono muted">{{ (form.controls.description.value || '').length }} / 4000</span>
            </div>
            <textarea
              id="wiz-desc"
              class="textarea"
              [class.is-invalid]="!!errorFor('description')"
              formControlName="description"
              rows="4"
              placeholder="Conte quantos snapshots/cenas estão incluídos, cadeia de efeitos e dicas de uso em linha (FOH/FRFR)..."
            ></textarea>
            @if (errorFor('description'); as err) {
              <span class="field-error">{{ err }}</span>
            } @else {
              <span class="field-hint">Mínimo de 10 caracteres. Descrições detalhadas aumentam a confiança do comprador.</span>
            }
          </div>
        }

        <!-- STEP 2 -->
        @if (step() === 2) {
          <div class="grid-2">
            <div class="field">
              <label for="wiz-target">Equipamento de destino (Pedaleira/Plugin) *</label>
              <input
                id="wiz-target"
                class="input"
                [class.is-invalid]="!!errorFor('targetGear')"
                formControlName="targetGear"
                list="wiz-target-list"
                placeholder="Ex.: Line 6 Helix, Quad Cortex..."
              />
              <datalist id="wiz-target-list">
                <option value="Line 6 Helix"></option>
                <option value="Neural DSP Quad Cortex"></option>
                <option value="Kemper Profiler"></option>
                <option value="Fractal Axe-FX III"></option>
                <option value="IK Multimedia TONEX"></option>
                <option value="Boss GT-1000"></option>
                <option value="Headrush Prime"></option>
              </datalist>
              @if (errorFor('targetGear'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="wiz-source">Amplificador / Gabinete de origem *</label>
              <input
                id="wiz-source"
                class="input"
                [class.is-invalid]="!!errorFor('sourceGear')"
                formControlName="sourceGear"
                placeholder="Ex.: Vox AC30, Marshall JCM800, Mesa Dual Rectifier"
              />
              @if (errorFor('sourceGear'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="wiz-genre">Gênero musical *</label>
              <input
                id="wiz-genre"
                class="input"
                [class.is-invalid]="!!errorFor('genre')"
                formControlName="genre"
                list="wiz-genre-list"
                placeholder="Ex.: Worship, Rock, Metal, Blues..."
              />
              <datalist id="wiz-genre-list">
                <option value="Worship"></option>
                <option value="Rock"></option>
                <option value="Metal"></option>
                <option value="Blues"></option>
                <option value="Fusion"></option>
                <option value="Pop"></option>
                <option value="Jazz"></option>
              </datalist>
              @if (errorFor('genre'); as err) { <span class="field-error">{{ err }}</span> }
            </div>

            <div class="field">
              <label for="wiz-pickup">Captação recomendada *</label>
              <select id="wiz-pickup" class="select" formControlName="pickupType">
                @for (p of pickupTypes; track p) {
                  <option [value]="p">{{ pickupLabels[p] }}</option>
                }
              </select>
            </div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label for="wiz-tags">Tags (opcional, separadas por vírgula)</label>
              <input id="wiz-tags" class="input" formControlName="tags" placeholder="worship, clean, snapshots, foh"/>
            </div>

            <div class="field">
              <label for="wiz-video">Vídeo no YouTube (opcional)</label>
              <input
                id="wiz-video"
                class="input"
                [class.is-invalid]="!!errorFor('videoUrl')"
                formControlName="videoUrl"
                placeholder="https://youtube.com/watch?v=..."
              />
              @if (errorFor('videoUrl'); as err) { <span class="field-error">{{ err }}</span> }
            </div>
          </div>
        }

        <!-- STEP 3 -->
        @if (step() === 3) {
          <div class="upload-preview-grid">
            <div class="upload-col">
              <div class="field">
                <label>Arquivo do Patch / Captura / IR *</label>
                <label class="dropzone" [class.has-file]="!!patchFile()" [class.has-error]="!!patchError()">
                  <input
                    type="file"
                    accept=".hlx,.qcc,.kipr,.syx,.tsl,.nam,.txp,.wav,.zip"
                    (change)="onPatchFile($event)"
                  />
                  @if (patchFile(); as f) {
                    <strong class="ok-file mono">✓ {{ f.name }}</strong>
                    <span class="muted">{{ formatSize(f.size) }} · Clique para trocar</span>
                  } @else {
                    <strong>Clique para selecionar o arquivo do timbre</strong>
                    <span class="muted">Aceito: .hlx, .qcc, .kipr, .syx, .tsl, .nam, .txp, .wav ou .zip (máx. 20 MB)</span>
                  }
                </label>
                @if (patchError(); as err) { <span class="field-error">{{ err }}</span> }
              </div>

              <div class="field">
                <label>Áudio de demonstração *</label>
                <label class="dropzone" [class.has-file]="!!demoFile()" [class.has-error]="!!demoError()">
                  <input
                    type="file"
                    accept=".wav,.mp3,.flac,.ogg,audio/*"
                    (change)="onDemoFile($event)"
                  />
                  @if (demoFile(); as f) {
                    <strong class="ok-file mono">✓ {{ f.name }}</strong>
                    <span class="muted">{{ formatSize(f.size) }} · Volume será nivelado automaticamente</span>
                  } @else {
                    <strong>Clique para selecionar o áudio de demonstração</strong>
                    <span class="muted">WAV, MP3, FLAC ou OGG (máx. 30 MB)</span>
                  }
                </label>
                @if (demoError(); as err) { <span class="field-error">{{ err }}</span> }
              </div>

              @if (demoPreviewUrl(); as url) {
                <div class="audio-preview">
                  <div class="muted">Ouça sua demonstração antes de publicar:</div>
                  <audio controls [src]="url" class="full"></audio>
                </div>
              }
            </div>

            <!-- Live Catalog Preview -->
            <div class="preview-col">
              <div class="preview-caption mono">PRÉVIA NO CATÁLOGO</div>
              <article class="preview-card card">
                <div class="prev-audio-strip">
                  <span class="prev-play">▶</span>
                  <span class="muted">{{ demoFile() ? 'Demonstração pronta' : 'Adicione um áudio demo' }}</span>
                </div>
                <div class="prev-body">
                  <div class="prev-meta">
                    <span class="badge">{{ shortTypeLabel(form.controls.productType.value) }}</span>
                    <span class="muted">{{ form.controls.genre.value || 'Gênero' }}</span>
                  </div>
                  <h3>{{ form.controls.title.value || 'Nome do seu timbre' }}</h3>
                  <div class="prev-compat">
                    <strong class="mono">{{ form.controls.targetGear.value || 'Pedaleira de destino' }}</strong>
                    <span class="muted">
                      {{ form.controls.sourceGear.value || 'Amp de origem' }} · {{ pickupLabels[form.controls.pickupType.value] }}
                    </span>
                  </div>
                </div>
                <div class="prev-foot">
                  <strong class="mono prev-price">{{ fmtPrice(form.controls.price.value) }}</strong>
                  <span class="btn btn-primary btn-sm">+ Carrinho</span>
                </div>
              </article>
            </div>
          </div>
        }

        <div class="wizard-footer">
          @if (step() > 1) {
            <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="prevStep()">
              ← Etapa anterior
            </button>
          } @else {
            <span></span>
          }

          @if (step() < 3) {
            <button type="button" class="btn btn-primary" (click)="nextStep()">
              Próxima etapa →
            </button>
          } @else {
            <button type="submit" class="btn btn-accent btn-lg" [disabled]="saving()">
              {{ saving() ? 'Enviando e processando áudio...' : 'Publicar timbre agora' }}
            </button>
          }
        </div>
      </form>
    </section>
  `,
  styles: [`
    .wizard-shell { padding: 22px; }
    .wizard-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
      h2 { margin: 0 0 4px; font-size: 18px; }
      p { margin: 0; }
    }
    .wizard-steps {
      list-style: none;
      margin: 0 0 22px;
      padding: 0 0 16px;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .step-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 12px;
      border-radius: 99px;
      border: 1px solid var(--border);
      background: var(--bg-subtle);
      color: var(--ink-muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      span {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--bg-surface);
        border: 1px solid var(--border-strong);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-family: var(--font-mono);
      }
      &.active {
        background: var(--accent-soft);
        border-color: var(--accent-border);
        color: var(--accent-hover);
        font-weight: 600;
        span { background: var(--accent); border-color: var(--accent); color: #fff; }
      }
      &.done {
        color: var(--success);
        border-color: #bbf7d0;
        background: var(--success-soft);
        span { background: var(--success); border-color: var(--success); color: #fff; }
      }
    }

    .type-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      @media (min-width: 640px) { grid-template-columns: repeat(3, 1fr); }
    }
    .type-tile {
      text-align: left;
      padding: 12px 14px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
      transition: all 0.14s;
      strong { font-size: 13.5px; color: var(--ink); }
      span { font-size: 12px; color: var(--ink-muted); }
      &:hover { border-color: var(--ink-muted); }
      &.selected {
        border-color: var(--accent);
        background: var(--accent-soft);
        box-shadow: inset 0 0 0 1px var(--accent);
      }
    }

    .money-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .money-prefix {
      position: absolute;
      left: 12px;
      font-size: 13px;
      color: var(--ink-muted);
      pointer-events: none;
    }
    .money-input { padding-left: 38px; }

    .upload-preview-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 20px;
      @media (min-width: 860px) { grid-template-columns: 1.25fr 0.75fr; }
    }
    .dropzone {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 5px;
      padding: 20px 14px;
      border: 1.5px dashed var(--border-strong);
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
      cursor: pointer;
      transition: all 0.14s;
      input[type='file'] {
        position: absolute;
        inset: 0;
        opacity: 0;
        cursor: pointer;
      }
      strong { font-size: 13.5px; color: var(--ink); }
      &:hover { border-color: var(--ink); background: var(--bg-surface); }
      &.has-file { border-style: solid; border-color: #86efac; background: var(--success-soft); }
      &.has-error { border-style: solid; border-color: var(--danger); background: var(--danger-soft); }
    }
    .ok-file { color: var(--success); word-break: break-all; }
    .audio-preview {
      padding: 12px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .preview-caption {
      font-size: 11px;
      letter-spacing: 0.05em;
      color: var(--ink-muted);
      margin-bottom: 8px;
    }
    .preview-card { overflow: hidden; }
    .prev-audio-strip {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px;
      background: var(--bg-subtle);
      border-bottom: 1px solid var(--border);
    }
    .prev-play {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: var(--bg-dark);
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
    }
    .prev-body {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      h3 { margin: 0; font-size: 15.5px; }
    }
    .prev-meta { display: flex; align-items: center; gap: 8px; }
    .prev-compat {
      padding: 9px 10px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      display: flex;
      flex-direction: column;
      gap: 3px;
      strong { font-size: 12.5px; }
    }
    .prev-foot {
      padding: 12px 14px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .prev-price { font-size: 17px; }

    .wizard-footer {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
  `]
})
export class CreatorProductWizardComponent implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly published = output<ProductCard>();
  readonly cancelled = output<void>();

  readonly step = signal<1 | 2 | 3>(1);
  readonly saving = signal(false);
  readonly priceDisplay = signal('49,90');
  readonly patchFile = signal<File | null>(null);
  readonly demoFile = signal<File | null>(null);
  readonly patchError = signal<string | null>(null);
  readonly demoError = signal<string | null>(null);
  readonly demoPreviewUrl = signal<string | null>(null);

  readonly pickupLabels = PICKUP_LABELS;
  readonly pickupTypes: PickupType[] = ['SINGLE_COIL', 'HUMBUCKER', 'P90', 'ACTIVE', 'PIEZO', 'ANY'];
  readonly fmtPrice = formatBRL;
  readonly formatSize = formatFileSize;

  readonly typeOptions: { value: ProductType; label: string; desc: string }[] = [
    { value: 'PATCH', label: 'Preset / Patch', desc: 'Cadeia completa para pedaleira' },
    { value: 'CAPTURE', label: 'Captura Neural', desc: 'Profile de amp/pedal (QC, Kemper, TONEX)' },
    { value: 'IR', label: 'Impulse Response (IR)', desc: 'Resposta de gabinete microfonado' }
  ];

  readonly form = this.fb.nonNullable.group({
    productType: ['PATCH' as ProductType, [Validators.required]],
    title: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(180)]],
    price: [49.9, [Validators.required, Validators.min(1)]],
    description: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(4000)]],
    targetGear: ['', [Validators.required, Validators.maxLength(120)]],
    sourceGear: ['', [Validators.required, Validators.maxLength(120)]],
    genre: ['', [Validators.required, Validators.maxLength(80)]],
    pickupType: ['HUMBUCKER' as PickupType, [Validators.required]],
    tags: ['', [Validators.maxLength(500)]],
    videoUrl: ['', [Validators.maxLength(500), httpsUrlValidator(['youtube.com', 'www.youtube.com', 'youtu.be'])]]
  });

  ngOnDestroy(): void {
    const url = this.demoPreviewUrl();
    if (url) URL.revokeObjectURL(url);
  }

  shortTypeLabel(t: ProductType): string {
    return PRODUCT_TYPE_SHORT_LABELS[t] ?? t;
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

  onPatchFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.patchError.set(null);
    if (!file) {
      this.patchFile.set(null);
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_PATCH_EXTS.has(ext)) {
      this.patchFile.set(null);
      this.patchError.set(`Formato .${ext || '?'} não suportado. Use .hlx, .qcc, .kipr, .syx, .tsl, .nam, .txp, .wav ou .zip.`);
      return;
    }
    if (file.size > MAX_PATCH_BYTES) {
      this.patchFile.set(null);
      this.patchError.set('O arquivo do patch excede o limite de 20 MB.');
      return;
    }
    this.patchFile.set(file);
  }

  onDemoFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.demoError.set(null);
    const prevUrl = this.demoPreviewUrl();
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      this.demoPreviewUrl.set(null);
    }
    if (!file) {
      this.demoFile.set(null);
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_AUDIO_EXTS.has(ext)) {
      this.demoFile.set(null);
      this.demoError.set('Formato de áudio inválido. Envie WAV, MP3, FLAC ou OGG.');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      this.demoFile.set(null);
      this.demoError.set('O áudio de demonstração excede o limite de 30 MB.');
      return;
    }
    this.demoFile.set(file);
    this.demoPreviewUrl.set(URL.createObjectURL(file));
  }

  tryJump(target: 1 | 2 | 3): void {
    if (target < this.step()) {
      this.step.set(target);
      return;
    }
    if (target === 2 && this.validateStep(1)) this.step.set(2);
    if (target === 3 && this.validateStep(1) && this.validateStep(2)) this.step.set(3);
  }

  nextStep(): void {
    const cur = this.step();
    if (!this.validateStep(cur)) return;
    if (cur === 1) this.step.set(2);
    else if (cur === 2) this.step.set(3);
  }

  prevStep(): void {
    const cur = this.step();
    if (cur === 3) this.step.set(2);
    else if (cur === 2) this.step.set(1);
  }

  submit(): void {
    if (this.saving()) return;
    if (!this.validateStep(1)) { this.step.set(1); return; }
    if (!this.validateStep(2)) { this.step.set(2); return; }

    let filesOk = true;
    if (!this.patchFile()) {
      this.patchError.set('Selecione o arquivo do timbre para continuar.');
      filesOk = false;
    }
    if (!this.demoFile()) {
      this.demoError.set('Selecione o áudio de demonstração para continuar.');
      filesOk = false;
    }
    if (!filesOk) return;

    const val = this.form.getRawValue();
    const fd = new FormData();
    fd.append('title', val.title.trim());
    fd.append('description', val.description.trim());
    fd.append('price', val.price.toFixed(2));
    fd.append('productType', val.productType);
    fd.append('genre', val.genre.trim());
    fd.append('targetGear', val.targetGear.trim());
    fd.append('sourceGear', val.sourceGear.trim());
    fd.append('pickupType', val.pickupType);
    fd.append('tags', val.tags.trim());
    if (val.videoUrl.trim()) fd.append('videoUrl', val.videoUrl.trim());
    fd.append('patchFile', this.patchFile()!);
    fd.append('demoAudioFile', this.demoFile()!);

    this.saving.set(true);
    this.api.createProduct(fd).subscribe({
      next: created => {
        this.saving.set(false);
        this.toast.show(`Timbre "${created.title}" publicado no catálogo!`, 'success');
        this.published.emit(created);
      },
      error: err => {
        this.saving.set(false);
        const fieldErrors = applyServerFieldErrors(this.form, err);
        const errKeys = Object.keys(fieldErrors);
        if (errKeys.some(k => ['title', 'price', 'description', 'productType'].includes(k))) {
          this.step.set(1);
        } else if (errKeys.some(k => ['targetGear', 'sourceGear', 'genre', 'pickupType', 'tags', 'videoUrl'].includes(k))) {
          this.step.set(2);
        }
        this.toast.show(humanizeHttpError(err, 'Não foi possível publicar o timbre.'), 'error');
      }
    });
  }

  private validateStep(s: 1 | 2 | 3): boolean {
    const fieldsByStep: Record<1 | 2 | 3, (keyof typeof this.form.controls)[]> = {
      1: ['productType', 'title', 'price', 'description'],
      2: ['targetGear', 'sourceGear', 'genre', 'pickupType', 'tags', 'videoUrl'],
      3: []
    };
    const fields = fieldsByStep[s];
    let ok = true;
    for (const f of fields) {
      const ctrl = this.form.controls[f];
      ctrl.markAsTouched();
      if (ctrl.invalid) ok = false;
    }
    return ok;
  }
}

import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ReviewItem } from '../../core/models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-product-reviews-section',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card pad">
      <h2>Avaliações de compradores ({{ reviews().length }})</h2>

      @if (canReview()) {
        <form class="review-form" (ngSubmit)="submit()">
          <div class="star-picker">
            <span>Sua nota:</span>
            @for (s of [1,2,3,4,5]; track s) {
              <button
                type="button"
                class="star-btn"
                [class.on]="s <= rating"
                (click)="rating = s"
                [attr.aria-label]="'Dar ' + s + ' estrelas'"
              >★</button>
            }
            <span class="mono rating-label">{{ rating }}/5</span>
          </div>

          <textarea
            class="textarea"
            [(ngModel)]="comment"
            name="comment"
            placeholder="Conte como este timbre respondeu na sua guitarra e pedaleira..."
          ></textarea>

          <div>
            <button type="submit" class="btn btn-primary btn-sm" [disabled]="submitting()">
              {{ submitting() ? 'Publicando...' : 'Publicar avaliação' }}
            </button>
          </div>
        </form>
      } @else {
        <div class="verified-note">
          As avaliações são exclusivas para músicos que adquiriram este timbre no Tone.
        </div>
      }

      @if (reviews().length === 0) {
        <p class="muted">Ainda não há avaliações para este timbre. Seja o primeiro a contar como ele soou no seu rig.</p>
      } @else {
        <div class="reviews-list">
          @for (r of reviews(); track r.id) {
            <article class="review-card">
              <div class="rc-top">
                <strong>{{ r.userName }}</strong>
                <span class="badge badge-success">Compra verificada</span>
                <span class="mono stars" [attr.aria-label]="r.rating + ' de 5 estrelas'">
                  {{ '★'.repeat(r.rating) }}{{ '☆'.repeat(5 - r.rating) }}
                </span>
              </div>
              @if (r.comment) {
                <p>{{ r.comment }}</p>
              }
              <div class="rc-date mono">{{ r.createdAt | date:'dd/MM/yyyy' }}</div>
            </article>
          }
        </div>
      }
    </section>
  `,
  styles: [`
    h2 { margin: 0 0 14px; font-size: 16px; font-weight: 600; }
    .review-form {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 14px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      margin-bottom: 18px;
    }
    .star-picker { display: flex; align-items: center; gap: 4px; font-size: 13px; }
    .star-btn {
      width: 34px;
      height: 34px;
      background: none;
      border: none;
      font-size: 22px;
      color: #d4d4d8;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      &.on { color: var(--accent); }
    }
    .rating-label { font-size: 12px; color: var(--ink-muted); margin-left: 6px; }
    .verified-note {
      font-size: 13px;
      color: var(--ink-muted);
      padding: 10px 12px;
      background: var(--bg-subtle);
      border-radius: var(--radius-sm);
      margin-bottom: 16px;
    }
    .reviews-list { display: flex; flex-direction: column; gap: 12px; }
    .review-card {
      padding: 14px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      p { margin: 8px 0 0; font-size: 13.5px; color: var(--ink-secondary); line-height: 1.5; }
    }
    .rc-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
    .stars { color: var(--accent); margin-left: auto; }
    .rc-date { font-size: 11px; color: var(--ink-muted); margin-top: 8px; }
  `]
})
export class ProductReviewsSectionComponent {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly productId = input.required<string>();
  readonly reviews = input<ReviewItem[]>([]);
  readonly canReview = input<boolean>(false);
  readonly reviewSubmitted = output<void>();

  readonly submitting = signal(false);
  rating = 5;
  comment = '';

  submit(): void {
    if (this.submitting()) return;
    this.submitting.set(true);
    this.api.submitReview(this.productId(), this.rating, this.comment.trim()).subscribe({
      next: () => {
        this.toast.show('Avaliação publicada com sucesso!', 'success');
        this.comment = '';
        this.submitting.set(false);
        this.reviewSubmitted.emit();
      },
      error: err => {
        this.submitting.set(false);
        this.toast.show(humanizeHttpError(err, 'Não foi possível enviar sua avaliação.'), 'error');
      }
    });
  }
}

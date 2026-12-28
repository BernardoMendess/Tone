import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PRODUCT_TYPE_LABELS, ProductCard, formatDuration } from '../../core/models';
import { AudioPlayerService } from '../../core/services/audio-player.service';
import { productToAudioTrack } from '../../core/utils/domain-labels';

@Component({
  selector: 'app-product-audio-deck',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="audio-deck card">
      <div class="deck-top">
        <div class="badges">
          <span class="badge" [class.badge-accent]="product().productType === 'BUNDLE'">
            {{ typeLabels[product().productType] }}
          </span>
          <span class="badge">{{ product().genre }}</span>
          <span class="badge mono">v{{ product().currentVersion }}</span>
          @if (product().discountPercent) {
            <span class="badge badge-success">Economize {{ product().discountPercent }}%</span>
          }
        </div>
        <h1>{{ product().title }}</h1>
        <div class="creator-byline">
          Criado por <a [routerLink]="['/creators', product().creator.slug]">{{ product().creator.displayName }}</a>
          @if (product().reviewCount > 0) {
            <span> · ★ {{ product().averageRating | number:'1.1-1' }} ({{ product().reviewCount }} {{ product().reviewCount === 1 ? 'avaliação' : 'avaliações' }})</span>
          }
        </div>
      </div>

      <div class="deck-player">
        <button
          type="button"
          class="deck-play-btn"
          [class.active]="player.isTrackPlaying(product().id)"
          [disabled]="!product().demoAudioUrl"
          (click)="playMain()"
          [attr.aria-label]="player.isTrackPlaying(product().id) ? 'Pausar demonstração' : 'Ouvir demonstração'"
        >
          @if (player.isTrackActive(product().id) && player.isLoading()) {
            <span class="spinner-xs"></span>
          } @else if (player.isTrackPlaying(product().id)) {
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
          } @else {
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
          }
        </button>

        <div
          class="deck-wave"
          role="slider"
          tabindex="0"
          aria-label="Linha do tempo da demonstração"
          [attr.aria-valuemin]="0"
          [attr.aria-valuemax]="100"
          [attr.aria-valuenow]="player.isTrackActive(product().id) ? (player.progressPercent() | number:'1.0-0') : 0"
          (click)="seekOnDeck($event)"
        >
          @for (h of bars; track $index) {
            <span class="wbar" [style.height.%]="h" [class.lit]="isBarLit($index)"></span>
          }
        </div>

        <div class="deck-meta mono">
          <div>
            {{ player.isTrackActive(product().id) ? fmtDur(player.currentTime()) : '0:00' }} / {{ fmtDur(product().demoDurationSeconds) }}
          </div>
          <div class="lufs-note">Demonstração com volume nivelado</div>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .audio-deck { overflow: hidden; }
    .deck-top {
      padding: 20px;
      h1 { margin: 10px 0 6px; font-size: clamp(21px, 2.5vw, 26px); letter-spacing: -0.025em; line-height: 1.2; }
    }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; }
    .creator-byline {
      font-size: 13.5px;
      color: var(--ink-muted);
      a { color: var(--ink); font-weight: 500; text-decoration: underline; }
    }
    .deck-player {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
      padding: 16px 20px;
      background: var(--bg-dark);
      color: #fff;
    }
    .deck-play-btn {
      width: 50px;
      height: 50px;
      border-radius: 50%;
      border: none;
      background: var(--accent);
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      &:hover:not(:disabled) { background: var(--accent-hover); }
      &:disabled { opacity: 0.4; cursor: not-allowed; }
    }
    .deck-wave {
      flex: 1;
      min-width: 160px;
      height: 46px;
      display: flex;
      align-items: center;
      gap: 3px;
      cursor: pointer;
    }
    .wbar {
      flex: 1;
      background: #3f3f46;
      border-radius: 2px;
      min-height: 5px;
      &.lit { background: var(--accent); }
    }
    .deck-meta {
      font-size: 12px;
      text-align: right;
      color: #e4e4e7;
    }
    .lufs-note { font-size: 10.5px; color: #a1a1aa; margin-top: 2px; }
  `]
})
export class ProductAudioDeckComponent {
  readonly product = input.required<ProductCard>();
  readonly player = inject(AudioPlayerService);

  readonly typeLabels = PRODUCT_TYPE_LABELS;
  readonly fmtDur = formatDuration;
  readonly bars = [24, 42, 68, 52, 84, 72, 92, 46, 78, 60, 88, 50, 96, 66, 40, 76, 58, 86, 48, 70, 38, 62, 44, 30];

  playMain(): void {
    const track = productToAudioTrack(this.product());
    if (track) this.player.playTrack(track);
  }

  seekOnDeck(event: MouseEvent): void {
    const p = this.product();
    if (!this.player.isTrackActive(p.id)) {
      this.playMain();
      return;
    }
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const pct = ((event.clientX - rect.left) / rect.width) * 100;
    this.player.seekToPercent(pct);
  }

  isBarLit(idx: number): boolean {
    if (!this.player.isTrackActive(this.product().id)) return false;
    return ((idx + 1) / this.bars.length) * 100 <= this.player.progressPercent();
  }
}

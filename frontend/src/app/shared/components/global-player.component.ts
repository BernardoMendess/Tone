import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AudioPlayerService } from '../../core/services/audio-player.service';
import { formatBRL, formatDuration } from '../../core/models';

@Component({
  selector: 'app-global-player',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    @if (player.currentTrack(); as track) {
      <aside class="player-dock" role="region" aria-label="Player de demonstração">
        <!-- Accessible seek rail with generous touch hit area -->
        <div
          class="seek-rail"
          role="slider"
          tabindex="0"
          aria-label="Progresso da demonstração"
          [attr.aria-valuemin]="0"
          [attr.aria-valuemax]="100"
          [attr.aria-valuenow]="player.progressPercent() | number:'1.0-0'"
          (click)="onSeek($event)"
          (keydown.arrowRight)="nudge(5)"
          (keydown.arrowLeft)="nudge(-5)"
          title="Clique para avançar ou retroceder"
        >
          <div class="seek-fill" [style.width.%]="player.progressPercent()"></div>
        </div>

        <div class="container player-inner">
          <!-- Playback Controls -->
          <div class="controls">
            <button type="button" class="ctrl-btn" [disabled]="!player.hasPrev()" (click)="player.prev()" aria-label="Timbre anterior">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
            </button>
            <button type="button" class="play-btn" (click)="player.togglePlay()" [attr.aria-label]="player.isPlaying() ? 'Pausar demonstração' : 'Tocar demonstração'">
              @if (player.isLoading()) {
                <span class="spinner-xs"></span>
              } @else if (player.isPlaying()) {
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
              } @else {
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6,4 20,12 6,20"/></svg>
              }
            </button>
            <button type="button" class="ctrl-btn" [disabled]="!player.hasNext()" (click)="player.next()" aria-label="Próximo timbre">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
            </button>
          </div>

          <!-- Track metadata -->
          <div class="track-info">
            <a [routerLink]="['/tones', track.slug]" class="track-title">{{ track.title }}</a>
            <div class="track-sub">
              <span>{{ track.creatorName }}</span>
              <span class="sep" aria-hidden="true">·</span>
              <span class="mono">{{ track.targetGear }}</span>
            </div>
          </div>

          <!-- Spectrum & Time -->
          <div class="telemetry hide-sm">
            <div class="spectrum" aria-hidden="true">
              @for (bar of player.spectrum(); track $index) {
                <span [style.height.%]="bar" [class.active]="player.isPlaying()"></span>
              }
            </div>
            <div class="time-readout mono">
              {{ fmt(player.currentTime()) }} / {{ fmt(player.duration()) }}
            </div>
          </div>

          <!-- Quick CTA + Volume & Close -->
          <div class="right-controls">
            <a [routerLink]="['/tones', track.slug]" class="view-pill hide-xs">
              @if (track.price !== undefined) {
                <span class="mono">{{ fmtPrice(track.price) }}</span>
                <span class="sep">·</span>
              }
              <span>Ver timbre</span>
            </a>

            <div class="vol-wrap hide-sm">
              <button type="button" class="ctrl-btn" (click)="player.toggleMute()" [attr.aria-label]="player.muted() ? 'Ativar som' : 'Silenciar'">
                @if (player.muted() || player.volume() === 0) {
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
                } @else {
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                }
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                [value]="player.muted() ? 0 : player.volume()"
                (input)="onVolume($event)"
                class="vol-slider"
                aria-label="Volume do player"
              />
            </div>

            <button type="button" class="ctrl-btn" (click)="player.close()" title="Fechar player" aria-label="Fechar player">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      </aside>
    }
  `,
  styles: [`
    .player-dock {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 90;
      background: var(--bg-dark);
      color: var(--ink-inverse);
      border-top: 1px solid #27272a;
      box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.22);
    }
    .seek-rail {
      height: 4px;
      background: #27272a;
      cursor: pointer;
      position: relative;
      &::before {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        top: -10px;
        bottom: -8px;
      }
      &:hover { height: 6px; }
    }
    .seek-fill {
      height: 100%;
      background: var(--accent);
      transition: width 0.1s linear;
    }
    .player-inner {
      height: 66px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .play-btn {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      border: none;
      background: var(--accent);
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      &:hover { background: var(--accent-hover); }
    }
    .ctrl-btn {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: #d4d4d8;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      &:hover:not(:disabled) { color: #fff; background: #27272a; }
      &:disabled { opacity: 0.3; cursor: not-allowed; }
    }
    .track-info {
      min-width: 0;
      flex: 1;
    }
    .track-title {
      display: block;
      font-size: 13.5px;
      font-weight: 600;
      color: #fff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      &:hover { text-decoration: underline; }
    }
    .track-sub {
      font-size: 11.5px;
      color: #a1a1aa;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      .sep { margin: 0 5px; }
    }
    .telemetry {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .spectrum {
      display: flex;
      align-items: flex-end;
      gap: 2px;
      height: 22px;
      width: 68px;
      span {
        flex: 1;
        background: #52525b;
        border-radius: 1px;
        min-height: 3px;
        transition: height 0.08s ease;
        &.active { background: var(--accent); }
      }
    }
    .time-readout {
      font-size: 11.5px;
      color: #d4d4d8;
      min-width: 76px;
      text-align: center;
    }
    .right-controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .view-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 6px 12px;
      border-radius: 99px;
      background: #27272a;
      color: #fff;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      &:hover { background: var(--accent); }
      .sep { opacity: 0.5; }
    }
    .vol-wrap {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .vol-slider {
      width: 72px;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .hide-sm {
      display: none;
      @media (min-width: 860px) { display: inline-flex; }
    }
    .hide-xs {
      display: none;
      @media (min-width: 560px) { display: inline-flex; }
    }
  `]
})
export class GlobalPlayerComponent {
  readonly player = inject(AudioPlayerService);
  readonly fmt = formatDuration;
  readonly fmtPrice = formatBRL;

  onSeek(event: MouseEvent): void {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const pct = ((event.clientX - rect.left) / rect.width) * 100;
    this.player.seekToPercent(pct);
  }

  nudge(deltaPercent: number): void {
    this.player.seekToPercent(this.player.progressPercent() + deltaPercent);
  }

  onVolume(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.player.setVolume(parseFloat(input.value));
  }
}

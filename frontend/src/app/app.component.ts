import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from './shared/components/navbar.component';
import { GlobalPlayerComponent } from './shared/components/global-player.component';
import { AudioPlayerService } from './core/services/audio-player.service';
import { ToastService } from './core/services/toast.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, NavbarComponent, GlobalPlayerComponent],
  template: `
    <app-navbar></app-navbar>

    <main class="main-shell" [class.with-player]="!!player.currentTrack()">
      <router-outlet></router-outlet>
    </main>

    <!-- Persistent global audio player -->
    <app-global-player></app-global-player>

    <!-- Toast Notifications -->
    <div class="toast-stack" aria-live="polite" aria-atomic="true">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast-item" [class]="t.type" role="status" (click)="toast.dismiss(t.id)">
          <span class="toast-text">{{ t.text }}</span>
          <button type="button" class="toast-x" aria-label="Fechar notificação" (click)="toast.dismiss(t.id); $event.stopPropagation()">✕</button>
        </div>
      }
    </div>
  `,
  styles: [`
    .main-shell {
      min-height: calc(100vh - 62px);
      padding-bottom: 52px;
      &.with-player {
        padding-bottom: 118px;
      }
    }
    .toast-stack {
      position: fixed;
      top: 74px;
      right: 16px;
      left: 16px;
      z-index: 160;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
      pointer-events: none;
    }
    .toast-item {
      pointer-events: auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      max-width: 360px;
      padding: 11px 14px;
      border-radius: var(--radius-sm);
      background: var(--bg-dark);
      color: #fff;
      font-size: 13px;
      line-height: 1.4;
      box-shadow: var(--shadow-lg);
      cursor: pointer;
      border-left: 3px solid var(--accent);
      &.success { border-left-color: #22c55e; }
      &.error { border-left-color: #ef4444; }
    }
    .toast-text { flex: 1; }
    .toast-x {
      border: none;
      background: transparent;
      color: #a1a1aa;
      font-size: 12px;
      cursor: pointer;
      padding: 2px 4px;
      &:hover { color: #fff; }
    }
  `]
})
export class AppComponent {
  readonly player = inject(AudioPlayerService);
  readonly toast = inject(ToastService);
}

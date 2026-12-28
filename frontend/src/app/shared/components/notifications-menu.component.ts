import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { NotificationItem } from '../../core/models';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-notifications-menu',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="notif-wrap">
      <button
        type="button"
        class="icon-btn"
        (click)="toggle()"
        [attr.aria-expanded]="open()"
        aria-label="Abrir notificações"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
        @if (auth.unreadNotifications() > 0) {
          <span class="count-pill">{{ auth.unreadNotifications() > 9 ? '9+' : auth.unreadNotifications() }}</span>
        }
      </button>

      @if (open()) {
        <div class="notif-panel card" role="region" aria-label="Central de notificações">
          <div class="notif-head">
            <span>Notificações</span>
            @if (notifications().length > 0 && auth.unreadNotifications() > 0) {
              <button type="button" class="link-sm" (click)="markAllRead()">Marcar todas lidas</button>
            }
          </div>

          @if (loading()) {
            <div class="notif-loading">
              <div class="skeleton-line"></div>
              <div class="skeleton-line short"></div>
              <div class="skeleton-line"></div>
            </div>
          } @else if (errorMsg()) {
            <div class="notif-empty">
              <p>{{ errorMsg() }}</p>
              <button type="button" class="link-sm" (click)="load()">Tentar novamente</button>
            </div>
          } @else if (notifications().length === 0) {
            <div class="notif-empty">
              Você não tem notificações recentes. Avisaremos aqui sobre atualizações dos seus timbres e vendas.
            </div>
          } @else {
            <div class="notif-list">
              @for (n of notifications(); track n.id) {
                <button type="button" class="notif-item" [class.unread]="!n.read" (click)="openNotification(n)">
                  <div class="notif-top">
                    <span class="notif-title">{{ n.title }}</span>
                    @if (!n.read) {
                      <span class="unread-dot" aria-hidden="true"></span>
                    }
                  </div>
                  <div class="notif-msg">{{ n.message }}</div>
                  <div class="notif-time mono">{{ n.createdAt | date:'dd/MM · HH:mm' }}</div>
                </button>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .notif-wrap { position: relative; }
    .icon-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink-secondary);
      cursor: pointer;
      &:hover { background: var(--bg-subtle); color: var(--ink); }
    }
    .count-pill {
      position: absolute;
      top: 4px;
      right: 4px;
      min-width: 17px;
      height: 17px;
      padding: 0 4px;
      border-radius: 99px;
      background: var(--bg-dark);
      color: #fff;
      font-size: 10px;
      font-family: var(--font-mono);
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .notif-panel {
      position: absolute;
      right: 0;
      top: 48px;
      width: 340px;
      max-width: calc(100vw - 24px);
      max-height: 420px;
      overflow-y: auto;
      z-index: 95;
      box-shadow: var(--shadow-lg);
    }
    .notif-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      font-size: 13.5px;
      font-weight: 600;
    }
    .link-sm {
      background: none;
      border: none;
      color: var(--accent);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      padding: 4px;
      &:hover { text-decoration: underline; }
    }
    .notif-loading {
      padding: 16px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      .short { width: 65%; }
    }
    .notif-empty {
      padding: 24px 16px;
      text-align: center;
      font-size: 13px;
      color: var(--ink-muted);
      line-height: 1.45;
      p { margin: 0 0 8px; }
    }
    .notif-list {
      display: flex;
      flex-direction: column;
    }
    .notif-item {
      width: 100%;
      text-align: left;
      padding: 12px 14px;
      border: none;
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      cursor: pointer;
      transition: background 0.14s;
      &:hover { background: var(--bg-subtle); }
      &.unread { background: var(--accent-soft); }
      &:last-child { border-bottom: none; }
    }
    .notif-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 3px;
    }
    .notif-title { font-size: 13px; font-weight: 600; color: var(--ink); }
    .unread-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--accent);
      flex-shrink: 0;
    }
    .notif-msg { font-size: 12.5px; color: var(--ink-secondary); line-height: 1.4; }
    .notif-time { font-size: 10.5px; color: var(--ink-muted); margin-top: 4px; }
  `]
})
export class NotificationsMenuComponent {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly elRef = inject(ElementRef);

  readonly navigated = output<void>();

  readonly open = signal(false);
  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly notifications = signal<NotificationItem[]>([]);

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.elRef.nativeElement.contains(event.target)) {
      this.open.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.open.set(false);
  }

  toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.load();
    }
  }

  close(): void {
    this.open.set(false);
  }

  load(): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.api.getNotifications().subscribe({
      next: page => {
        this.notifications.set(page.content);
        this.loading.set(false);
      },
      error: err => {
        this.errorMsg.set(humanizeHttpError(err, 'Não foi possível carregar suas notificações.'));
        this.loading.set(false);
      }
    });
  }

  openNotification(n: NotificationItem): void {
    if (!n.read) {
      this.api.markNotificationRead(n.id).subscribe({
        next: () => {
          this.notifications.update(list => list.map(i => i.id === n.id ? { ...i, read: true } : i));
          this.auth.refreshMe().subscribe({ error: () => {} });
        }
      });
    }
    this.open.set(false);
    this.navigated.emit();

    switch (n.type) {
      case 'PATCH_UPDATE':
      case 'ORDER_REFUNDED':
        this.router.navigate(['/library']);
        break;
      case 'CREATOR_APPROVED':
      case 'CREATOR_REJECTED':
      case 'CREATOR_SUSPENDED':
      case 'SALE_COMPLETED':
        this.router.navigate(['/studio']);
        break;
    }
  }

  markAllRead(): void {
    this.api.markAllNotificationsRead().subscribe({
      next: () => {
        this.notifications.update(list => list.map(i => ({ ...i, read: true })));
        this.auth.refreshMe().subscribe({ error: () => {} });
      }
    });
  }
}

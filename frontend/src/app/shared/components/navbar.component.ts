import { Component, ElementRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { CartService } from '../../core/services/cart.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { NotificationsMenuComponent } from './notifications-menu.component';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive, NotificationsMenuComponent],
  template: `
    <header class="nav-shell">
      <div class="container nav-inner">
        <a routerLink="/" class="brand" (click)="closeMenus()">
          <span class="brand-mark" aria-hidden="true">
            <i></i><i></i><i></i><i></i>
          </span>
          <span class="brand-name">Tone</span>
        </a>

        <!-- Global Search accessible from any page -->
        <form class="global-search" (ngSubmit)="submitSearch()" role="search">
          <svg class="search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <input
            type="search"
            class="global-search-input"
            [(ngModel)]="searchTerm"
            name="navSearch"
            placeholder="Buscar amps, pedaleiras, gêneros..."
            aria-label="Buscar timbres no catálogo"
          />
        </form>

        <!-- Primary Buyer Links -->
        <nav class="nav-links" aria-label="Navegação de comprador">
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Explorar</a>
          @if (auth.isLoggedIn()) {
            <a routerLink="/library" routerLinkActive="active">Biblioteca</a>
            <a routerLink="/wishlist" routerLinkActive="active">Favoritos</a>
          }
        </nav>

        <div class="nav-actions">
          @if (auth.isLoggedIn()) {
            <!-- Explicit Seller / Creator mode pill -->
            <a routerLink="/studio" routerLinkActive="active-studio" class="studio-pill" (click)="closeMenus()">
              <span>{{ auth.isApprovedCreator() ? 'Estúdio do Criador' : 'Vender Timbres' }}</span>
              @if (auth.user()?.creatorStatus === 'PENDING') {
                <span class="dot-pending" title="Solicitação em análise"></span>
              }
            </a>

            @if (auth.isAdmin()) {
              <a routerLink="/admin" routerLinkActive="active" class="admin-pill" (click)="closeMenus()">Admin</a>
            }

            <app-notifications-menu (navigated)="closeMenus()"></app-notifications-menu>

            <!-- Cart button -->
            <a routerLink="/checkout" class="icon-btn" aria-label="Ir para o carrinho" (click)="closeMenus()">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
              </svg>
              @if (cart.count() > 0) {
                <span class="count-pill accent">{{ cart.count() }}</span>
              }
            </a>

            <!-- Desktop Account Dropdown -->
            <div class="account-wrap">
              <button
                type="button"
                class="account-trigger"
                (click)="toggleAccount()"
                [attr.aria-expanded]="accountOpen()"
                aria-label="Menu da conta"
              >
                <span class="avatar-xs">{{ userInitials() }}</span>
                <span class="user-name">{{ firstName() }}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="m6 9 6 6 6-6"/>
                </svg>
              </button>

              @if (accountOpen()) {
                <div class="account-menu card" role="menu">
                  <div class="account-head">
                    <strong>{{ auth.user()?.fullName }}</strong>
                    <span>{{ auth.user()?.email }}</span>
                  </div>
                  <a routerLink="/library" role="menuitem" (click)="closeMenus()">Meus timbres e pedidos</a>
                  <a routerLink="/wishlist" role="menuitem" (click)="closeMenus()">Meus favoritos</a>
                  <a routerLink="/studio" role="menuitem" (click)="closeMenus()">
                    {{ auth.isApprovedCreator() ? 'Estúdio do Criador' : 'Quero vender no Tone' }}
                  </a>
                  @if (auth.isAdmin()) {
                    <a routerLink="/admin" role="menuitem" (click)="closeMenus()">Painel Administrativo</a>
                  }
                  <div class="menu-divider"></div>
                  <button type="button" class="menu-danger" role="menuitem" (click)="logout()">Sair da conta</button>
                </div>
              }
            </div>
          } @else {
            <a routerLink="/auth" [queryParams]="{ redirect: '/studio' }" class="btn btn-ghost btn-sm hide-xs" (click)="closeMenus()">
              Vender timbres
            </a>
            <a routerLink="/auth" class="btn btn-primary btn-sm" (click)="closeMenus()">Entrar</a>
          }

          <button
            type="button"
            class="icon-btn mobile-toggle"
            (click)="toggleMobileMenu()"
            [attr.aria-expanded]="mobileMenuOpen()"
            aria-label="Abrir menu de navegação"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              @if (mobileMenuOpen()) {
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              } @else {
                <line x1="3" y1="6" x2="21" y2="6"/>
                <line x1="3" y1="12" x2="21" y2="12"/>
                <line x1="3" y1="18" x2="21" y2="18"/>
              }
            </svg>
          </button>
        </div>
      </div>

      <!-- Mobile Navigation Drawer with explicit Buyer / Seller separation & Logout -->
      @if (mobileMenuOpen()) {
        <div class="mobile-backdrop" (click)="closeMenus()" role="presentation"></div>
        <nav class="mobile-drawer" aria-label="Menu mobile">
          <form class="drawer-search" (ngSubmit)="submitSearch()">
            <input
              type="search"
              class="input"
              [(ngModel)]="searchTerm"
              name="mobileSearch"
              placeholder="Buscar timbres, amps, pedaleiras..."
            />
            <button type="submit" class="btn btn-primary btn-sm">Ir</button>
          </form>

          <div class="drawer-label">COMPRAR</div>
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" (click)="closeMenus()">
            Explorar catálogo
          </a>
          @if (auth.isLoggedIn()) {
            <a routerLink="/library" routerLinkActive="active" (click)="closeMenus()">Minha biblioteca e pedidos</a>
            <a routerLink="/wishlist" routerLinkActive="active" (click)="closeMenus()">Favoritos</a>
            <a routerLink="/checkout" routerLinkActive="active" (click)="closeMenus()">
              Carrinho
              @if (cart.count() > 0) {
                <span class="badge badge-accent">{{ cart.count() }}</span>
              }
            </a>

            <div class="drawer-label">VENDER</div>
            <a routerLink="/studio" routerLinkActive="active" (click)="closeMenus()">
              {{ auth.isApprovedCreator() ? 'Estúdio do Criador' : 'Quero vender timbres' }}
              @if (auth.user()?.creatorStatus === 'PENDING') {
                <span class="badge badge-warning">Em análise</span>
              }
            </a>
            @if (auth.isAdmin()) {
              <a routerLink="/admin" routerLinkActive="active" (click)="closeMenus()">Painel Administrativo</a>
            }

            <div class="drawer-account">
              <div class="drawer-user">
                <span class="avatar-xs">{{ userInitials() }}</span>
                <div>
                  <strong>{{ auth.user()?.fullName }}</strong>
                  <span>{{ auth.user()?.email }}</span>
                </div>
              </div>
              <button type="button" class="btn btn-danger btn-sm full" (click)="logout()">Sair da conta</button>
            </div>
          } @else {
            <div class="drawer-label">PARA CRIADORES</div>
            <a routerLink="/auth" [queryParams]="{ redirect: '/studio' }" (click)="closeMenus()">
              Quero vender meus timbres
            </a>
            <div class="drawer-account">
              <a routerLink="/auth" class="btn btn-primary full" (click)="closeMenus()">Entrar ou Criar Conta</a>
            </div>
          }
        </nav>
      }
    </header>
  `,
  styles: [`
    .nav-shell {
      position: sticky;
      top: 0;
      z-index: 60;
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }
    .nav-inner {
      height: 62px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-weight: 700;
      letter-spacing: -0.025em;
      flex-shrink: 0;
    }
    .brand-mark {
      display: inline-flex;
      align-items: flex-end;
      gap: 2.5px;
      height: 20px;
      padding: 3px 5px;
      background: var(--bg-dark);
      border-radius: 5px;
      i {
        display: block;
        width: 2.5px;
        border-radius: 1px;
        background: #fff;
        &:nth-child(1) { height: 7px; background: var(--accent); }
        &:nth-child(2) { height: 13px; }
        &:nth-child(3) { height: 10px; background: var(--accent); }
        &:nth-child(4) { height: 6px; }
      }
    }
    .brand-name { font-size: 17px; color: var(--ink); }

    .global-search {
      position: relative;
      flex: 1;
      max-width: 300px;
      display: none;
      @media (min-width: 960px) {
        display: flex;
        align-items: center;
      }
    }
    .search-ico {
      position: absolute;
      left: 11px;
      color: var(--ink-muted);
      pointer-events: none;
    }
    .global-search-input {
      width: 100%;
      height: 36px;
      padding: 0 12px 0 33px;
      border: 1px solid var(--border);
      border-radius: 99px;
      background: var(--bg-subtle);
      color: var(--ink);
      font-size: 13px;
      transition: all 0.15s;
      &:focus {
        background: var(--bg-surface);
        border-color: var(--bg-dark);
        outline: none;
      }
    }

    .nav-links {
      display: none;
      align-items: center;
      gap: 4px;
      a {
        padding: 7px 11px;
        border-radius: 6px;
        font-size: 13.5px;
        font-weight: 500;
        color: var(--ink-muted);
        transition: all 0.15s;
        &:hover { color: var(--ink); background: var(--bg-subtle); }
        &.active { color: var(--ink); background: var(--bg-subtle); font-weight: 600; }
      }
      @media (min-width: 960px) { display: flex; }
    }

    .nav-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .studio-pill {
      display: none;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 99px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--accent);
      background: var(--accent-soft);
      border: 1px solid var(--accent-border);
      transition: all 0.15s;
      &:hover, &.active-studio {
        background: var(--accent);
        color: #fff;
        border-color: var(--accent);
      }
      @media (min-width: 960px) { display: inline-flex; }
    }

    .admin-pill {
      display: none;
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-secondary);
      border: 1px solid var(--border-strong);
      &:hover, &.active { background: var(--bg-dark); color: #fff; border-color: var(--bg-dark); }
      @media (min-width: 960px) { display: inline-flex; }
    }

    .dot-pending {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--warning);
    }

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
      &.accent { background: var(--accent); }
    }

    .account-wrap {
      position: relative;
      display: none;
      @media (min-width: 960px) { display: block; }
    }
    .account-trigger {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 4px 10px 4px 5px;
      border-radius: 99px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--ink);
      cursor: pointer;
      &:hover { border-color: var(--border-strong); background: var(--bg-subtle); }
    }
    .avatar-xs {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--bg-dark);
      color: #fff;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .user-name {
      font-size: 13px;
      font-weight: 500;
      max-width: 110px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .account-menu {
      position: absolute;
      right: 0;
      top: 46px;
      width: 240px;
      padding: 6px;
      z-index: 95;
      box-shadow: var(--shadow-lg);
      display: flex;
      flex-direction: column;
      gap: 2px;

      a, button {
        width: 100%;
        text-align: left;
        padding: 9px 10px;
        border: none;
        border-radius: 6px;
        background: transparent;
        font-size: 13px;
        color: var(--ink-secondary);
        cursor: pointer;
        &:hover { background: var(--bg-subtle); color: var(--ink); }
      }
      .menu-danger {
        color: var(--danger);
        font-weight: 500;
        &:hover { background: var(--danger-soft); color: var(--danger); }
      }
    }
    .account-head {
      padding: 8px 10px 10px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 4px;
      strong { display: block; font-size: 13px; color: var(--ink); }
      span { display: block; font-size: 11.5px; color: var(--ink-muted); overflow: hidden; text-overflow: ellipsis; }
    }
    .menu-divider { height: 1px; background: var(--border); margin: 4px 0; }

    .hide-xs {
      display: none;
      @media (min-width: 640px) { display: inline-flex; }
    }
    .mobile-toggle {
      @media (min-width: 960px) { display: none; }
    }

    .mobile-backdrop {
      position: fixed;
      inset: 62px 0 0 0;
      background: rgba(17, 18, 21, 0.42);
      z-index: 70;
    }
    .mobile-drawer {
      position: fixed;
      top: 62px;
      left: 0;
      right: 0;
      max-height: calc(100vh - 62px);
      overflow-y: auto;
      z-index: 75;
      background: var(--bg-surface);
      border-bottom: 1px solid var(--border);
      padding: 14px 16px 20px;
      box-shadow: var(--shadow-lg);
      display: flex;
      flex-direction: column;
      gap: 4px;

      > a {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 12px;
        border-radius: var(--radius-sm);
        font-size: 14.5px;
        font-weight: 500;
        color: var(--ink-secondary);
        &:hover, &.active { background: var(--bg-subtle); color: var(--ink); }
      }
    }
    .drawer-search {
      display: flex;
      gap: 8px;
      margin-bottom: 8px;
    }
    .drawer-label {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      color: var(--ink-muted);
      padding: 10px 12px 4px;
    }
    .drawer-account {
      margin-top: 12px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .drawer-user {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 4px;
      strong { display: block; font-size: 13.5px; color: var(--ink); }
      span { display: block; font-size: 12px; color: var(--ink-muted); }
    }
  `]
})
export class NavbarComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly cart = inject(CartService);
  private readonly wishlist = inject(WishlistService);
  private readonly router = inject(Router);
  private readonly elRef = inject(ElementRef);

  readonly mobileMenuOpen = signal(false);
  readonly accountOpen = signal(false);
  searchTerm = '';

  readonly firstName = computed(() => {
    const full = this.auth.user()?.fullName?.trim() || '';
    return full.split(/\s+/)[0] || 'Conta';
  });

  readonly userInitials = computed(() => {
    const full = this.auth.user()?.fullName?.trim() || 'U';
    return full.split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
  });

  ngOnInit(): void {
    if (this.auth.isLoggedIn()) {
      this.auth.refreshMe().subscribe({ error: () => {} });
      this.cart.refresh();
      this.wishlist.refresh();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.accountOpen() && !this.elRef.nativeElement.contains(event.target)) {
      this.accountOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeMenus();
  }

  submitSearch(): void {
    const q = this.searchTerm.trim();
    this.closeMenus();
    this.router.navigate(['/'], {
      queryParams: q ? { q } : {},
      queryParamsHandling: q ? 'merge' : ''
    });
  }

  toggleAccount(): void {
    this.accountOpen.set(!this.accountOpen());
    this.mobileMenuOpen.set(false);
  }

  toggleMobileMenu(): void {
    this.mobileMenuOpen.set(!this.mobileMenuOpen());
    this.accountOpen.set(false);
  }

  closeMenus(): void {
    this.mobileMenuOpen.set(false);
    this.accountOpen.set(false);
  }

  logout(): void {
    this.auth.logout();
    this.cart.reset();
    this.wishlist.reset();
    this.closeMenus();
    this.router.navigate(['/']);
  }
}

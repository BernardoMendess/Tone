import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ApiService } from '../../core/services/api.service';
import { CartService } from '../../core/services/cart.service';
import { WishlistService } from '../../core/services/wishlist.service';
import { ToastService } from '../../core/services/toast.service';
import { PendingActionService } from '../../core/services/pending-action.service';
import {
  applyServerFieldErrors,
  getControlErrorMessage,
  humanizeHttpError
} from '../../core/utils/http-error.util';

@Component({
  selector: 'app-auth-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  template: `
    <div class="container auth-wrap">
      <div class="auth-card card">
        <a routerLink="/" class="back-mini">← Voltar ao catálogo</a>

        <div class="auth-intro">
          <h1>{{ mode() === 'login' ? 'Entrar no Tone' : 'Criar conta gratuita' }}</h1>
          <p class="muted">
            {{ mode() === 'login'
                ? 'Acesse sua biblioteca vitalícia, carrinho e estúdio do criador.'
                : 'Compre timbres com entrega imediata ou candidate-se como criador.' }}
          </p>
        </div>

        @if (redirectHint(); as hint) {
          <div class="context-banner" role="status">{{ hint }}</div>
        }

        <div class="tabs-bar">
          <button type="button" class="tab-btn" [class.active]="mode() === 'login'" (click)="switchMode('login')">
            Já tenho conta
          </button>
          <button type="button" class="tab-btn" [class.active]="mode() === 'register'" (click)="switchMode('register')">
            Criar conta
          </button>
        </div>

        @if (mode() === 'login') {
          <form [formGroup]="loginForm" (ngSubmit)="onLogin()" novalidate>
            <div class="field">
              <label for="login-email">E-mail</label>
              <input
                id="login-email"
                type="email"
                class="input"
                [class.is-invalid]="!!loginError('email')"
                formControlName="email"
                autocomplete="email"
                placeholder="voce@exemplo.com"
              />
              @if (loginError('email'); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>

            <div class="field">
              <label for="login-pass">Senha</label>
              <div class="pass-wrap">
                <input
                  id="login-pass"
                  [type]="showPassword() ? 'text' : 'password'"
                  class="input"
                  [class.is-invalid]="!!loginError('password')"
                  formControlName="password"
                  autocomplete="current-password"
                  placeholder="Digite sua senha"
                />
                <button
                  type="button"
                  class="toggle-pass"
                  (click)="showPassword.set(!showPassword())"
                  [attr.aria-label]="showPassword() ? 'Ocultar senha' : 'Mostrar senha'"
                >
                  {{ showPassword() ? 'Ocultar' : 'Mostrar' }}
                </button>
              </div>
              @if (loginError('password'); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>

            <button type="submit" class="btn btn-primary btn-lg full" [disabled]="loading()">
              {{ loading() ? 'Entrando...' : 'Entrar no Tone' }}
            </button>
          </form>

          @if (sandboxEnabled()) {
            <div class="demo-box">
              <div class="demo-title mono">ACESSO RÁPIDO · CONTAS DE TESTE</div>
              <div class="demo-grid">
                <button type="button" class="btn btn-outline btn-sm" [disabled]="loading()" (click)="fillAndLogin('buyer@tone.com', 'Buyer@123')">
                  Comprador (Biblioteca + Favoritos)
                </button>
                <button type="button" class="btn btn-outline btn-sm" [disabled]="loading()" (click)="fillAndLogin('lucas@tone.com', 'Creator@123')">
                  Criador Aprovado (Estúdio + Vendas)
                </button>
                <button type="button" class="btn btn-outline btn-sm" [disabled]="loading()" (click)="fillAndLogin('pedro@tone.com', 'Creator@123')">
                  Criador em Análise
                </button>
                <button type="button" class="btn btn-outline btn-sm" [disabled]="loading()" (click)="fillAndLogin('admin@tone.com', 'Admin@123')">
                  Administrador
                </button>
              </div>
            </div>
          }
        } @else {
          <form [formGroup]="registerForm" (ngSubmit)="onRegister()" novalidate>
            <div class="field">
              <label for="reg-name">Nome completo</label>
              <input
                id="reg-name"
                type="text"
                class="input"
                [class.is-invalid]="!!registerError('fullName')"
                formControlName="fullName"
                autocomplete="name"
                placeholder="Como devemos te chamar"
              />
              @if (registerError('fullName'); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>

            <div class="field">
              <label for="reg-email">E-mail</label>
              <input
                id="reg-email"
                type="email"
                class="input"
                [class.is-invalid]="!!registerError('email')"
                formControlName="email"
                autocomplete="email"
                placeholder="voce@exemplo.com"
              />
              @if (registerError('email'); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>

            <div class="field">
              <label for="reg-pass">Crie uma senha</label>
              <div class="pass-wrap">
                <input
                  id="reg-pass"
                  [type]="showPassword() ? 'text' : 'password'"
                  class="input"
                  [class.is-invalid]="!!registerError('password')"
                  formControlName="password"
                  autocomplete="new-password"
                  placeholder="Mínimo de 10 caracteres"
                />
                <button
                  type="button"
                  class="toggle-pass"
                  (click)="showPassword.set(!showPassword())"
                  [attr.aria-label]="showPassword() ? 'Ocultar senha' : 'Mostrar senha'"
                >
                  {{ showPassword() ? 'Ocultar' : 'Mostrar' }}
                </button>
              </div>
              <div class="pass-meter" [class.valid]="regPasswordLength() >= 10">
                @if (regPasswordLength() >= 10) {
                  ✓ Tamanho mínimo de 10 caracteres atingido
                } @else {
                  Use pelo menos 10 caracteres ({{ regPasswordLength() }}/10)
                }
              </div>
              @if (registerError('password'); as err) {
                <span class="field-error">{{ err }}</span>
              }
            </div>

            <button type="submit" class="btn btn-accent btn-lg full" [disabled]="loading()">
              {{ loading() ? 'Criando conta...' : 'Criar conta gratuita' }}
            </button>
          </form>
        }
      </div>
    </div>
  `,
  styles: [`
    .auth-wrap {
      padding-top: 32px;
      display: flex;
      justify-content: center;
    }
    .auth-card {
      width: 100%;
      max-width: 450px;
      padding: 24px;
    }
    .back-mini {
      display: inline-block;
      font-size: 12.5px;
      color: var(--ink-muted);
      margin-bottom: 12px;
      &:hover { color: var(--ink); }
    }
    .auth-intro {
      margin-bottom: 16px;
      h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.02em; }
      p { margin: 0; font-size: 13.5px; }
    }
    .context-banner {
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--accent-soft);
      border: 1px solid var(--accent-border);
      color: var(--accent-hover);
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 14px;
    }
    .pass-wrap {
      position: relative;
      display: flex;
      align-items: center;
      input { padding-right: 76px; }
    }
    .toggle-pass {
      position: absolute;
      right: 8px;
      border: none;
      background: transparent;
      color: var(--ink-muted);
      font-size: 12px;
      font-weight: 500;
      padding: 6px 8px;
      border-radius: 4px;
      cursor: pointer;
      &:hover { color: var(--ink); background: var(--bg-subtle); }
    }
    .pass-meter {
      font-size: 12px;
      color: var(--ink-muted);
      &.valid { color: var(--success); font-weight: 500; }
    }
    .demo-box {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
    }
    .demo-title {
      font-size: 10.5px;
      color: var(--ink-muted);
      letter-spacing: 0.05em;
      margin-bottom: 10px;
    }
    .demo-grid {
      display: flex;
      flex-direction: column;
      gap: 7px;
      button { justify-content: flex-start; }
    }
  `]
})
export class AuthPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly cart = inject(CartService);
  private readonly wishlist = inject(WishlistService);
  private readonly toast = inject(ToastService);
  private readonly pendingAction = inject(PendingActionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly mode = signal<'login' | 'register'>('login');
  readonly loading = signal(false);
  readonly sandboxEnabled = signal(false);
  readonly showPassword = signal(false);
  readonly redirectUrl = signal<string>('/');

  readonly loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]]
  });

  readonly registerForm = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(150)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(100)]]
  });

  readonly redirectHint = computed(() => {
    const pending = this.pendingAction.peek();
    if (pending?.type === 'buy-now') {
      return `Entre ou crie sua conta para finalizar a compra de "${pending.productTitle || 'seu timbre'}".`;
    }
    if (pending?.type === 'add-to-cart') {
      return `Entre para adicionar "${pending.productTitle || 'este timbre'}" automaticamente ao seu carrinho.`;
    }
    if (pending?.type === 'toggle-wishlist') {
      return 'Entre para salvar seus timbres favoritos e acessá-los de qualquer dispositivo.';
    }
    const target = this.redirectUrl();
    if (target.startsWith('/checkout')) return 'Entre ou crie sua conta gratuita para concluir sua compra.';
    if (target.startsWith('/studio')) return 'Entre para acessar o Estúdio do Criador ou enviar sua candidatura.';
    if (target.startsWith('/library')) return 'Entre para acessar seus timbres comprados e downloads.';
    return null;
  });

  ngOnInit(): void {
    const redirect = this.route.snapshot.queryParamMap.get('redirect') || '/';
    this.redirectUrl.set(redirect);

    if (this.route.snapshot.queryParamMap.get('mode') === 'register') {
      this.mode.set('register');
    }

    this.api.getPublicConfig().subscribe({
      next: cfg => this.sandboxEnabled.set(!!cfg.sandboxEnabled),
      error: () => this.sandboxEnabled.set(false)
    });
  }

  regPasswordLength(): number {
    return (this.registerForm.controls.password.value || '').length;
  }

  switchMode(next: 'login' | 'register'): void {
    this.mode.set(next);
    this.showPassword.set(false);
  }

  loginError(field: 'email' | 'password'): string | null {
    return getControlErrorMessage(this.loginForm.controls[field]);
  }

  registerError(field: 'fullName' | 'email' | 'password'): string | null {
    return getControlErrorMessage(this.registerForm.controls[field]);
  }

  fillAndLogin(email: string, password: string): void {
    this.loginForm.setValue({ email, password });
    this.onLogin();
  }

  onLogin(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    const { email, password } = this.loginForm.getRawValue();
    this.loading.set(true);
    this.auth.login(email.trim(), password).subscribe({
      next: () => this.afterAuth(),
      error: err => {
        this.loading.set(false);
        applyServerFieldErrors(this.loginForm, err);
        this.toast.show(humanizeHttpError(err, 'E-mail ou senha incorretos.'), 'error');
      }
    });
  }

  onRegister(): void {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }
    const { fullName, email, password } = this.registerForm.getRawValue();
    this.loading.set(true);
    this.auth.register(fullName.trim(), email.trim(), password).subscribe({
      next: () => this.afterAuth(),
      error: err => {
        this.loading.set(false);
        applyServerFieldErrors(this.registerForm, err);
        this.toast.show(humanizeHttpError(err, 'Não foi possível criar sua conta.'), 'error');
      }
    });
  }

  private afterAuth(): void {
    const pending = this.pendingAction.consume();
    this.cart.refresh();
    this.wishlist.refresh();

    if (pending?.type === 'buy-now') {
      this.cart.add(pending.productId).subscribe({
        next: () => {
          this.loading.set(false);
          this.toast.show(`Bem-vindo(a)! "${pending.productTitle || 'Timbre'}" já está pronto no checkout.`, 'success');
          this.router.navigate(['/checkout']);
        },
        error: () => {
          this.loading.set(false);
          this.router.navigate(['/checkout']);
        }
      });
      return;
    }

    if (pending?.type === 'add-to-cart') {
      this.cart.add(pending.productId).subscribe({
        next: () => {
          this.loading.set(false);
          this.toast.show(`"${pending.productTitle || 'Timbre'}" adicionado ao seu carrinho!`, 'success');
          this.router.navigateByUrl(this.redirectUrl());
        },
        error: err => {
          this.loading.set(false);
          this.toast.show(humanizeHttpError(err, 'Não foi possível adicionar ao carrinho.'), 'error');
          this.router.navigateByUrl(this.redirectUrl());
        }
      });
      return;
    }

    if (pending?.type === 'toggle-wishlist') {
      this.wishlist.toggle(pending.productId).subscribe({
        next: () => {
          this.loading.set(false);
          this.toast.show('Salvo nos seus favoritos!', 'success');
          this.router.navigateByUrl(this.redirectUrl());
        },
        error: () => {
          this.loading.set(false);
          this.router.navigateByUrl(this.redirectUrl());
        }
      });
      return;
    }

    this.loading.set(false);
    this.toast.show(`Bem-vindo(a), ${this.auth.user()?.fullName}!`, 'success');
    this.router.navigateByUrl(this.redirectUrl());
  }
}

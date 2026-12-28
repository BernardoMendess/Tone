import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { CreatorDashboard, CreatorProfileDto, ProductCard } from '../../core/models';
import { humanizeHttpError } from '../../core/utils/http-error.util';
import { CreatorApplicationFormComponent } from './creator-application-form.component';
import { CreatorFinanceTabComponent } from './creator-finance-tab.component';
import { CreatorProductsTabComponent } from './creator-products-tab.component';
import { CreatorBundlesTabComponent } from './creator-bundles-tab.component';
import { CreatorProfileTabComponent } from './creator-profile-tab.component';

@Component({
  selector: 'app-creator-studio-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    CreatorApplicationFormComponent,
    CreatorFinanceTabComponent,
    CreatorProductsTabComponent,
    CreatorBundlesTabComponent,
    CreatorProfileTabComponent
  ],
  template: `
    <div class="container">
      <div class="page-header studio-head">
        <div>
          <h1>Estúdio do Criador</h1>
          <p>Publique timbres, lance atualizações gratuitas para seus compradores, monte pacotes e acompanhe seus ganhos.</p>
        </div>
        @if (profile()?.status === 'APPROVED') {
          <a [routerLink]="['/creators', profile()!.slug]" class="btn btn-outline btn-sm">
            Ver minha página pública ↗
          </a>
        }
      </div>

      @if (loading()) {
        <div class="kpi-grid">
          @for (s of [1,2,3,4]; track s) {
            <div class="skeleton card sk-kpi"></div>
          }
        </div>
        <div class="skeleton card sk-main"></div>
      } @else if (!profile() || profile()?.status === 'REJECTED') {
        <app-creator-application-form
          [rejectedReason]="profile()?.status === 'REJECTED' ? (profile()?.rejectionReason ?? null) : null"
          (applied)="profile.set($event)"
        ></app-creator-application-form>
      } @else if (profile()?.status === 'PENDING') {
        <section class="card pad narrow center">
          <span class="badge badge-warning">Cadastro em análise</span>
          <h2>Recebemos sua solicitação, {{ profile()?.displayName }}!</h2>
          <p class="muted-p">
            Nossa equipe está revisando seu perfil e equipamentos. Assim que for aprovado, você receberá uma notificação e poderá publicar seus timbres por aqui.
          </p>
          <div class="btn-row center-row">
            <button type="button" class="btn btn-outline" (click)="loadStudio()">Verificar status agora</button>
            <a routerLink="/" class="btn btn-primary">Explorar catálogo</a>
          </div>
        </section>
      } @else if (profile()?.status === 'SUSPENDED') {
        <section class="card pad narrow center">
          <span class="badge badge-danger">Conta de criador suspensa</span>
          <h2>Seu perfil está temporariamente pausado</h2>
          <p class="muted-p">
            {{ profile()?.rejectionReason || 'Entre em contato com nossa equipe de curadoria para regularizar seu cadastro.' }}
          </p>
          <div class="btn-row center-row">
            <a routerLink="/" class="btn btn-primary">Voltar ao catálogo</a>
          </div>
        </section>
      } @else {
        <div class="tabs-bar">
          <button type="button" class="tab-btn" [class.active]="tab() === 'finance'" (click)="tab.set('finance')">
            Financeiro & Saques
          </button>
          <button type="button" class="tab-btn" [class.active]="tab() === 'products'" (click)="tab.set('products')">
            Meus Timbres ({{ myProducts().length }})
          </button>
          <button type="button" class="tab-btn" [class.active]="tab() === 'bundles'" (click)="tab.set('bundles')">
            Criar Pacote
          </button>
          <button type="button" class="tab-btn" [class.active]="tab() === 'profile'" (click)="tab.set('profile')">
            Perfil & PIX
          </button>
        </div>

        @if (tab() === 'finance') {
          @if (dashboardError(); as err) {
            <div class="empty-state error-state">
              <h3>Não foi possível carregar o painel financeiro</h3>
              <p>{{ err }}</p>
              <button type="button" class="btn btn-primary" (click)="loadApprovedData()">Tentar novamente</button>
            </div>
          } @else {
            <app-creator-finance-tab
              [dashboard]="dashboard()"
              [registeredPixKey]="profile()?.pixKey ?? null"
              (payoutCompleted)="loadApprovedData()"
            ></app-creator-finance-tab>
          }
        }

        @if (tab() === 'products') {
          <app-creator-products-tab
            [products]="myProducts()"
            [startInWizard]="startWizardOnProducts()"
            (wizardClosed)="startWizardOnProducts.set(false)"
            (productsChanged)="refreshProducts()"
          ></app-creator-products-tab>
        }

        @if (tab() === 'bundles') {
          <app-creator-bundles-tab
            [products]="myProducts()"
            (bundleCreated)="onBundleCreated()"
            (goPublishProduct)="openPublishWizard()"
          ></app-creator-bundles-tab>
        }

        @if (tab() === 'profile') {
          <app-creator-profile-tab
            [profile]="profile()"
            (profileUpdated)="profile.set($event)"
          ></app-creator-profile-tab>
        }
      }
    </div>
  `,
  styles: [`
    .studio-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px;
    }
    .sk-kpi { height: 96px; }
    .sk-main { height: 260px; margin-top: 18px; }
    .narrow { max-width: 720px; }
    .center { text-align: center; margin: 0 auto; h2 { margin: 12px 0 8px; font-size: 20px; } }
    .center-row { justify-content: center; }
    .muted-p { color: var(--ink-muted); font-size: 14px; margin: 0 0 20px; line-height: 1.55; }
  `]
})
export class CreatorStudioPage implements OnInit {
  private readonly api = inject(ApiService);

  readonly loading = signal(true);
  readonly tab = signal<'finance' | 'products' | 'bundles' | 'profile'>('finance');
  readonly startWizardOnProducts = signal(false);
  readonly dashboardError = signal<string | null>(null);
  readonly profile = signal<CreatorProfileDto | null>(null);
  readonly dashboard = signal<CreatorDashboard | null>(null);
  readonly myProducts = signal<ProductCard[]>([]);

  ngOnInit(): void {
    this.loadStudio();
  }

  loadStudio(): void {
    this.loading.set(true);
    this.api.getMyCreatorProfile().subscribe({
      next: prof => {
        this.profile.set(prof);
        if (prof.status === 'APPROVED') {
          this.loadApprovedData();
        } else {
          this.loading.set(false);
        }
      },
      error: () => {
        this.profile.set(null);
        this.loading.set(false);
      }
    });
  }

  loadApprovedData(): void {
    this.dashboardError.set(null);
    this.api.getCreatorDashboard().subscribe({
      next: d => {
        this.dashboard.set(d);
        this.loading.set(false);
      },
      error: err => {
        this.dashboardError.set(humanizeHttpError(err, 'Não foi possível carregar seus dados financeiros.'));
        this.loading.set(false);
      }
    });
    this.refreshProducts();
  }

  openPublishWizard(): void {
    this.startWizardOnProducts.set(true);
    this.tab.set('products');
  }

  refreshProducts(): void {
    this.api.getCreatorProducts().subscribe({
      next: page => this.myProducts.set(page.content),
      error: () => {}
    });
  }

  onBundleCreated(): void {
    this.refreshProducts();
    this.tab.set('products');
  }
}

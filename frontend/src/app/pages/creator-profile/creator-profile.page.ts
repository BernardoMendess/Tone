import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/services/api.service';
import { PublicCreatorProfile } from '../../core/models';
import { ToneCardComponent } from '../../shared/components/tone-card.component';
import { humanizeHttpError } from '../../core/utils/http-error.util';

@Component({
  selector: 'app-creator-profile-page',
  standalone: true,
  imports: [CommonModule, RouterLink, ToneCardComponent],
  template: `
    <div class="container creator-wrap">
      <nav class="breadcrumb" aria-label="Caminho de navegação">
        <a routerLink="/">Catálogo</a>
        <span aria-hidden="true">/</span>
        <span class="current" aria-current="page">{{ profile()?.displayName || 'Criador' }}</span>
      </nav>

      @if (loading()) {
        <div class="skeleton card sk-hero"></div>
        <div class="tone-grid-3 mt-20">
          @for (s of [1,2,3]; track s) {
            <div class="skeleton card sk-card"></div>
          }
        </div>
      } @else if (errorMsg()) {
        <div class="empty-state error-state">
          <h3>Não foi possível carregar este criador</h3>
          <p>{{ errorMsg() }}</p>
          <a routerLink="/" class="btn btn-primary">Voltar ao catálogo</a>
        </div>
      } @else {
        @if (profile(); as c) {
        <section class="profile-hero card">
          @if (c.avatarUrl && !avatarFailed()) {
            <img [src]="c.avatarUrl" [alt]="c.displayName" class="avatar-img" referrerpolicy="no-referrer" (error)="avatarFailed.set(true)"/>
          } @else {
            <div class="avatar">{{ initials(c.displayName) }}</div>
          }

          <div class="info">
            <div class="top-row">
              <h1>{{ c.displayName }}</h1>
              <span class="badge badge-success">Criador Verificado</span>
            </div>
            @if (c.bio) {
              <p class="bio">{{ c.bio }}</p>
            }
            @if (c.mainGear) {
              <div class="gear mono">Equipamento principal: {{ c.mainGear }}</div>
            }
            <div class="links">
              @if (c.youtubeUrl) { <a [href]="c.youtubeUrl" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">YouTube ↗</a> }
              @if (c.instagramUrl) { <a [href]="c.instagramUrl" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Instagram ↗</a> }
              @if (c.websiteUrl) { <a [href]="c.websiteUrl" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Website ↗</a> }
            </div>
          </div>

          <div class="stats mono">
            <div><strong>{{ c.totalProducts }}</strong><span>Timbres</span></div>
            <div><strong>{{ c.totalSales }}</strong><span>Vendas</span></div>
            <div><strong>{{ c.averageRating > 0 ? (c.averageRating | number:'1.1-1') : '—' }}</strong><span>Nota ★</span></div>
          </div>
        </section>

        <h2 class="section-title">Timbres publicados ({{ c.products.length }})</h2>

        @if (c.products.length === 0) {
          <div class="empty-state">
            <h3>Nenhum timbre publicado ainda</h3>
            <p>{{ c.displayName }} ainda está preparando os primeiros lançamentos para o catálogo.</p>
            <a routerLink="/" class="btn btn-outline">Explorar outros criadores</a>
          </div>
        } @else {
          <div class="tone-grid-3">
            @for (p of c.products; track p.id) {
              <app-tone-card [product]="p" [siblingProducts]="c.products"></app-tone-card>
            }
          </div>
        }
      } @else {
        <div class="empty-state">
          <h3>Criador não encontrado</h3>
          <p>Este perfil pode ter mudado de endereço ou não estar mais disponível.</p>
          <a routerLink="/" class="btn btn-primary">Voltar ao catálogo</a>
        </div>
        }
      }
    </div>
  `,
  styles: [`
    .creator-wrap { padding-top: 20px; }
    .sk-hero { height: 170px; }
    .sk-card { height: 290px; }
    .mt-20 { margin-top: 20px; }
    .profile-hero {
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      @media (min-width: 820px) {
        flex-direction: row;
        align-items: flex-start;
      }
    }
    .avatar, .avatar-img {
      width: 72px;
      height: 72px;
      border-radius: 14px;
      flex-shrink: 0;
    }
    .avatar-img {
      object-fit: cover;
      border: 1px solid var(--border);
    }
    .avatar {
      background: var(--bg-dark);
      color: #fff;
      font-family: var(--font-mono);
      font-size: 22px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .info { flex: 1; }
    .top-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; h1 { margin: 0; font-size: 24px; } }
    .bio { margin: 8px 0 10px; color: var(--ink-secondary); max-width: 680px; line-height: 1.55; }
    .gear { font-size: 12px; color: var(--ink-muted); margin-bottom: 12px; }
    .links { display: flex; flex-wrap: wrap; gap: 8px; }
    .stats {
      display: flex;
      justify-content: space-around;
      gap: 20px;
      padding: 14px 18px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      div { text-align: center; }
      strong { display: block; font-size: 18px; }
      span { font-size: 11px; color: var(--ink-muted); text-transform: uppercase; }
    }
    .section-title { margin: 26px 0 14px; font-size: 18px; font-weight: 600; }
  `]
})
export class CreatorProfilePage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly profile = signal<PublicCreatorProfile | null>(null);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly avatarFailed = signal(false);

  ngOnInit(): void {
    this.route.paramMap.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(params => {
      const slug = params.get('slug');
      if (!slug) return;
      this.loading.set(true);
      this.errorMsg.set(null);
      this.avatarFailed.set(false);
      this.api.getPublicCreator(slug).subscribe({
        next: data => {
          this.profile.set(data);
          this.loading.set(false);
        },
        error: err => {
          this.profile.set(null);
          this.loading.set(false);
          if (err?.status !== 404) {
            this.errorMsg.set(humanizeHttpError(err, 'Erro ao carregar perfil do criador.'));
          }
        }
      });
    });
  }

  initials(name: string): string {
    return name.split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
  }
}

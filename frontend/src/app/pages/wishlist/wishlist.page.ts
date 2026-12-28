import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { WishlistService } from '../../core/services/wishlist.service';
import { CartService } from '../../core/services/cart.service';
import { ToastService } from '../../core/services/toast.service';
import { ToneCardComponent } from '../../shared/components/tone-card.component';

@Component({
  selector: 'app-wishlist-page',
  standalone: true,
  imports: [CommonModule, RouterLink, ToneCardComponent],
  template: `
    <div class="container">
      <div class="page-header wish-head">
        <div>
          <h1>Meus Favoritos</h1>
          <p>Compare as demonstrações dos timbres que você salvou e leve para o carrinho quando estiver pronto.</p>
        </div>
        @if (wishlist.items().length > 0) {
          <button type="button" class="btn btn-primary btn-sm" [disabled]="addingAll()" (click)="addAllToCart()">
            {{ addingAll() ? 'Adicionando...' : 'Levar todos ao carrinho' }}
          </button>
        }
      </div>

      @if (!wishlist.initialized() && wishlist.loading()) {
        <div class="tone-grid-3">
          @for (s of [1,2,3]; track s) {
            <div class="skeleton card sk-card"></div>
          }
        </div>
      } @else if (wishlist.items().length === 0) {
        <div class="empty-state">
          <h3>Você ainda não salvou nenhum favorito</h3>
          <p>Toque no ícone de coração nos cartões do catálogo para montar sua seleção e comparar timbres com calma.</p>
          <a routerLink="/" class="btn btn-primary">Explorar catálogo</a>
        </div>
      } @else {
        <div class="tone-grid-3">
          @for (p of wishlist.items(); track p.id) {
            <app-tone-card [product]="p" [siblingProducts]="wishlist.items()"></app-tone-card>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .wish-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px;
    }
    .sk-card { height: 290px; }
  `]
})
export class WishlistPage implements OnInit {
  readonly wishlist = inject(WishlistService);
  private readonly cart = inject(CartService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly addingAll = signal(false);

  ngOnInit(): void {
    this.wishlist.refresh();
  }

  addAllToCart(): void {
    if (this.addingAll()) return;
    const toAdd = this.wishlist.items().filter(p => !this.cart.productIds().has(p.id));
    if (toAdd.length === 0) {
      this.router.navigate(['/checkout']);
      return;
    }
    this.addingAll.set(true);
    forkJoin(toAdd.map(p => this.cart.add(p.id).pipe(catchError(() => of(null))))).subscribe(() => {
      this.addingAll.set(false);
      this.toast.show(`${toAdd.length} ${toAdd.length === 1 ? 'timbre adicionado' : 'timbres adicionados'} ao carrinho!`, 'success');
      this.router.navigate(['/checkout']);
    });
  }
}

import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { ProductCard } from '../models';

@Injectable({ providedIn: 'root' })
export class WishlistService {
  private readonly http = inject(HttpClient);
  private readonly _items = signal<ProductCard[]>([]);
  private readonly _loading = signal(false);
  private readonly _initialized = signal(false);

  readonly items = this._items.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly initialized = this._initialized.asReadonly();
  readonly ids = computed(() => new Set(this._items().map(i => i.id)));

  refresh(): void {
    this._loading.set(true);
    this.http.get<ProductCard[]>('/api/wishlist').subscribe({
      next: list => {
        this._items.set(list);
        this._loading.set(false);
        this._initialized.set(true);
      },
      error: () => {
        this._loading.set(false);
        this._initialized.set(true);
      }
    });
  }

  toggle(productId: string): Observable<{ wishlisted: boolean }> {
    return this.http.post<{ wishlisted: boolean }>(`/api/wishlist/${productId}/toggle`, {}).pipe(
      tap(() => this.refresh())
    );
  }

  reset(): void {
    this._items.set([]);
    this._loading.set(false);
    this._initialized.set(false);
  }
}

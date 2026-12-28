import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { CartDto } from '../models';

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly http = inject(HttpClient);
  private readonly _cart = signal<CartDto>({ items: [], count: 0, subtotal: 0, takeRatePercent: 15 });
  private readonly _loading = signal(false);
  private readonly _initialized = signal(false);

  readonly cart = this._cart.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly initialized = this._initialized.asReadonly();
  readonly count = computed(() => this._cart().count);
  readonly subtotal = computed(() => this._cart().subtotal);
  readonly productIds = computed(() => new Set(this._cart().items.map(i => i.productId)));

  refresh(): void {
    this._loading.set(true);
    this.http.get<CartDto>('/api/cart').subscribe({
      next: c => {
        this._cart.set(c);
        this._loading.set(false);
        this._initialized.set(true);
      },
      error: () => {
        this._loading.set(false);
        this._initialized.set(true);
      }
    });
  }

  add(productId: string): Observable<CartDto> {
    return this.http.post<CartDto>(`/api/cart/${productId}`, {}).pipe(
      tap(c => {
        this._cart.set(c);
        this._initialized.set(true);
      })
    );
  }

  remove(productId: string): Observable<CartDto> {
    return this.http.delete<CartDto>(`/api/cart/${productId}`).pipe(
      tap(c => this._cart.set(c))
    );
  }

  clear(): Observable<CartDto> {
    return this.http.delete<CartDto>('/api/cart').pipe(
      tap(c => this._cart.set(c))
    );
  }

  reset(): void {
    this._cart.set({ items: [], count: 0, subtotal: 0, takeRatePercent: 15 });
    this._loading.set(false);
    this._initialized.set(false);
  }
}

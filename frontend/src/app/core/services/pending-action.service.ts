import { Injectable } from '@angular/core';

export interface PendingUserAction {
  type: 'add-to-cart' | 'buy-now' | 'toggle-wishlist';
  productId: string;
  productTitle?: string;
}

const STORAGE_KEY = 'tone_pending_action';

@Injectable({ providedIn: 'root' })
export class PendingActionService {
  set(action: PendingUserAction): void {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(action));
    } catch {
      // ignore storage restrictions
    }
  }

  consume(): PendingUserAction | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(STORAGE_KEY);
      return JSON.parse(raw) as PendingUserAction;
    } catch {
      return null;
    }
  }

  peek(): PendingUserAction | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as PendingUserAction) : null;
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

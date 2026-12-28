import {
  CreatorStatus,
  LibraryItem,
  OrderStatus,
  PaymentMethod,
  PayoutStatus,
  ProductCard,
  ProductType
} from '../models';
import { AudioTrack } from '../services/audio-player.service';

export const PRODUCT_TYPE_SHORT_LABELS: Record<ProductType, string> = {
  PATCH: 'Preset',
  CAPTURE: 'Captura',
  IR: 'IR',
  BUNDLE: 'Pacote'
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Aguardando pagamento',
  PAID: 'Pago',
  FAILED: 'Pagamento falhou',
  EXPIRED: 'PIX expirado',
  CANCELLED: 'Cancelado',
  REFUNDED: 'Reembolsado'
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: 'PIX',
  CREDIT_CARD: 'Cartão de Crédito'
};

export const CREATOR_STATUS_LABELS: Record<CreatorStatus, string> = {
  PENDING: 'Em análise',
  APPROVED: 'Aprovado',
  REJECTED: 'Recusado',
  SUSPENDED: 'Suspenso'
};

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  PROCESSING: 'Processando',
  COMPLETED: 'Concluído',
  FAILED: 'Falhou'
};

export function orderStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'PAID':
      return 'badge-success';
    case 'PENDING_PAYMENT':
      return 'badge-warning';
    case 'REFUNDED':
      return 'badge-accent';
    case 'FAILED':
    case 'EXPIRED':
    case 'CANCELLED':
      return 'badge-danger';
    default:
      return '';
  }
}

export function creatorStatusBadgeClass(status: CreatorStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'badge-success';
    case 'PENDING':
      return 'badge-warning';
    case 'REJECTED':
    case 'SUSPENDED':
      return 'badge-danger';
    default:
      return '';
  }
}

export function payoutStatusBadgeClass(status: PayoutStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'badge-success';
    case 'PROCESSING':
      return 'badge-warning';
    case 'FAILED':
      return 'badge-danger';
    default:
      return '';
  }
}

export function productTypeLabel(rawType: string): string {
  const key = rawType as ProductType;
  return PRODUCT_TYPE_SHORT_LABELS[key] ?? rawType;
}

export function productToAudioTrack(p: ProductCard): AudioTrack | null {
  if (!p.demoAudioUrl) return null;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    creatorName: p.creator.displayName,
    creatorSlug: p.creator.slug,
    targetGear: p.targetGear,
    sourceGear: p.sourceGear,
    price: p.price,
    demoAudioUrl: p.demoAudioUrl,
    loudnessLufs: p.demoLoudnessLufs,
    bitrateKbps: p.demoBitrateKbps
  };
}

export function libraryItemToAudioTrack(item: LibraryItem): AudioTrack | null {
  if (!item.demoAudioUrl) return null;
  return {
    id: item.productId,
    slug: item.slug,
    title: item.title,
    creatorName: item.creatorName,
    creatorSlug: item.creatorSlug,
    targetGear: item.targetGear,
    sourceGear: item.sourceGear,
    demoAudioUrl: item.demoAudioUrl
  };
}

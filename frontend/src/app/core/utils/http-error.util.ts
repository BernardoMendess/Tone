import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, FormGroup } from '@angular/forms';

const FIELD_LABELS: Record<string, string> = {
  fullName: 'Nome completo',
  email: 'E-mail',
  password: 'Senha',
  displayName: 'Nome do estúdio',
  slug: 'Link do perfil',
  bio: 'Biografia',
  mainGear: 'Equipamento principal',
  pixKey: 'Chave PIX',
  portfolioDemoUrl: 'Link de demonstração',
  youtubeUrl: 'Link do YouTube',
  instagramUrl: 'Link do Instagram',
  websiteUrl: 'Website',
  title: 'Nome do timbre',
  description: 'Descrição',
  price: 'Preço',
  promotionalPrice: 'Preço promocional',
  productType: 'Tipo de produto',
  genre: 'Gênero musical',
  targetGear: 'Equipamento de destino',
  sourceGear: 'Amplificador de origem',
  pickupType: 'Captação',
  tags: 'Tags',
  videoUrl: 'Vídeo do YouTube',
  version: 'Versão',
  versionNumber: 'Número da versão',
  includedProductIds: 'Timbres incluídos',
  amount: 'Valor do saque',
  takeRatePercent: 'Taxa da plataforma',
  rating: 'Nota',
  comment: 'Comentário'
};

interface ApiErrorBody {
  message?: string;
  detail?: string;
  details?: Record<string, string>;
  traceId?: string;
}

function translateConstraintMessage(raw: string): string {
  if (!raw) return 'Valor inválido.';
  const sizeMatch = raw.match(/size must be between (\d+) and (\d+)/i);
  if (sizeMatch) {
    return `Deve ter entre ${sizeMatch[1]} e ${sizeMatch[2]} caracteres.`;
  }
  if (/must not be blank|must not be empty|must not be null/i.test(raw)) {
    return 'Campo obrigatório.';
  }
  if (/well-formed email/i.test(raw)) {
    return 'Informe um e-mail válido.';
  }
  if (/greater than or equal to ([\d.]+)/i.test(raw)) {
    const m = raw.match(/greater than or equal to ([\d.]+)/i);
    return `Valor mínimo permitido: ${m?.[1]}.`;
  }
  if (/less than or equal to ([\d.]+)/i.test(raw)) {
    const m = raw.match(/less than or equal to ([\d.]+)/i);
    return `Valor máximo permitido: ${m?.[1]}.`;
  }
  return raw;
}

export function extractServerFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof HttpErrorResponse)) return {};
  const body = err.error as ApiErrorBody | null;
  if (!body?.details || typeof body.details !== 'object') return {};

  const out: Record<string, string> = {};
  for (const [key, msg] of Object.entries(body.details)) {
    const cleanKey = key.includes('.') ? key.split('.').pop()! : key;
    out[cleanKey] = translateConstraintMessage(String(msg));
  }
  return out;
}

export function applyServerFieldErrors(form: FormGroup, err: unknown): Record<string, string> {
  const fieldErrors = extractServerFieldErrors(err);
  for (const [field, message] of Object.entries(fieldErrors)) {
    const ctrl: AbstractControl | null = form.get(field);
    if (ctrl) {
      ctrl.setErrors({ ...(ctrl.errors ?? {}), server: message });
      ctrl.markAsTouched();
    }
  }
  return fieldErrors;
}

export function humanizeHttpError(err: unknown, fallback = 'Não foi possível concluir a operação. Tente novamente.'): string {
  if (!(err instanceof HttpErrorResponse)) {
    return fallback;
  }

  if (err.status === 0) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
  }

  const body = (typeof err.error === 'object' && err.error !== null) ? (err.error as ApiErrorBody) : null;
  const fieldErrors = extractServerFieldErrors(err);
  const fieldEntries = Object.entries(fieldErrors);

  if (fieldEntries.length === 1) {
    const [field, msg] = fieldEntries[0];
    const label = FIELD_LABELS[field] ?? field;
    return `${label}: ${msg}`;
  }
  if (fieldEntries.length > 1) {
    const labels = fieldEntries.slice(0, 3).map(([f]) => FIELD_LABELS[f] ?? f).join(', ');
    return `Revise os campos destacados antes de continuar (${labels}).`;
  }

  const serverMsg = body?.message || body?.detail;

  switch (err.status) {
    case 400:
      return serverMsg && serverMsg !== 'Dados inválidos na requisição.'
        ? serverMsg
        : 'Alguns dados informados estão inválidos. Revise os campos e tente novamente.';
    case 401:
      return serverMsg || 'Sua sessão expirou. Faça login novamente para continuar.';
    case 403:
      return serverMsg || 'Você não tem permissão para realizar esta ação.';
    case 404:
      return serverMsg || 'O item solicitado não foi encontrado.';
    case 409:
      return serverMsg || 'Esta operação entrou em conflito com um registro existente. Atualize a página e tente novamente.';
    case 413:
      return serverMsg || 'O arquivo enviado excede o limite de tamanho permitido.';
    case 429:
      return 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.';
    default:
      if (err.status >= 500) {
        return body?.traceId
          ? `Tivemos uma instabilidade temporária. Tente novamente em instantes (ref: ${body.traceId.slice(0, 8)}).`
          : 'Tivemos uma instabilidade temporária no servidor. Tente novamente em instantes.';
      }
      return serverMsg || fallback;
  }
}

export function getControlErrorMessage(control: AbstractControl | null, customMessages?: Record<string, string>): string | null {
  if (!control || !control.errors || (!control.touched && !control.dirty)) {
    return null;
  }
  const errors = control.errors;
  if (errors['server']) return String(errors['server']);
  if (customMessages) {
    for (const key of Object.keys(errors)) {
      if (customMessages[key]) return customMessages[key];
    }
  }
  if (errors['required']) return 'Este campo é obrigatório.';
  if (errors['email']) return 'Informe um endereço de e-mail válido.';
  if (errors['minlength']) return `Digite pelo menos ${errors['minlength'].requiredLength} caracteres.`;
  if (errors['maxlength']) return `Limite máximo de ${errors['maxlength'].requiredLength} caracteres.`;
  if (errors['min']) return `Valor mínimo permitido: ${errors['min'].min}.`;
  if (errors['max']) return `Valor máximo permitido: ${errors['max'].max}.`;
  if (errors['pattern']) return 'Formato inválido.';
  if (errors['pixKey']) return String(errors['pixKey']);
  if (errors['youtubeUrl']) return 'Use um link válido do YouTube (https://youtube.com/... ou https://youtu.be/...).';
  if (errors['httpsUrl']) return 'O link precisa começar com https://';
  if (errors['instagramUrl']) return 'Use um link válido do Instagram (https://instagram.com/...).';
  return 'Valor inválido.';
}

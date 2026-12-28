import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

export type PixKeyKind = 'CPF' | 'CNPJ' | 'PHONE' | 'EMAIL' | 'EVP';

const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,180}\.[a-zA-Z]{2,}$/;
const EVP_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function calcMod11(digits: string, weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const rem = sum % 11;
  return rem < 2 ? 0 : 11 - rem;
}

export function isValidCpf(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const d1 = calcMod11(digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcMod11(digits, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(digits[9]) && d2 === Number(digits[10]);
}

export function isValidCnpj(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const d1 = calcMod11(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcMod11(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(digits[12]) && d2 === Number(digits[13]);
}

export function detectPixKeyKind(value: string): PixKeyKind {
  const trimmed = (value || '').trim();
  if (!trimmed) return 'EMAIL';
  if (trimmed.includes('@')) return 'EMAIL';
  if (EVP_RE.test(trimmed)) return 'EVP';
  if (trimmed.startsWith('+55') || trimmed.startsWith('(')) return 'PHONE';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 14) return 'CNPJ';
  if (digits.length === 11) return 'CPF';
  return 'EMAIL';
}

export function formatPixKeyDisplay(raw: string, kind: PixKeyKind): string {
  const value = raw || '';
  if (kind === 'CPF') {
    const d = value.replace(/\D/g, '').slice(0, 11);
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  if (kind === 'CNPJ') {
    const d = value.replace(/\D/g, '').slice(0, 14);
    return d
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  }
  if (kind === 'PHONE') {
    let d = value.replace(/\D/g, '');
    if (d.startsWith('55') && d.length > 11) {
      d = d.slice(2);
    }
    d = d.slice(0, 11);
    if (d.length <= 2) return d ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  return value.trim();
}

/**
 * Converte a chave exibida com máscara para o formato exato esperado pelo PixKeyValidator do backend.
 */
export function normalizePixKeyForApi(raw: string, kind: PixKeyKind): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (kind === 'CPF') return trimmed.replace(/\D/g, '').slice(0, 11);
  if (kind === 'CNPJ') return trimmed.replace(/\D/g, '').slice(0, 14);
  if (kind === 'PHONE') {
    let d = trimmed.replace(/\D/g, '');
    if (d.startsWith('55') && d.length > 11) {
      d = d.slice(2);
    }
    d = d.slice(0, 11);
    return d ? `+55${d}` : '';
  }
  return trimmed;
}

export function validatePixKeyValue(normalized: string, kind: PixKeyKind): string | null {
  if (!normalized) return null;
  switch (kind) {
    case 'CPF':
      return isValidCpf(normalized) ? null : 'Informe um CPF válido com 11 dígitos.';
    case 'CNPJ':
      return isValidCnpj(normalized) ? null : 'Informe um CNPJ válido com 14 dígitos.';
    case 'PHONE':
      return /^\+55\d{10,11}$/.test(normalized) ? null : 'Informe DDD + número (ex.: (11) 99999-9999).';
    case 'EMAIL':
      return EMAIL_RE.test(normalized) ? null : 'Informe um e-mail válido cadastrado no PIX.';
    case 'EVP':
      return EVP_RE.test(normalized) ? null : 'Formato de chave aleatória inválido (UUID).';
  }
}

export function pixKeyValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const val = String(control.value || '').trim();
    if (!val) return null;
    if (/^\d{11}$/.test(val)) {
      return isValidCpf(val) ? null : { pixKey: 'CPF inválido. Confira os dígitos informados.' };
    }
    if (/^\d{14}$/.test(val)) {
      return isValidCnpj(val) ? null : { pixKey: 'CNPJ inválido. Confira os dígitos informados.' };
    }
    if (EMAIL_RE.test(val) || /^\+55\d{10,11}$/.test(val) || EVP_RE.test(val)) {
      return null;
    }
    return { pixKey: 'Chave PIX inválida. Confira o formato selecionado.' };
  };
}

export function httpsUrlValidator(allowedHosts?: string[]): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const raw = String(control.value || '').trim();
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:') {
        return { httpsUrl: true };
      }
      if (allowedHosts && allowedHosts.length > 0) {
        const host = parsed.hostname.toLowerCase();
        if (!allowedHosts.includes(host)) {
          if (allowedHosts.some(h => h.includes('youtube'))) return { youtubeUrl: true };
          if (allowedHosts.some(h => h.includes('instagram'))) return { instagramUrl: true };
          return { httpsUrl: true };
        }
      }
      return null;
    } catch {
      if (allowedHosts?.some(h => h.includes('youtube'))) return { youtubeUrl: true };
      if (allowedHosts?.some(h => h.includes('instagram'))) return { instagramUrl: true };
      return { httpsUrl: true };
    }
  };
}

export function formatCurrencyInput(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!isFinite(num)) return '0,00';
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function parseCurrencyInput(raw: string): number {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return 0;
  return Number(digits) / 100;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function suggestNextVersions(currentVersion: string): { patch: string; minor: string } {
  const match = (currentVersion || '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return { patch: '1.0.1', minor: '1.1.0' };
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  return {
    patch: `${major}.${minor}.${patch + 1}`,
    minor: `${major}.${minor + 1}.0`
  };
}

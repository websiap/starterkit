import { checkBrandSeed } from '../../src/features/infaqlink/brand';
import type { SiteConfig } from './types';

const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const ACCOUNT_ID_RE = /^[a-f0-9]{32}$/;

export function validateSiteName(name: string): string | null {
  const t = typeof name === 'string' ? name.trim() : '';
  if (!t) return 'Nama site tidak boleh kosong.';
  if (!SLUG_RE.test(t)) return 'Nama site hanya boleh huruf kecil, angka, dan strip (maks 63, tidak diawali/diakhiri strip).';
  return null;
}

export function validateWorkerName(name: string): string | null {
  const t = typeof name === 'string' ? name.trim() : '';
  if (!t) return 'Nama worker tidak boleh kosong.';
  if (!SLUG_RE.test(t)) return 'Nama worker hanya boleh huruf kecil, angka, dan strip (maks 63, tidak diawali/diakhiri strip).';
  return null;
}

export function validateDomain(domain: string): string | null {
  const t = typeof domain === 'string' ? domain.trim().toLowerCase() : '';
  if (!t) return 'Domain tidak boleh kosong.';
  if (t.length > 253) return 'Domain maksimal 253 karakter.';
  const labels = t.split('.');
  if (labels.length < 2) return 'Domain minimal dua bagian (misal: infaq.example.com).';
  for (const label of labels) if (!SLUG_RE.test(label)) return `Bagian domain "${label}" tidak valid.`;
  return null;
}

export function validateAccountId(id: string): string | null {
  const t = typeof id === 'string' ? id.trim() : '';
  if (!t) return 'Account ID tidak boleh kosong.';
  if (!ACCOUNT_ID_RE.test(t)) return 'Account ID Cloudflare harus 32 karakter hex.';
  return null;
}

export function validateInstansi(instansi: string): string | null {
  const t = typeof instansi === 'string' ? instansi.trim() : '';
  if (!t) return 'Nama instansi tidak boleh kosong.';
  if (t.length > 100) return 'Nama instansi maksimal 100 karakter.';
  if (/[\x00-\x1F\x7F]/.test(t)) return 'Nama instansi tidak boleh mengandung karakter kontrol.';
  return null;
}

export function validateDomainZone(domain: string, zone: string): boolean {
  const d = domain.trim().toLowerCase();
  const z = zone.trim().toLowerCase();
  return d === z || d.endsWith(`.${z}`);
}

/** Buang komentar // dan /* *\/ dari JSONC tanpa menyentuh isi string. */
export function stripJsonComments(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!;
    const n = input[i + 1];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && n === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      if (i < input.length) out += input[i];
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += c;
  }
  return out;
}

export function validateSiteConfig(input: unknown): SiteConfig | string {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Konfigurasi site harus berupa JSON object.';
  const o = input as Record<string, unknown>;

  if (typeof o.worker !== 'string') return 'Field "worker" wajib diisi.';
  const workerErr = validateWorkerName(o.worker);
  if (workerErr) return workerErr;

  if (typeof o.instansi !== 'string') return 'Field "instansi" wajib diisi.';
  const instansiErr = validateInstansi(o.instansi);
  if (instansiErr) return instansiErr;

  const result: SiteConfig = { worker: o.worker.trim().toLowerCase(), instansi: o.instansi.trim() };

  if (o.domain !== undefined) {
    if (typeof o.domain !== 'string') return 'Field "domain" harus berupa teks.';
    const err = validateDomain(o.domain);
    if (err) return err;
    result.domain = o.domain.trim().toLowerCase();
  }
  if (o.account_id !== undefined) {
    if (typeof o.account_id !== 'string') return 'Field "account_id" harus berupa teks.';
    const err = validateAccountId(o.account_id);
    if (err) return err;
    result.account_id = o.account_id.trim();
  }
  if (o.brand !== undefined) {
    try {
      result.brand = checkBrandSeed(o.brand);
    } catch (err) {
      return `Field "brand" tidak valid: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return result;
}

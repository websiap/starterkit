import { type Brand, type BrandSeed, DEFAULT_BRAND, LEGACY_BRAND, checkBrand, decodeLogo } from './brand';
import { decryptSecret, encryptSecret } from '@/features/settings/crypto';
import { type Sql, UserError, now } from './sql';

export function getSetting(sql: Sql, k: string): string | null {
  return sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', `infaq.${k}`).toArray()[0]?.value ?? null;
}

export function putSetting(sql: Sql, k: string, v: string) {
  sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", `infaq.${k}`, v);
}

// ---------- Gate settings ----------

export interface GateSettings {
  presets: number[];
  minAmount: number;
  qrisExpiryMinutes: number;
  popExpiryMinutes: number;
}

export const DEFAULT_GATE: GateSettings = { presets: [5000, 10000, 25000, 100000], minAmount: 5000, qrisExpiryMinutes: 10, popExpiryMinutes: 60 };

export function gateSettings(sql: Sql): GateSettings {
  const raw = getSetting(sql, 'gate');
  if (!raw) return DEFAULT_GATE;
  try {
    return checkGate({ ...DEFAULT_GATE, ...JSON.parse(raw) });
  } catch {
    return DEFAULT_GATE;
  }
}

export function checkGate(g: unknown): GateSettings {
  if (!g || typeof g !== 'object' || Array.isArray(g)) throw new UserError('Format pengaturan tidak valid.');
  const x = g as Partial<GateSettings>;
  const int = (n: unknown) => typeof n === 'number' && Number.isInteger(n);
  if (!Array.isArray(x.presets) || x.presets.length < 1 || x.presets.length > 6 || !x.presets.every((p) => int(p) && p >= 1000))
    throw new UserError('Nominal pilihan harus 1–6 angka bulat, masing-masing minimal Rp1.000.');
  if (!int(x.minAmount) || x.minAmount! < 1000) throw new UserError('Infaq minimum harus minimal Rp1.000.');
  if (x.presets.some((p) => p < x.minAmount!)) throw new UserError('Nominal pilihan tidak boleh di bawah infaq minimum.');
  if (!int(x.qrisExpiryMinutes) || x.qrisExpiryMinutes! < 5 || x.qrisExpiryMinutes! > 60)
    throw new UserError('Masa berlaku QRIS harus 5–60 menit.');
  if (!int(x.popExpiryMinutes) || x.popExpiryMinutes! < 10 || x.popExpiryMinutes! > 1440)
    throw new UserError('Masa berlaku POP harus 10–1440 menit.');
  return {
    presets: [...x.presets].sort((a, b) => a - b),
    minAmount: x.minAmount!,
    qrisExpiryMinutes: x.qrisExpiryMinutes!,
    popExpiryMinutes: x.popExpiryMinutes!,
  };
}

// ---------- Brand ----------

/** Database yang sudah dipakai sebelum 0.1.1 (ditandai migrasi infaqlink_0003_brand_base) tetap memakai bawaan lama. */
export const legacyBrand = (sql: Sql): boolean => getSetting(sql, 'brand_base') === 'legacy';

/** Urutan prioritas: tersimpan di DB > `seed` (variabel BRAND dari site) > bawaan. */
export function brandSettings(sql: Sql, seed: BrandSeed = {}): Brand {
  const base = { ...(legacyBrand(sql) ? LEGACY_BRAND : DEFAULT_BRAND), ...seed };
  const raw = getSetting(sql, 'brand');
  if (!raw) return base;
  try {
    return { ...base, ...JSON.parse(raw) };
  } catch {
    return base;
  }
}

/** Menyimpan teks dan warna; versi logo tetap. */
export function saveBrand(sql: Sql, input: unknown, seed: BrandSeed = {}): Brand {
  const brand = checkBrand(input, brandSettings(sql, seed));
  putSetting(sql, 'brand', JSON.stringify(brand));
  return brand;
}

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

export function brandLogo(sql: Sql): { bytes: Uint8Array; mime: string } | null {
  const raw = getSetting(sql, 'brand_logo');
  if (!raw) return null;
  const { b64: data, mime } = JSON.parse(raw) as { b64: string; mime: string };
  return { bytes: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), mime };
}

/** Simpan logo baru (data URL PNG) dan naikkan versinya agar cache browser terganti. */
export function saveBrandLogo(sql: Sql, dataUrl: unknown, seed: BrandSeed = {}, at = now()): Brand {
  const bytes = decodeLogo(dataUrl);
  putSetting(sql, 'brand_logo', JSON.stringify({ mime: 'image/png', b64: b64(bytes) }));
  const brand = { ...brandSettings(sql, seed), logoVersion: at };
  putSetting(sql, 'brand', JSON.stringify(brand));
  return brand;
}

/** Kembali ke logo bawaan. */
export function clearBrandLogo(sql: Sql, seed: BrandSeed = {}): Brand {
  sql.exec('DELETE FROM settings WHERE key = ?', 'infaq.brand_logo');
  const brand = { ...brandSettings(sql, seed), logoVersion: null };
  putSetting(sql, 'brand', JSON.stringify(brand));
  return brand;
}

// ---------- Duitku credentials ----------

export type DuitkuMode = 'production' | 'sandbox';

interface StoredDuitku {
  merchantCode: string;
  mode: DuitkuMode;
  paymentMethod: string;
  apiKeyEnc: string;
  apiKeyLast4: string;
  /** The key replaced last, still accepted for webhooks until `prevUntil`. */
  prevApiKeyEnc?: string;
  prevUntil?: number;
  updatedAt: number;
}

export interface DuitkuConfig {
  merchantCode: string;
  mode: DuitkuMode;
  paymentMethod: string;
  apiKey: string;
  /** Keys accepted when verifying webhook signatures: current first, then the previous one during its grace period. */
  webhookKeys: string[];
  baseUrl: string;
  popApiBaseUrl: string;
  popScriptUrl: string;
}

/** What the admin page may see: never the key itself. */
export interface DuitkuPublic {
  configured: boolean;
  merchantCode: string;
  mode: DuitkuMode;
  paymentMethod: string;
  apiKeyLast4: string;
  updatedAt: number | null;
  source: 'database' | 'env' | 'none';
}

export const KEY_GRACE_MS = 24 * 60 * 60 * 1000;

export const DUITKU_URLS: Record<DuitkuMode, { baseUrl: string; popApiBaseUrl: string; popScriptUrl: string }> = {
  production: {
    baseUrl: 'https://passport.duitku.com',
    popApiBaseUrl: 'https://api-prod.duitku.com',
    popScriptUrl: 'https://app-prod.duitku.com/lib/js/duitku.js',
  },
  sandbox: {
    baseUrl: 'https://sandbox.duitku.com',
    popApiBaseUrl: 'https://api-sandbox.duitku.com',
    popScriptUrl: 'https://app-sandbox.duitku.com/lib/js/duitku.js',
  },
};

/** Optional env fallback, used until an admin saves credentials (first deploy). */
export interface DuitkuEnv {
  DUITKU_MERCHANT_CODE?: string;
  DUITKU_API_KEY?: string;
  DUITKU_MODE?: string;
  DUITKU_PAYMENT_METHOD?: string;
  SETTINGS_KEY?: string;
}

function stored(sql: Sql): StoredDuitku | null {
  const raw = getSetting(sql, 'duitku');
  return raw ? (JSON.parse(raw) as StoredDuitku) : null;
}

export function duitkuPublic(sql: Sql, env: DuitkuEnv): DuitkuPublic {
  const s = stored(sql);
  if (s) return { configured: true, merchantCode: s.merchantCode, mode: s.mode, paymentMethod: s.paymentMethod, apiKeyLast4: s.apiKeyLast4, updatedAt: s.updatedAt, source: 'database' };
  if (env.DUITKU_MERCHANT_CODE && env.DUITKU_API_KEY)
    return {
      configured: true,
      merchantCode: env.DUITKU_MERCHANT_CODE,
      mode: env.DUITKU_MODE === 'sandbox' ? 'sandbox' : 'production',
      paymentMethod: env.DUITKU_PAYMENT_METHOD || 'SP',
      apiKeyLast4: env.DUITKU_API_KEY.slice(-4),
      updatedAt: null,
      source: 'env',
    };
  return { configured: false, merchantCode: '', mode: 'production', paymentMethod: 'SP', apiKeyLast4: '', updatedAt: null, source: 'none' };
}

export async function duitkuConfig(sql: Sql, env: DuitkuEnv, at = now()): Promise<DuitkuConfig | null> {
  const s = stored(sql);
  if (s) {
    if (!env.SETTINGS_KEY) throw new Error('SETTINGS_KEY belum dipasang, kredensial Duitku tidak bisa dibaca.');
    const apiKey = await decryptSecret(env.SETTINGS_KEY, 'infaq.duitku.apiKey', s.apiKeyEnc);
    const webhookKeys = [apiKey];
    if (s.prevApiKeyEnc && (s.prevUntil ?? 0) > at) webhookKeys.push(await decryptSecret(env.SETTINGS_KEY, 'infaq.duitku.apiKey', s.prevApiKeyEnc));
    return { merchantCode: s.merchantCode, mode: s.mode, paymentMethod: s.paymentMethod, apiKey, webhookKeys, ...DUITKU_URLS[s.mode] };
  }
  if (env.DUITKU_MERCHANT_CODE && env.DUITKU_API_KEY) {
    const mode: DuitkuMode = env.DUITKU_MODE === 'sandbox' ? 'sandbox' : 'production';
    return {
      merchantCode: env.DUITKU_MERCHANT_CODE,
      mode,
      paymentMethod: env.DUITKU_PAYMENT_METHOD || 'SP',
      apiKey: env.DUITKU_API_KEY,
      webhookKeys: [env.DUITKU_API_KEY],
      ...DUITKU_URLS[mode],
    };
  }
  return null;
}

export interface DuitkuInput {
  merchantCode: string;
  mode: DuitkuMode;
  paymentMethod: string;
  /** Empty keeps the stored key (changing only merchant code or mode). */
  apiKey: string;
}

export function checkDuitkuInput(x: unknown): DuitkuInput {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new UserError('Format kredensial tidak valid.');
  const i = x as Partial<DuitkuInput>;
  const merchantCode = typeof i.merchantCode === 'string' ? i.merchantCode.trim() : '';
  const apiKey = typeof i.apiKey === 'string' ? i.apiKey.trim() : '';
  const paymentMethod = typeof i.paymentMethod === 'string' && i.paymentMethod.trim() ? i.paymentMethod.trim().toUpperCase() : 'SP';
  if (!/^[A-Z0-9]{3,20}$/i.test(merchantCode)) throw new UserError('Merchant code tidak valid.');
  if (i.mode !== 'production' && i.mode !== 'sandbox') throw new UserError('Pilih mode produksi atau sandbox.');
  if (apiKey && !/^[A-Za-z0-9]{16,128}$/.test(apiKey)) throw new UserError('API key tidak valid.');
  if (!/^[A-Z0-9]{2,4}$/.test(paymentMethod)) throw new UserError('Kode metode pembayaran tidak valid.');
  return { merchantCode, mode: i.mode, paymentMethod, apiKey };
}

/** Saves credentials encrypted. When the key changes, the old one stays valid for webhooks for 24 hours. */
export async function saveDuitku(sql: Sql, env: DuitkuEnv, input: DuitkuInput, at = now()) {
  if (!env.SETTINGS_KEY) throw new UserError('SETTINGS_KEY belum dipasang di Worker. Hubungi pengembang.');
  const cur = stored(sql);
  const envKey = !cur && env.DUITKU_API_KEY ? env.DUITKU_API_KEY : null;
  if (!input.apiKey && !cur && !envKey) throw new UserError('Isi API key.');
  const curKey = cur ? await decryptSecret(env.SETTINGS_KEY, 'infaq.duitku.apiKey', cur.apiKeyEnc) : envKey;
  const newKey = input.apiKey || curKey!;
  const changed = curKey !== null && newKey !== curKey;
  const next: StoredDuitku = {
    merchantCode: input.merchantCode,
    mode: input.mode,
    paymentMethod: input.paymentMethod,
    apiKeyEnc: await encryptSecret(env.SETTINGS_KEY, 'infaq.duitku.apiKey', newKey),
    apiKeyLast4: newKey.slice(-4),
    updatedAt: at,
  };
  if (changed) {
    next.prevApiKeyEnc = await encryptSecret(env.SETTINGS_KEY, 'infaq.duitku.apiKey', curKey!);
    next.prevUntil = at + KEY_GRACE_MS;
  } else if (cur?.prevApiKeyEnc && (cur.prevUntil ?? 0) > at) {
    next.prevApiKeyEnc = cur.prevApiKeyEnc;
    next.prevUntil = cur.prevUntil!;
  }
  putSetting(sql, 'duitku', JSON.stringify(next));
  return { keyChanged: changed };
}

// Brand dipakai server dan Client Component, jadi file ini murni: tanpa DO, tanpa SQL.
import { UserError } from './sql';

export interface Brand {
  /** Wordmark dua warna: "dakwah" (warna primer) + ".id" (warna teks). */
  nameMain: string;
  nameAccent: string;
  tagline: string;
  /** Nama produk di judul tab, mis. "Status pembayaran · Infaq Dakwah". */
  productName: string;
  /** Judul beranda: "<productName> - <headline>". */
  headline: string;
  description: string;
  /** Tujuan donasi dalam kalimat: "Dukung <cause>, lanjut ke konten". */
  cause: string;
  /** Tujuan gate bila tidak ada parameter ?link. Kosong = daftar materi di situs ini (/links). */
  homeUrl: string;
  /** Email yang dikirim ke Duitku untuk cara bayar selain QRIS. Kosong = cara bayar itu belum bisa dipakai. */
  donorEmail: string;
  /** Hex "#rrggbb"; null = warna bawaan di styles.css. */
  primary: string | null;
  cta: string | null;
  /** null = logo bawaan (lihat ASSETS). */
  logoVersion: number | null;
}

export interface ResolvedBrand extends Brand {
  /** nameMain + nameAccent */
  name: string;
  logoUrl: string;
  /** Ikon bawaan untuk browser (/favicon.ico) dan layar utama HP (/apple-touch-icon.png); tidak ikut logo. */
  faviconUrl: string;
  touchIconUrl: string;
}

/** Brand untuk halaman publik: tanpa email. */
export type PublicBrand = Omit<ResolvedBrand, 'donorEmail'>;

/** Bawaan instalasi baru: netral, tanpa alamat atau email milik siapa pun. */
export const DEFAULT_BRAND: Brand = {
  nameMain: 'Infaq',
  nameAccent: '',
  tagline: '',
  productName: 'Infaq Online',
  headline: 'Mari Berinfaq',
  description: 'Halaman infaq online. Pilih nominal, lalu bayar lewat QRIS atau cara lain.',
  cause: 'kebaikan',
  homeUrl: '',
  donorEmail: '',
  primary: null,
  cta: null,
  logoVersion: null,
};

/**
 * Bawaan versi 0.1.0. Tetap menjadi dasar brand di database yang sudah dipakai sebelum 0.1.1 (migrasi
 * infaqlink_0003_brand_base), supaya situs yang sudah berjalan tidak berubah. Jangan diubah.
 */
export const LEGACY_BRAND: Brand = {
  nameMain: 'dakwah',
  nameAccent: '.id',
  tagline: 'Berbagi Kebaikan',
  productName: 'Infaq Dakwah',
  headline: 'Mari Bersedekah untuk Mendukung Dakwah',
  description: 'Platform donasi online untuk mendukung program dakwah Islam. Bersedekah dengan mudah melalui QR code dan transfer bank. Sedekah tidak akan mengurangi harta.',
  cause: 'dakwah',
  homeUrl: 'https://www.dakwah.id',
  donorEmail: 'donatur@infaq.id',
  primary: null,
  cta: null,
  logoVersion: null,
};

const NEUTRAL_ICON = '/infaq-icon.png';
const ASSETS = {
  neutral: { logo: NEUTRAL_ICON, favicon: NEUTRAL_ICON, touchIcon: NEUTRAL_ICON },
  legacy: { logo: '/infaqlink-logo.png', favicon: '/dakwah-favicon.ico', touchIcon: '/dakwah-touch-icon.png' },
};

export const defaultLogoUrl = (legacy: boolean) => ASSETS[legacy ? 'legacy' : 'neutral'].logo;

export function resolveBrand(b: Brand, legacy = false): ResolvedBrand {
  const assets = ASSETS[legacy ? 'legacy' : 'neutral'];
  return {
    ...b,
    name: b.nameMain + b.nameAccent,
    logoUrl: b.logoVersion ? `/api/brand/logo?v=${b.logoVersion}` : assets.logo,
    faviconUrl: assets.favicon,
    touchIconUrl: assets.touchIcon,
  };
}

export function publicBrand({ donorEmail: _, ...brand }: ResolvedBrand): PublicBrand {
  return brand;
}

export type BrandTodo = 'name' | 'homeUrl' | 'donorEmail';

/**
 * Yang masih harus diisi admin sebelum situs dibagikan. Nama dan tautan dakwah.id hanya disebut selama email lamanya
 * juga masih dipakai: situs dakwah.id sendiri memakai nama itu dengan sengaja.
 */
export function brandTodo(b: Brand): BrandTodo[] {
  const same = (k: 'nameMain' | 'nameAccent' | 'homeUrl' | 'donorEmail', of: Brand) => b[k] === of[k];
  const legacyEmail = same('donorEmail', LEGACY_BRAND);
  const named = (of: Brand) => same('nameMain', of) && same('nameAccent', of);
  const todo: BrandTodo[] = [];
  if (named(DEFAULT_BRAND) || (legacyEmail && named(LEGACY_BRAND))) todo.push('name');
  if (legacyEmail && same('homeUrl', LEGACY_BRAND)) todo.push('homeUrl');
  if (legacyEmail || !b.donorEmail) todo.push('donorEmail');
  return todo;
}

export const pageTitle = (b: Pick<Brand, 'productName' | 'headline'>) => `${b.productName} - ${b.headline}`;

// ---------- Warna ----------

type Hsl = [number, number, number];

/** Token bawaan styles.css; dipakai untuk mengenali "tidak dikustomisasi". */
const DEFAULT_PRIMARY: Hsl = [214, 69, 37];
const DEFAULT_CTA: Hsl = [92, 77, 40];

export function hexToHsl(hex: string): Hsl {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [Math.round((h * 60 + 360) % 360), Math.round(s * 100), Math.round(l * 100)];
}

export function hslToHex([h, s, l]: Hsl): string {
  const sat = s / 100, lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export const DEFAULT_PRIMARY_HEX = hslToHex(DEFAULT_PRIMARY);
export const DEFAULT_CTA_HEX = hslToHex(DEFAULT_CTA);

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

const hsl = ([h, s, l]: Hsl) => `${h} ${s}% ${l}%`;
const onColor = (hex: string) => (luminance(hex) > 0.4 ? '217 27% 17%' : '0 0% 100%');

/**
 * CSS yang menimpa token warna di styles.css. Kosong bila tidak ada warna kustom,
 * sehingga tampilan bawaan tidak berubah. Nilai berasal dari hex tervalidasi, bukan teks bebas.
 */
export function brandCss(b: Pick<Brand, 'primary' | 'cta'>): string {
  const out: string[] = [];
  if (b.primary) {
    const [h, s, l] = hexToHsl(b.primary);
    const p = hsl([h, s, l]);
    out.push(
      `--primary:${p}`,
      `--primary-foreground:${onColor(b.primary)}`,
      `--primary-deep:${hsl([h, s, Math.max(l - 8, 0)])}`,
      `--secondary:${hsl([h, Math.min(s, 45), 97])}`,
      `--muted:${hsl([h, Math.min(s, 45), 97])}`,
      `--accent:${hsl([h, Math.min(s, 45), 97])}`,
      `--secondary-foreground:${p}`,
      `--accent-foreground:${p}`,
      `--ring:${p}`,
      `--shadow-soft:0 1px 3px hsl(${p} / 0.08), 0 1px 2px hsl(${p} / 0.06)`,
      `--shadow-card:0 4px 16px hsl(${p} / 0.12)`,
      `--shadow-focus:0 0 0 3px hsl(${p} / 0.35)`,
    );
  }
  if (b.cta) {
    const [h, s, l] = hexToHsl(b.cta);
    out.push(
      `--cta:${hsl([h, s, l])}`,
      `--cta-foreground:${onColor(b.cta)}`,
      `--cta-deep:${hsl([h, s, Math.max(l - 7, 0)])}`,
      `--shadow-button:0 2px 8px hsl(${hsl([h, s, l])} / 0.25)`,
    );
  }
  return out.length ? `:root:not(.dark){${out.join(';')}}` : '';
}

// ---------- Validasi ----------


const CONTROL = /[\x00-\x1F\x7F]/;
const HEX = /^#[0-9a-f]{6}$/i;

function text(x: unknown, label: string, min: number, max: number): string {
  const v = typeof x === 'string' ? x.trim() : '';
  if (v.length < min) throw new UserError(`${label} wajib diisi.`);
  if (v.length > max) throw new UserError(`${label} maksimal ${max} karakter.`);
  if (CONTROL.test(v)) throw new UserError(`${label} tidak boleh mengandung karakter kontrol.`);
  return v;
}

function color(x: unknown, label: string, def: string): string | null {
  const v = typeof x === 'string' ? x.trim().toLowerCase() : '';
  if (!v) return null;
  if (!HEX.test(v)) throw new UserError(`${label} harus berupa kode warna seperti #1d4e8f.`);
  return v === def ? null : v;
}

/** Validasi isian brand dari admin. Versi logo tidak dari input; dipertahankan dari `current`. */
export function checkBrand(x: unknown, current: Brand = DEFAULT_BRAND): Brand {
  const i = (x ?? {}) as Record<string, unknown>;
  const homeUrl = text(i.homeUrl, 'Tautan beranda', 0, 200);
  if (homeUrl) {
    let url: URL;
    try { url = new URL(homeUrl); } catch { throw new UserError('Tautan beranda harus URL lengkap, mis. https://www.contoh.id.'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UserError('Tautan beranda harus diawali http:// atau https://.');
  }
  const donorEmail = text(i.donorEmail, 'Email donor', 0, 100);
  if (donorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(donorEmail)) throw new UserError('Email donor tidak valid.');
  return {
    nameMain: text(i.nameMain, 'Nama', 1, 30),
    nameAccent: i.nameAccent === '' || i.nameAccent == null ? '' : text(i.nameAccent, 'Akhiran nama', 0, 15),
    tagline: i.tagline === '' || i.tagline == null ? '' : text(i.tagline, 'Tagline', 0, 60),
    productName: text(i.productName, 'Nama produk', 1, 40),
    headline: text(i.headline, 'Judul beranda', 1, 100),
    description: text(i.description, 'Deskripsi', 1, 300),
    cause: text(i.cause, 'Tujuan', 1, 40),
    homeUrl,
    donorEmail,
    primary: color(i.primary, 'Warna utama', DEFAULT_PRIMARY_HEX),
    cta: color(i.cta, 'Warna tombol', DEFAULT_CTA_HEX),
    logoVersion: current.logoVersion,
  };
}

// ---------- Brand awal per site (variabel BRAND di Worker) ----------

/** Isian brand dari sites/<nama>.jsonc; kunci yang tidak diisi memakai bawaan. */
export type BrandSeed = Partial<Omit<Brand, 'logoVersion'>>;

const SEED_KEYS = Object.keys(DEFAULT_BRAND).filter((k) => k !== 'logoVersion');

/** Validasi penuh (digabung dengan bawaan), tapi hanya kunci yang diberikan yang dikembalikan. */
export function checkBrandSeed(x: unknown): BrandSeed {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new UserError('"brand" harus berupa object.');
  const given = x as Record<string, unknown>;
  for (const k of Object.keys(given)) if (!SEED_KEYS.includes(k)) throw new UserError(`Field brand "${k}" tidak dikenal.`);
  const full = checkBrand({ ...DEFAULT_BRAND, ...given });
  return Object.fromEntries(Object.keys(given).map((k) => [k, full[k as keyof Brand]])) as BrandSeed;
}

/** Baca variabel BRAND (JSON). Rusak berarti diabaikan, bukan menjatuhkan semua halaman. */
export function parseBrandSeed(raw: string | undefined): BrandSeed {
  if (!raw) return {};
  try { return checkBrandSeed(JSON.parse(raw)); } catch { return {}; }
}

// ---------- Logo ----------

export const MAX_LOGO_BYTES = 300 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Terima data URL PNG saja (klien selalu menyusutkan ke PNG), cek ukuran dan magic bytes. */
export function decodeLogo(dataUrl: unknown): Uint8Array {
  const m = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) throw new UserError('Logo harus berupa gambar PNG.');
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0)); } catch { throw new UserError('Logo rusak.'); }
  if (bytes.length > MAX_LOGO_BYTES) throw new UserError('Logo terlalu besar (maksimal 300 KB).');
  if (!PNG_MAGIC.every((b, k) => bytes[k] === b)) throw new UserError('File bukan PNG yang valid.');
  return bytes;
}

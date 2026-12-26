import { describe, expect } from 'vitest';
import { sqlTest as test } from './testing-sql';
import { DEFAULT_BRAND, DEFAULT_CTA_HEX, DEFAULT_PRIMARY_HEX, LEGACY_BRAND, brandCss, checkBrand, checkBrandSeed, decodeLogo, parseBrandSeed, hexToHsl, hslToHex, pageTitle, resolveBrand } from '@/features/infaqlink/brand';
import * as s from '@/features/infaqlink/config';

const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3));

describe('warna', () => {
  test('hex <-> hsl bulat-balik untuk warna bawaan', () => {
    expect(hexToHsl(DEFAULT_PRIMARY_HEX)).toEqual([214, 69, 37]);
    expect(hexToHsl(DEFAULT_CTA_HEX)).toEqual([92, 77, 40]);
    expect(hslToHex([0, 0, 100])).toBe('#ffffff');
  });
  test('tanpa warna kustom tidak ada CSS tambahan (tampilan bawaan utuh)', () => {
    expect(brandCss(DEFAULT_BRAND)).toBe('');
  });
  test('warna kustom menimpa token, dan tidak menyentuh mode gelap', () => {
    const css = brandCss({ primary: '#8b1d2c', cta: null });
    expect(css.startsWith(':root:not(.dark){')).toBe(true);
    expect(css).toContain('--primary:');
    expect(css).not.toContain('--cta:');
  });
  test('teks di atas warna terang jadi gelap', () => {
    expect(brandCss({ primary: '#ffe08a', cta: null })).toContain('--primary-foreground:217 27% 17%');
    expect(brandCss({ primary: '#1d4e8f', cta: null })).toContain('--primary-foreground:0 0% 100%');
  });
});

describe('checkBrand', () => {
  const ok = { ...DEFAULT_BRAND };
  test('nilai bawaan lolos dan tidak berubah', () => {
    expect(checkBrand(ok)).toEqual(DEFAULT_BRAND);
    expect(checkBrand(LEGACY_BRAND)).toEqual(LEGACY_BRAND);
  });
  test('warna sama dengan bawaan disimpan sebagai null', () => {
    expect(checkBrand({ ...ok, primary: DEFAULT_PRIMARY_HEX.toUpperCase(), cta: DEFAULT_CTA_HEX })).toMatchObject({ primary: null, cta: null });
    expect(checkBrand({ ...ok, primary: '#8B1D2C' }).primary).toBe('#8b1d2c');
  });
  test('menolak input buruk', () => {
    expect(() => checkBrand({ ...ok, nameMain: '' })).toThrow();
    expect(() => checkBrand({ ...ok, primary: 'red' })).toThrow();
    expect(() => checkBrand({ ...ok, homeUrl: 'javascript:alert(1)' })).toThrow();
    expect(() => checkBrand({ ...ok, homeUrl: 'bukan url' })).toThrow();
    expect(() => checkBrand({ ...ok, donorEmail: 'x' })).toThrow();
    expect(() => checkBrand({ ...ok, tagline: 'a\nb' })).toThrow();
  });
  test('tagline dan akhiran nama boleh kosong', () => {
    expect(checkBrand({ ...ok, tagline: '', nameAccent: '' })).toMatchObject({ tagline: '', nameAccent: '' });
  });
  test('versi logo tidak bisa dipalsukan lewat input', () => {
    expect(checkBrand({ ...ok, logoVersion: 99 }, { ...DEFAULT_BRAND, logoVersion: 5 }).logoVersion).toBe(5);
  });
});

describe('resolveBrand', () => {
  test('nama, judul, dan url logo', () => {
    expect(resolveBrand(DEFAULT_BRAND)).toMatchObject({ name: 'Infaq', logoUrl: '/infaq-icon.png' });
    expect(resolveBrand(LEGACY_BRAND, true)).toMatchObject({ name: 'dakwah.id', logoUrl: '/infaqlink-logo.png' });
    expect(resolveBrand({ ...DEFAULT_BRAND, logoVersion: 7 }).logoUrl).toBe('/api/brand/logo?v=7');
    expect(pageTitle(DEFAULT_BRAND)).toBe('Infaq Online - Mari Berinfaq');
    expect(pageTitle(LEGACY_BRAND)).toBe('Infaq Dakwah - Mari Bersedekah untuk Mendukung Dakwah');
  });
});

describe('logo', () => {
  test('hanya PNG sungguhan', () => {
    expect(decodeLogo(PNG).length).toBe(11);
    expect(() => decodeLogo('data:image/svg+xml;base64,PHN2Zz4=')).toThrow();
    expect(() => decodeLogo('data:image/png;base64,' + btoa('bukan png'))).toThrow();
    expect(() => decodeLogo(42)).toThrow();
  });
  test('ukuran dibatasi', () => {
    const big = new Uint8Array(300 * 1024 + 1); big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() => decodeLogo('data:image/png;base64,' + btoa(Array.from(big, b => String.fromCharCode(b)).join('')))).toThrow('besar');
  });
});

describe('penyimpanan brand', () => {
  test('default bila kosong, tersimpan setelah save, merge dengan default', (sql) => {
    expect(s.brandSettings(sql)).toEqual(DEFAULT_BRAND);
    s.saveBrand(sql, { ...DEFAULT_BRAND, nameMain: 'infaq', nameAccent: '.contoh' });
    expect(s.brandSettings(sql)).toMatchObject({ nameMain: 'infaq', nameAccent: '.contoh' });
    s.putSetting(sql, 'brand', JSON.stringify({ nameMain: 'x' }));
    expect(s.brandSettings(sql)).toMatchObject({ nameMain: 'x', tagline: DEFAULT_BRAND.tagline });
  });
  test('rusak -> default', (sql) => {
    s.putSetting(sql, 'brand', '{bukan json');
    expect(s.brandSettings(sql)).toEqual(DEFAULT_BRAND);
  });
  test('logo: simpan menaikkan versi, save teks tidak mengubahnya, reset menghapus', (sql) => {
    expect(s.brandLogo(sql)).toBeNull();
    s.saveBrandLogo(sql, PNG, {}, 1234);
    expect(s.brandSettings(sql).logoVersion).toBe(1234);
    expect(s.brandLogo(sql)).toMatchObject({ mime: 'image/png' });
    expect(s.brandLogo(sql)!.bytes.length).toBe(11);
    s.saveBrand(sql, { ...DEFAULT_BRAND, tagline: 'Baru' });
    expect(s.brandSettings(sql)).toMatchObject({ tagline: 'Baru', logoVersion: 1234 });
    s.clearBrandLogo(sql);
    expect(s.brandLogo(sql)).toBeNull();
    expect(s.brandSettings(sql).logoVersion).toBeNull();
  });
});

describe('brand awal per site', () => {
  const seed = { nameMain: 'Al-Huda', nameAccent: '', cause: 'pendidikan', homeUrl: 'https://alhuda.sch.id', primary: '#8b1d2c' };
  test('hanya kunci yang diberikan yang dikembalikan, tervalidasi', () => {
    expect(checkBrandSeed(seed)).toEqual(seed);
    expect(checkBrandSeed({ primary: DEFAULT_PRIMARY_HEX })).toEqual({ primary: null });
    expect(() => checkBrandSeed({ nameMain: '' })).toThrow();
    expect(() => checkBrandSeed({ primary: 'merah' })).toThrow();
    expect(() => checkBrandSeed({ logoVersion: 1 })).toThrow('tidak dikenal');
    expect(() => checkBrandSeed({ warna: 'x' })).toThrow('tidak dikenal');
    expect(() => checkBrandSeed([])).toThrow();
  });
  test('parseBrandSeed: rusak atau kosong diabaikan', () => {
    expect(parseBrandSeed(undefined)).toEqual({});
    expect(parseBrandSeed('{bukan json')).toEqual({});
    expect(parseBrandSeed('{"nameMain":""}')).toEqual({});
    expect(parseBrandSeed(JSON.stringify(seed))).toEqual(seed);
  });
  test('prioritas: tersimpan > seed > bawaan', (sql) => {
    expect(s.brandSettings(sql, seed)).toMatchObject({ nameMain: 'Al-Huda', cause: 'pendidikan', tagline: DEFAULT_BRAND.tagline });
    s.saveBrand(sql, { ...DEFAULT_BRAND, ...seed, nameMain: 'Diubah Admin' }, seed);
    expect(s.brandSettings(sql, seed)).toMatchObject({ nameMain: 'Diubah Admin', cause: 'pendidikan' });
    expect(s.brandSettings(sql)).toMatchObject({ nameMain: 'Diubah Admin' });
  });
  test('logo tidak menghapus seed', (sql) => {
    s.saveBrandLogo(sql, PNG, seed, 5);
    expect(s.brandSettings(sql, seed)).toMatchObject({ nameMain: 'Al-Huda', logoVersion: 5 });
    s.clearBrandLogo(sql, seed);
    expect(s.brandSettings(sql, seed)).toMatchObject({ nameMain: 'Al-Huda', logoVersion: null });
  });
});

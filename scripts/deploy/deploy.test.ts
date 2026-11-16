/// <reference types="bun" />
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateWranglerConfig, listSavedAccounts, listSites, readSiteConfig, readToken, writeSiteConfig, writeToken } from './config';
import { sanitizeError, generateSettingsKey } from './cloudflare';
import { stripJsonComments, validateDomain, validateSiteConfig, validateSiteName } from './validate';

const ACC = 'a'.repeat(32);
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'infaq-deploy-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('validate', () => {
  test('nama site dan domain', () => {
    expect(validateSiteName('dakwah-id')).toBeNull();
    expect(validateSiteName('../x')).not.toBeNull();
    expect(validateSiteName('-a')).not.toBeNull();
    expect(validateDomain('infaq.dakwah.id')).toBeNull();
    expect(validateDomain('localhost')).not.toBeNull();
  });
  test('config site: normalisasi dan penolakan', () => {
    expect(validateSiteConfig({ worker: ' infaq-a ', instansi: ' A ' })).toEqual({ worker: 'infaq-a', instansi: 'A' });
    expect(typeof validateSiteConfig({ worker: 'ok', instansi: 'x', account_id: 'pendek' })).toBe('string');
    expect(typeof validateSiteConfig({ instansi: 'x' })).toBe('string');
    expect(typeof validateSiteConfig({ worker: 'Infaq-A', instansi: 'x' })).toBe('string');
  });
  test('JSONC: komentar dibuang, URL dalam string utuh', () => {
    expect(JSON.parse(stripJsonComments('{ // c\n "u": "https://a.b/*x*/" /* z */ }'))).toEqual({ u: 'https://a.b/*x*/' });
  });
});

describe('config', () => {
  test('tulis lalu baca site, tidak menimpa file yang ada', () => {
    const f = path.join(dir, 'sites', 'a.jsonc');
    writeSiteConfig(f, { worker: 'infaq-a', instansi: 'Instansi A', domain: 'infaq.a.com', account_id: ACC });
    expect(readSiteConfig(f)).toEqual({ worker: 'infaq-a', instansi: 'Instansi A', domain: 'infaq.a.com', account_id: ACC });
    expect(() => writeSiteConfig(f, { worker: 'x', instansi: 'x' })).toThrow();
  });
  test('listSites menolak worker atau domain ganda', () => {
    const s = path.join(dir, 'sites');
    writeSiteConfig(path.join(s, 'a.jsonc'), { worker: 'w', instansi: 'A', domain: 'a.example.com' });
    writeSiteConfig(path.join(s, 'b.jsonc'), { worker: 'w', instansi: 'B' });
    expect(() => listSites(s)).toThrow(/worker/);
    fs.rmSync(path.join(s, 'b.jsonc'));
    writeSiteConfig(path.join(s, 'c.jsonc'), { worker: 'w2', instansi: 'C', domain: 'a.example.com' });
    expect(() => listSites(s)).toThrow(/Domain/);
  });
  test('token per akun, izin 600', () => {
    expect(readToken(dir, ACC)).toBeNull();
    writeToken(dir, ACC, ' tok-123 ');
    expect(readToken(dir, ACC)).toBe('tok-123');
    expect(listSavedAccounts(dir)).toEqual([{ accountId: ACC, token: 'tok-123' }]);
    expect(fs.statSync(path.join(dir, 'accounts', ACC, 'token')).mode & 0o777).toBe(0o600);
    expect(() => readToken(dir, '../..')).toThrow();
  });
  test('wrangler config: nama, route, akun, var; base tidak berubah', () => {
    const base = { name: 'infaq-dakwah', main: 'index.js', routes: [{ pattern: 'lama' }], vars: { X: '1' } };
    const out = generateWranglerConfig(base, { worker: 'infaq-a', instansi: 'A', domain: 'infaq.a.com', account_id: ACC });
    expect(out).toMatchObject({ name: 'infaq-a', main: 'index.js', account_id: ACC, routes: [{ pattern: 'infaq.a.com', custom_domain: true }], vars: { X: "1" } });
    expect(base.name).toBe('infaq-dakwah');
    expect(generateWranglerConfig(base, { worker: 'w', instansi: 'A' }).routes).toBeUndefined();
  });
});

describe('brand awal', () => {
  const brand = { nameMain: 'Al-Huda', nameAccent: '', cause: 'pendidikan', homeUrl: 'https://alhuda.sch.id' };
  test('config site menerima brand, menolak yang salah', () => {
    expect(validateSiteConfig({ worker: 'w', instansi: 'A', brand })).toMatchObject({ brand });
    expect(validateSiteConfig({ worker: 'w', instansi: 'A', brand: { primary: 'merah' } })).toMatch(/brand/);
    expect(validateSiteConfig({ worker: 'w', instansi: 'A', brand: { logoVersion: 1 } })).toMatch(/tidak dikenal/);
  });
  test('tulis lalu baca site dengan brand (string kosong tetap ada)', () => {
    const f = path.join(dir, 'sites', 'a.jsonc');
    writeSiteConfig(f, { worker: 'w', instansi: 'A', brand });
    expect(readSiteConfig(f).brand).toEqual(brand);
    expect(fs.readFileSync(f, 'utf-8')).toContain('"nameAccent": ""');
  });
  test('jadi variabel BRAND di wrangler; tanpa brand tidak ada variabelnya', () => {
    const withBrand = generateWranglerConfig({ vars: { BRAND: 'lama' } }, { worker: 'w', instansi: 'A', brand });
    expect(JSON.parse((withBrand.vars as { BRAND: string }).BRAND)).toEqual(brand);
    expect((generateWranglerConfig({ vars: { BRAND: 'lama' } }, { worker: 'w', instansi: 'A' }).vars as object)).toEqual({});
  });
});

describe('cloudflare', () => {
  test('sanitizeError menyamarkan token', () => {
    expect(sanitizeError(new Error('gagal Bearer abc.def-1 dan rahasia123'), 'rahasia123')).toBe('gagal Bearer [REDACTED] dan [REDACTED_TOKEN]');
  });
  test('SETTINGS_KEY = 32 byte hex for starter encryption', () => {
    expect(Buffer.from(generateSettingsKey(), 'hex').length).toBe(32);
  });
});

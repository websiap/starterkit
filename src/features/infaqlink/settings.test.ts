import { describe, expect } from 'vitest';
import { sqlTest as test } from './testing-sql';
import { md5 } from '@/features/infaqlink/crypto';
import { verifyCallbackSignature } from '@/features/infaqlink/duitku';
import * as s from '@/features/infaqlink/config';

const SETTINGS_KEY = '07'.repeat(32);
const input = (apiKey: string): s.DuitkuInput => ({ merchantCode: 'D21122', mode: 'production', paymentMethod: 'SP', apiKey });

describe('duitku credentials', () => {
  test('stored encrypted, never in plain text', async (sql) => {
    await s.saveDuitku(sql, { SETTINGS_KEY }, input('a'.repeat(32)));
    expect(s.getSetting(sql, 'duitku')).not.toContain('a'.repeat(32));
    expect(s.duitkuPublic(sql, {})).toMatchObject({ configured: true, apiKeyLast4: 'aaaa', source: 'database' });
    expect((await s.duitkuConfig(sql, { SETTINGS_KEY }))!.apiKey).toBe('a'.repeat(32));
  });

  test('refuses to save without SETTINGS_KEY', async (sql) => {
    await expect(s.saveDuitku(sql, {}, input('a'.repeat(32)))).rejects.toThrow('SETTINGS_KEY');
  });

  test('old key stays valid for webhooks for 24 hours', async (sql) => {
    const t0 = 1_000_000;
    await s.saveDuitku(sql, { SETTINGS_KEY }, input('a'.repeat(32)), t0);
    const r = await s.saveDuitku(sql, { SETTINGS_KEY }, input('b'.repeat(32)), t0 + 1);
    expect(r.keyChanged).toBe(true);
    expect((await s.duitkuConfig(sql, { SETTINGS_KEY }, t0 + 2))!.webhookKeys).toEqual(['b'.repeat(32), 'a'.repeat(32)]);
    expect((await s.duitkuConfig(sql, { SETTINGS_KEY }, t0 + s.KEY_GRACE_MS + 2))!.webhookKeys).toEqual(['b'.repeat(32)]);
  });

  test('empty key keeps the stored one', async (sql) => {
    await s.saveDuitku(sql, { SETTINGS_KEY }, input('a'.repeat(32)));
    const r = await s.saveDuitku(sql, { SETTINGS_KEY }, { ...input(''), mode: 'sandbox' });
    expect(r.keyChanged).toBe(false);
    const c = (await s.duitkuConfig(sql, { SETTINGS_KEY }))!;
    expect(c.apiKey).toBe('a'.repeat(32));
    expect(c.baseUrl).toBe('https://sandbox.duitku.com');
  });

  test('falls back to env until saved', async (sql) => {
    const env = { DUITKU_MERCHANT_CODE: 'D1', DUITKU_API_KEY: 'k'.repeat(32) };
    expect(s.duitkuPublic(sql, env).source).toBe('env');
    expect((await s.duitkuConfig(sql, env))!.apiKey).toBe('k'.repeat(32));
    expect(await s.duitkuConfig(sql, {})).toBeNull();
  });
});

describe('callback signature', () => {
  test('accepts current or previous key, rejects others and other merchants', async () => {
    const f = { merchantCode: 'D1', amount: '5000', merchantOrderId: 'TX1', signature: await md5('D15000TX1old') };
    expect(await verifyCallbackSignature(f, 'D1', ['new', 'old'])).toBe(true);
    expect(await verifyCallbackSignature(f, 'D1', ['new'])).toBe(false);
    expect(await verifyCallbackSignature(f, 'D2', ['old'])).toBe(false);
  });
});

describe('gate settings', () => {
  test('defaults match the legacy gate and input is validated', (sql) => {
    expect(s.gateSettings(sql)).toEqual(s.DEFAULT_GATE);
    expect(() => s.checkGate({ ...s.DEFAULT_GATE, presets: [2000] })).toThrow('minimum');
    expect(s.checkGate({ ...s.DEFAULT_GATE, presets: [10000, 5000] }).presets).toEqual([5000, 10000]);
  });
});

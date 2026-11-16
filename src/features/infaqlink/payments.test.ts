import { describe, expect } from 'vitest';
import { sqlTest as test } from './testing-sql';
import { createLink } from '@/features/infaqlink/links';
import * as pay from '@/features/infaqlink/payments';

function newTx(over: Partial<Omit<pay.NewTx, 'status'>> & { status?: pay.TxStatus } = {}): pay.NewTx {
  return {
    id: 'TX1',
    linkId: null,
    targetUrl: 'https://www.dakwah.id/a.pdf',
    amount: 5000,
    flow: 'qris',
    status: 'pending',
    reference: 'REF',
    paymentCode: 'SP',
    qrString: 'QR',
    createdAt: 1_000,
    expiresAt: 1_000 + 600_000,
    ipMasked: null,
    country: 'ID',
    city: 'Jakarta',
    region: null,
    ...over,
  } as pay.NewTx;
}

const cb = (over: Partial<pay.CallbackInput> = {}): pay.CallbackInput => ({
  merchantOrderId: 'TX1',
  amount: '5000',
  resultCode: '00',
  paymentCode: 'SP',
  raw: {},
  ...over,
});

describe('applyCallback', () => {
  test('marks paid, clears the QR, and logs', (sql) => {
    pay.insertTransaction(sql, newTx());
    expect(pay.applyCallback(sql, cb())).toEqual({ kind: 'updated', status: 'paid' });
    const t = pay.getTx(sql, 'TX1')!;
    expect(t.status).toBe('paid');
    expect(t.qr_string).toBe('');
    expect(t.paid_at).not.toBeNull();
    expect(pay.txEvents(sql, 'TX1').map((e) => e.status_to)).toEqual(['pending', 'paid']);
  });

  test('a repeated callback is ignored but recorded', (sql) => {
    pay.insertTransaction(sql, newTx());
    pay.applyCallback(sql, cb());
    expect(pay.applyCallback(sql, cb())).toEqual({ kind: 'ignored', status: 'paid' });
    expect(pay.txEvents(sql, 'TX1')).toHaveLength(3);
  });

  test('a failed callback never overrides paid', (sql) => {
    pay.insertTransaction(sql, newTx());
    pay.applyCallback(sql, cb());
    expect(pay.applyCallback(sql, cb({ resultCode: '01' })).kind).toBe('ignored');
    expect(pay.getTx(sql, 'TX1')!.status).toBe('paid');
  });

  test('rejects an amount that does not match', (sql) => {
    pay.insertTransaction(sql, newTx());
    expect(pay.applyCallback(sql, cb({ amount: '500' }))).toEqual({ kind: 'amount_mismatch', expected: 5000, got: '500' });
    expect(pay.getTx(sql, 'TX1')!.status).toBe('pending');
  });

  test('accepts a late payment after local expiry', (sql) => {
    pay.insertTransaction(sql, newTx());
    expect(pay.expireDue(sql, 2_000_000)).toEqual(['TX1']);
    expect(pay.applyCallback(sql, cb())).toEqual({ kind: 'updated', status: 'paid' });
  });

  test('unknown order is logged', (sql) => {
    expect(pay.applyCallback(sql, cb({ merchantOrderId: 'NOPE' })).kind).toBe('unknown_order');
    expect(pay.txEvents(sql, 'NOPE')).toHaveLength(1);
  });
});

describe('expiry', () => {
  test('expires only due pending payments and reports the next one', (sql) => {
    pay.insertTransaction(sql, newTx({ id: 'A', expiresAt: 100 }));
    pay.insertTransaction(sql, newTx({ id: 'B', expiresAt: 500 }));
    pay.insertTransaction(sql, newTx({ id: 'C', expiresAt: 50, status: 'paid', flow: 'voucher' }));
    expect(pay.nextExpiry(sql)).toBe(100);
    expect(pay.expireDue(sql, 200)).toEqual(['A']);
    expect(pay.nextExpiry(sql)).toBe(500);
    expect(pay.toPaymentStatus(pay.getTx(sql, 'A')).status).toBe('expired');
  });
});

describe('status payload', () => {
  test('keeps the legacy shape and WIB times', (sql) => {
    pay.insertTransaction(sql, newTx({ createdAt: Date.parse('2026-10-15T05:21:09Z'), expiresAt: Date.parse('2026-10-15T05:31:09Z') }));
    const s = pay.toPaymentStatus(pay.getTx(sql, 'TX1'));
    expect(s).toMatchObject({ id: 'TX1', status: 'pending', amount: '5000', datetime: '2026-10-15 12:21:09', expiresAt: '2026-10-15 12:31:09', qrString: 'QR', flow: 'qris' });
    expect(pay.toPaymentStatus(null)).toEqual({ status: 'not_found' });
  });

  test('order id keeps the legacy format', () => {
    expect(pay.newOrderId(Date.parse('2026-10-15T05:21:09Z'))).toMatch(/^20261015052109[A-Z0-9]{4}$/);
  });
});

describe('resolveLinkId', () => {
  test('prefers the short-link id, then an exact URL match', (sql) => {
    createLink(sql, { id: 'ABC', title: 'Khutbah', url: 'https://www.dakwah.id/a.pdf' });
    expect(pay.resolveLinkId(sql, 'ABC', 'x')).toBe('ABC');
    expect(pay.resolveLinkId(sql, 'NOPE', 'https://www.dakwah.id/a.pdf')).toBe('ABC');
    expect(pay.resolveLinkId(sql, null, 'https://www.dakwah.id')).toBeNull();
  });
});

describe('cancelByAdmin', () => {
  test('requires a reason and logs it', (sql) => {
    pay.insertTransaction(sql, newTx());
    expect(() => pay.cancelByAdmin(sql, 'TX1', ' ')).toThrow('alasan');
    pay.cancelByAdmin(sql, 'TX1', 'Uji coba');
    expect(pay.getTx(sql, 'TX1')!.status).toBe('cancelled');
    expect(pay.txEvents(sql, 'TX1').at(-1)!.note).toBe('Uji coba');
  });

  test('a real paid infaq cannot be cancelled', (sql) => {
    pay.insertTransaction(sql, newTx());
    pay.applyCallback(sql, cb());
    expect(() => pay.cancelByAdmin(sql, 'TX1', 'salah')).toThrow('sudah dibayar');
  });
});

describe('archiveExpired', () => {
  const DAY = 86_400_000;
  const expiredAt = 1_000 + 600_000;

  test('archives only expired transactions past the grace period', (sql) => {
    pay.insertTransaction(sql, newTx({ id: 'OLD', status: 'expired' }));
    pay.insertTransaction(sql, newTx({ id: 'NEW', status: 'expired', expiresAt: expiredAt + 5 * DAY }));
    pay.insertTransaction(sql, newTx({ id: 'PAID', status: 'paid' }));
    const at = expiredAt + 7 * DAY;
    expect(pay.archivableCount(sql, at)).toBe(1);
    expect(pay.archiveExpired(sql, at)).toBe(1);
    expect(pay.getTx(sql, 'OLD')!.archived_at).toBe(at);
    expect(pay.getTx(sql, 'NEW')!.archived_at).toBeNull();
    expect(pay.getTx(sql, 'PAID')!.archived_at).toBeNull();
    expect(pay.archiveExpired(sql, at)).toBe(0);
  });

  test('a late payment brings an archived transaction back', (sql) => {
    pay.insertTransaction(sql, newTx({ status: 'expired' }));
    pay.archiveExpired(sql, expiredAt + 8 * DAY);
    expect(pay.applyCallback(sql, cb())).toEqual({ kind: 'updated', status: 'paid' });
    expect(pay.getTx(sql, 'TX1')!.archived_at).toBeNull();
  });
});

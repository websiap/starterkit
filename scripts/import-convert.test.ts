/// <reference types="bun" />
import { describe, expect, test } from 'bun:test';
import { chunk, convert, LEGACY_VOUCHER_CODE, type LegacyLink, type LegacyTransaction } from './import-convert';

const link = (o: Partial<LegacyLink> = {}): LegacyLink => ({
  id: 'L1',
  title: 'Materi',
  link: 'https://www.dakwah.id/a.pdf',
  createdAt: 1000,
  updatedAt: 2000,
  ...o,
});

const tx = (o: Partial<LegacyTransaction> = {}): LegacyTransaction => ({
  id: 'T1',
  datetime: '2026-10-15 12:21:09',
  status: 'paid',
  amount: 5000,
  reference: 'REF1',
  notes: 'Donasi 5.000',
  link: 'https://www.dakwah.id/a.pdf',
  qrString: 'QR',
  flow: 'qris',
  expiresAt: '2026-10-15 12:31:09',
  paymentCode: 'SP',
  ipAddress: '1.2.xxx.xxx',
  countryCode: 'ID',
  city: 'Jakarta',
  region: 'DKI',
  createdAt: 1_760_000_000_000,
  updatedAt: 1_760_000_100_000,
  ...o,
});

describe('convert', () => {
  test('parses WIB datetime to epoch ms', () => {
    const { transactions } = convert([], [tx()], 0);
    expect(transactions[0]!.created_at).toBe(Date.parse('2026-10-15T05:21:09Z'));
    expect(transactions[0]!.expires_at).toBe(Date.parse('2026-10-15T05:31:09Z'));
  });

  test('one-digit hour from the old worker is zero-padded', () => {
    const { transactions, report } = convert([], [tx({ datetime: '2026-03-19 16:17:17', expiresAt: '2026-03-20 0:17:17' })], 0);
    expect(report.skipped).toEqual([]);
    expect(transactions[0]!.expires_at).toBe(Date.parse('2026-03-19T17:17:17Z'));
  });

  test('missing expiresAt defaults to created + 10 minutes', () => {
    const { transactions } = convert([], [tx({ expiresAt: null }), tx({ id: 'T2', expiresAt: '' })], 0);
    for (const t of transactions) expect(t.expires_at - t.created_at).toBe(10 * 60 * 1000);
  });

  test('matches link by exact url, otherwise null and reported', () => {
    const { transactions, report } = convert(
      [link()],
      [tx(), tx({ id: 'T2', link: 'https://drive.google.com/x' }), tx({ id: 'T3', link: null })],
      0
    );
    expect(transactions.map((t) => t.link_id)).toEqual(['L1', null, null]);
    expect(transactions[2]!.target_url).toBe('');
    expect(report.matchedToLink).toBe(1);
    expect(report.unmatchedTargets).toEqual([{ url: 'https://drive.google.com/x', count: 1 }]);
  });

  test('voucher keeps flow and gets legacy code, excluded from paid sum', () => {
    const { transactions, report } = convert([], [tx(), tx({ id: 'V', flow: 'voucher', amount: 100000 })], 0);
    expect(transactions[1]!.flow).toBe('voucher');
    expect(transactions[1]!.voucher_code).toBe(LEGACY_VOUCHER_CODE);
    expect(transactions[0]!.voucher_code).toBeNull();
    expect(report.paidSumExclVoucher).toBe(5000);
  });

  test('paid_at only for paid, qr_string only kept while pending', () => {
    const { transactions } = convert([], [tx(), tx({ id: 'P', status: 'pending' }), tx({ id: 'E', status: 'expired' })], 0);
    expect(transactions[0]!.paid_at).toBe(1_760_000_100_000);
    expect(transactions[0]!.qr_string).toBe('');
    expect(transactions[1]!.paid_at).toBeNull();
    expect(transactions[1]!.qr_string).toBe('QR');
    expect(transactions[2]!.paid_at).toBeNull();
  });

  test('one import event per transaction; bad rows skipped', () => {
    const { transactions, events, report } = convert(
      [],
      [tx(), tx({ id: 'X', status: 'weird' }), tx({ id: 'Y', datetime: 'kemarin' }), tx({ id: 'Z', amount: 0 })],
      42
    );
    expect(transactions).toHaveLength(1);
    expect(events).toEqual([
      { transaction_id: 'T1', at: 42, source: 'import', status_from: null, status_to: 'paid', note: 'Diimpor dari Turso', raw: null },
    ]);
    expect(report.skipped.map((s) => s.id)).toEqual(['X', 'Y', 'Z']);
  });

  test('links map to new shape', () => {
    expect(convert([link()], [], 0).links).toEqual([
      { id: 'L1', title: 'Materi', url: 'https://www.dakwah.id/a.pdf', active: 1, created_at: 1000, updated_at: 2000 },
    ]);
  });
});

test('chunk', () => {
  expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  expect(chunk([], 3)).toEqual([]);
});

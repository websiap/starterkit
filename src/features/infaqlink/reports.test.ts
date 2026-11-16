import { describe, expect } from 'vitest';
import { sqlTest as test } from './testing-sql';
import { adminListLinks, createLink } from '@/features/infaqlink/links';
import { type NewTx, insertTransaction } from '@/features/infaqlink/payments';
import * as r from '@/features/infaqlink/reports';

let n = 0;
function tx(sql: import('@/features/infaqlink/sql').Sql, over: Partial<Omit<NewTx, 'status'>> & { status?: import('@/features/infaqlink/payments').TxStatus }) {
  insertTransaction(sql, {
    id: `T${n++}`,
    linkId: null,
    targetUrl: '',
    amount: 5000,
    flow: 'qris',
    status: 'pending',
    reference: '',
    paymentCode: '',
    qrString: '',
    createdAt: Date.parse('2026-03-10T03:00:00Z'),
    expiresAt: 0,
    ipMasked: null,
    country: null,
    city: null,
    region: null,
    ...over,
  } as NewTx);
}

function seed(sql: import('@/features/infaqlink/sql').Sql) {
  createLink(sql, { id: 'KHUTBAH', title: 'Khutbah', url: 'https://www.dakwah.id/k.pdf' });
  tx(sql, { status: 'paid', amount: 5000, linkId: 'KHUTBAH' });
  tx(sql, { status: 'paid', amount: 10000, flow: 'pop', createdAt: Date.parse('2026-05-01T03:00:00Z') });
  tx(sql, { status: 'pending', amount: 5000 });
  tx(sql, { status: 'paid', amount: 50000, flow: 'voucher' });
  return sql;
}

describe('reports', () => {
  test('summary excludes voucher tests', (sql) => {
    expect(r.summary(seed(sql))).toMatchObject({ paidSum: 15000, paidCount: 2, attempts: 3, avgPaid: 7500, medianPaid: 5000 });
  });

  test('monthly fills empty months', (sql) => {
    expect(r.monthly(seed(sql)).map((m) => [m.month, m.paidSum])).toEqual([
      ['2026-03', 5000],
      ['2026-04', 0],
      ['2026-05', 10000],
    ]);
  });

  test('per method and per link', (sql) => {
    seed(sql);
    expect(r.byMethod(sql).find((m) => m.flow === 'qris')).toEqual({ flow: 'qris', attempts: 2, paidCount: 1, paidSum: 5000 });
    expect(r.topLinks(sql)[0]).toMatchObject({ linkId: null, paidSum: 10000 });
    expect(adminListLinks(sql).data[0]).toMatchObject({ id: 'KHUTBAH', paid_count: 1, paid_sum: 5000, views: 0, conversion: null });
  });

  test('transaction list filters and counts by status', (sql) => {
    seed(sql);
    const res = r.listTransactions(sql, { status: ['paid'], flow: ['qris', 'pop'] });
    expect(res.total).toBe(2);
    expect(res.paidSum).toBe(15000);
    expect(res.statusCounts).toEqual({ paid: 2, pending: 1 });
    expect(r.listTransactions(sql, { q: 'Khutbah' }).total).toBe(1);
  });

  test('archived transactions leave the list but still count as attempts', (sql) => {
    seed(sql);
    tx(sql, { id: 'EXP', status: 'expired' });
    sql.exec("UPDATE transactions SET archived_at = 1 WHERE id = 'EXP'");
    const list = r.listTransactions(sql);
    expect(list.data.some((t) => t.id === 'EXP')).toBe(false);
    expect(list.statusCounts.expired).toBeUndefined();
    expect(list.archived).toBe(1);
    expect(r.listTransactions(sql, { includeArchived: true }).total).toBe(list.total + 1);
    expect(r.summary(sql).attempts).toBe(4);
  });

  test('gate views count per day and link', (sql) => {
    seed(sql);
    r.recordGateView(sql, 'KHUTBAH', Date.parse('2026-03-10T03:00:00Z'));
    r.recordGateView(sql, 'KHUTBAH', Date.parse('2026-03-10T04:00:00Z'));
    r.recordGateView(sql, 'UNKNOWN', Date.parse('2026-03-10T04:00:00Z'));
    expect(r.viewsTotal(sql)).toEqual({ views: 3, since: '2026-03-10' });
    expect(adminListLinks(sql).data[0]).toMatchObject({ views: 2, conversion: 0.5 });
  });
});

import { type Sql, UserError, now, wibDay } from './sql';

export interface Voucher {
  code: string;
  label: string;
  max_uses: number | null;
  used: number;
  active: boolean;
  created_at: number;
}

type VoucherRow = Omit<Voucher, 'active'> & { active: number };
const toVoucher = (r: VoucherRow): Voucher => ({ ...r, active: Boolean(r.active) });

export function listVouchers(sql: Sql): Voucher[] {
  return sql.exec<VoucherRow>('SELECT * FROM vouchers ORDER BY active DESC, created_at DESC').toArray().map(toVoucher);
}

export function createVoucher(sql: Sql, input: { code?: string; label?: string; maxUses?: number | null }): Voucher {
  const code = (input.code ?? '').trim().toUpperCase() || `V-${wibDay(now()).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  if (!/^[A-Z0-9-]{4,32}$/.test(code)) throw new UserError('Kode voucher 4–32 karakter: huruf, angka, atau minus.');
  if (sql.exec('SELECT 1 FROM vouchers WHERE code = ?', code).toArray().length) throw new UserError('Kode voucher sudah ada.');
  const maxUses = input.maxUses ?? null;
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) throw new UserError('Batas pemakaian harus angka bulat minimal 1.');
  sql.exec('INSERT INTO vouchers (code, label, max_uses, used, active, created_at) VALUES (?, ?, ?, 0, 1, ?)', code, (input.label ?? '').trim(), maxUses, now());
  return toVoucher(sql.exec<VoucherRow>('SELECT * FROM vouchers WHERE code = ?', code).one());
}

export function setVoucherActive(sql: Sql, code: string, active: boolean): Voucher {
  const n = sql.exec('UPDATE vouchers SET active = ? WHERE code = ?', active ? 1 : 0, code).rowsWritten;
  if (!n) throw new UserError('Voucher tidak ditemukan.');
  return toVoucher(sql.exec<VoucherRow>('SELECT * FROM vouchers WHERE code = ?', code).one());
}

/** Uses up one redemption, or throws. Codes compare case-insensitively. */
export function redeemVoucher(sql: Sql, rawCode: string): string {
  const code = rawCode.trim().toUpperCase();
  const r = sql.exec<VoucherRow>('SELECT * FROM vouchers WHERE code = ?', code).toArray()[0];
  if (!r || !r.active || (r.max_uses !== null && r.used >= r.max_uses)) throw new UserError('Kode voucher tidak valid');
  sql.exec('UPDATE vouchers SET used = used + 1 WHERE code = ?', code);
  return code;
}

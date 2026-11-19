// The charts of accounts a business can start from (F0 setup wizard). System accounts exist in every book: rules
// find them by `system_key`, so they cannot be deleted or change type. Pure.
import type { AccountTypeKey } from './account-types'

export type TemplateAccount = { code: string; name: string; type: AccountTypeKey; systemKey?: SystemKey }

export const SYSTEM_KEYS = ['receivable', 'vat_in', 'inventory', 'payable', 'vat_out', 'retained_earnings', 'opening_equity', 'cogs', 'fx_gain_loss', 'rounding'] as const
export type SystemKey = typeof SYSTEM_KEYS[number]

export const SYSTEM_ACCOUNTS: TemplateAccount[] = [
  { code: '1-10100', name: 'Piutang Usaha', type: 'accounts-receivable', systemKey: 'receivable' },
  { code: '1-10300', name: 'PPN Masukan', type: 'other-current-asset', systemKey: 'vat_in' },
  { code: '1-10500', name: 'Persediaan Barang', type: 'inventory', systemKey: 'inventory' },
  { code: '2-10100', name: 'Hutang Usaha', type: 'accounts-payable', systemKey: 'payable' },
  { code: '2-10200', name: 'PPN Keluaran', type: 'tax-payable', systemKey: 'vat_out' },
  { code: '3-20000', name: 'Laba Ditahan', type: 'equity', systemKey: 'retained_earnings' },
  { code: '3-30000', name: 'Ekuitas Saldo Awal', type: 'equity', systemKey: 'opening_equity' },
  { code: '5-10000', name: 'Harga Pokok Penjualan', type: 'cost-of-goods-sold', systemKey: 'cogs' },
  { code: '7-10000', name: 'Laba/Rugi Selisih Kurs', type: 'other-expense', systemKey: 'fx_gain_loss' },
  { code: '7-10100', name: 'Selisih Pembulatan', type: 'other-expense', systemKey: 'rounding' },
]

const SERVICE: TemplateAccount[] = [
  { code: '1-10001', name: 'Kas', type: 'cash' },
  { code: '1-10002', name: 'Bank', type: 'bank' },
  { code: '1-10400', name: 'Biaya Dibayar di Muka', type: 'other-current-asset' },
  { code: '1-20000', name: 'Peralatan', type: 'fixed-asset' },
  { code: '1-20100', name: 'Akumulasi Penyusutan Peralatan', type: 'fixed-asset' },
  { code: '2-10300', name: 'Pendapatan Diterima di Muka', type: 'other-current-liability' },
  { code: '2-10400', name: 'Hutang Lain-lain', type: 'other-current-liability' },
  { code: '3-10000', name: 'Modal Pemilik', type: 'equity' },
  { code: '3-10100', name: 'Prive', type: 'equity' },
  { code: '4-10000', name: 'Pendapatan Jasa', type: 'income' },
  { code: '4-10200', name: 'Diskon Penjualan', type: 'income' },
  { code: '4-20000', name: 'Pendapatan Lain-lain', type: 'other-income' },
  { code: '6-10000', name: 'Beban Gaji', type: 'expense' },
  { code: '6-10100', name: 'Beban Sewa', type: 'expense' },
  { code: '6-10200', name: 'Beban Listrik dan Air', type: 'expense' },
  { code: '6-10300', name: 'Beban Telepon dan Internet', type: 'expense' },
  { code: '6-10400', name: 'Beban Transportasi', type: 'expense' },
  { code: '6-10500', name: 'Beban Perlengkapan', type: 'expense' },
  { code: '6-10600', name: 'Beban Pemasaran', type: 'expense' },
  { code: '6-10700', name: 'Beban Administrasi Bank', type: 'expense' },
  { code: '6-10800', name: 'Beban Penyusutan', type: 'expense' },
  { code: '6-10900', name: 'Beban Piutang Tak Tertagih', type: 'expense' },
  { code: '7-10200', name: 'Beban Lain-lain', type: 'other-expense' },
]

const TRADING: TemplateAccount[] = [
  ...SERVICE,
  { code: '4-10100', name: 'Penjualan Barang', type: 'income' },
  { code: '5-10100', name: 'Diskon Pembelian', type: 'cost-of-goods-sold' },
  { code: '5-10200', name: 'Penyesuaian Persediaan', type: 'cost-of-goods-sold' },
  { code: '6-11000', name: 'Beban Pengiriman', type: 'expense' },
]

/**
 * Production: raw materials through work in progress to finished goods, with the costs of making them. Moving value
 * between these accounts is done with manual journals until production features exist (see PLAN.md, after F7).
 */
const MANUFACTURING: TemplateAccount[] = [
  ...TRADING,
  // Same code as the system inventory account: a manufacturer's goods for sale are its finished goods.
  { code: '1-10500', name: 'Persediaan Barang Jadi', type: 'inventory' },
  { code: '1-10510', name: 'Persediaan Bahan Baku', type: 'inventory' },
  { code: '1-10520', name: 'Persediaan Bahan Penolong', type: 'inventory' },
  { code: '1-10530', name: 'Persediaan Barang Dalam Proses', type: 'inventory' },
  { code: '1-20200', name: 'Mesin dan Peralatan Produksi', type: 'fixed-asset' },
  { code: '1-20300', name: 'Akumulasi Penyusutan Mesin', type: 'fixed-asset' },
  { code: '5-20000', name: 'Biaya Bahan Baku', type: 'cost-of-goods-sold' },
  { code: '5-20100', name: 'Biaya Tenaga Kerja Langsung', type: 'cost-of-goods-sold' },
  { code: '5-20200', name: 'Biaya Overhead Pabrik', type: 'cost-of-goods-sold' },
  { code: '5-20300', name: 'Beban Penyusutan Mesin Produksi', type: 'cost-of-goods-sold' },
  { code: '5-20400', name: 'Beban Pemeliharaan Mesin', type: 'cost-of-goods-sold' },
]

export const TEMPLATES = {
  jasa: { label: 'Jasa', description: 'Untuk usaha yang menjual layanan: konsultan, agensi, bengkel, salon.', accounts: SERVICE },
  dagang: { label: 'Dagang', description: 'Untuk usaha yang membeli dan menjual barang: toko, grosir, distributor.', accounts: TRADING },
  manufaktur: { label: 'Manufaktur', description: 'Untuk usaha yang mengolah bahan baku menjadi barang jadi: konveksi, makanan, mebel, percetakan.', accounts: MANUFACTURING },
} as const satisfies Record<string, { label: string; description: string; accounts: TemplateAccount[] }>

export type TemplateKey = keyof typeof TEMPLATES

/**
 * Every account a new book gets with a template, system accounts included, ordered by code. A template account with
 * a system account's code only renames it (its type and system key stay).
 */
export function templateAccounts(template: TemplateKey): TemplateAccount[] {
  const own = TEMPLATES[template].accounts
  const renamed = SYSTEM_ACCOUNTS.map((system) => ({ ...system, name: own.find((account) => account.code === system.code)?.name ?? system.name }))
  const systemCodes = new Set(SYSTEM_ACCOUNTS.map((account) => account.code))
  return [...renamed, ...own.filter((account) => !systemCodes.has(account.code))].sort((a, b) => a.code.localeCompare(b.code))
}

// The fixed list of account types. Every account has one; the type decides its root (what the balance sheet and
// the profit and loss read), its normal side, and where it sits in the statements. Pure: shared by browser and server.

export type RootType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'
export type Section =
  | 'current_asset' | 'fixed_asset' | 'other_asset'
  | 'current_liability' | 'long_term_liability'
  | 'equity'
  | 'income' | 'other_income' | 'cost_of_sales' | 'expense' | 'other_expense'

export type AccountType = {
  key: string
  label: string
  root: RootType
  /** The side that increases it. */
  normal: 'debit' | 'credit'
  section: Section
  /** Cash, bank, and credit card accounts may hold a foreign currency (phase F8). */
  multiCurrency: boolean
}

export const ACCOUNT_TYPES = [
  { key: 'cash', label: 'Kas', root: 'asset', normal: 'debit', section: 'current_asset', multiCurrency: true },
  { key: 'bank', label: 'Bank', root: 'asset', normal: 'debit', section: 'current_asset', multiCurrency: true },
  { key: 'accounts-receivable', label: 'Piutang Usaha', root: 'asset', normal: 'debit', section: 'current_asset', multiCurrency: false },
  { key: 'inventory', label: 'Persediaan', root: 'asset', normal: 'debit', section: 'current_asset', multiCurrency: false },
  { key: 'other-current-asset', label: 'Aset Lancar Lainnya', root: 'asset', normal: 'debit', section: 'current_asset', multiCurrency: false },
  { key: 'fixed-asset', label: 'Aset Tetap', root: 'asset', normal: 'debit', section: 'fixed_asset', multiCurrency: false },
  { key: 'non-current-asset', label: 'Aset Tidak Lancar Lainnya', root: 'asset', normal: 'debit', section: 'other_asset', multiCurrency: false },
  { key: 'accounts-payable', label: 'Hutang Usaha', root: 'liability', normal: 'credit', section: 'current_liability', multiCurrency: false },
  { key: 'credit-card', label: 'Kartu Kredit', root: 'liability', normal: 'credit', section: 'current_liability', multiCurrency: true },
  { key: 'tax-payable', label: 'Hutang Pajak', root: 'liability', normal: 'credit', section: 'current_liability', multiCurrency: false },
  { key: 'other-current-liability', label: 'Liabilitas Jangka Pendek Lainnya', root: 'liability', normal: 'credit', section: 'current_liability', multiCurrency: false },
  { key: 'long-term-liability', label: 'Liabilitas Jangka Panjang', root: 'liability', normal: 'credit', section: 'long_term_liability', multiCurrency: false },
  { key: 'equity', label: 'Ekuitas', root: 'equity', normal: 'credit', section: 'equity', multiCurrency: false },
  { key: 'income', label: 'Pendapatan', root: 'income', normal: 'credit', section: 'income', multiCurrency: false },
  { key: 'other-income', label: 'Pendapatan Lain-lain', root: 'income', normal: 'credit', section: 'other_income', multiCurrency: false },
  { key: 'cost-of-goods-sold', label: 'Harga Pokok Penjualan', root: 'expense', normal: 'debit', section: 'cost_of_sales', multiCurrency: false },
  { key: 'expense', label: 'Beban', root: 'expense', normal: 'debit', section: 'expense', multiCurrency: false },
  { key: 'other-expense', label: 'Beban Lain-lain', root: 'expense', normal: 'debit', section: 'other_expense', multiCurrency: false },
] as const satisfies readonly AccountType[]

export type AccountTypeKey = typeof ACCOUNT_TYPES[number]['key']

export const ROOT_LABELS: Record<RootType, string> = {
  asset: 'Aset',
  liability: 'Liabilitas',
  equity: 'Ekuitas',
  income: 'Pendapatan',
  expense: 'Beban',
}

const BY_KEY = new Map<string, AccountType>(ACCOUNT_TYPES.map((type) => [type.key, type]))

export function accountType(key: string): AccountType | undefined {
  return BY_KEY.get(key)
}

const normalName = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '')

/** A type from its key or its Indonesian label, as someone types it in an import ("Piutang Usaha", "bank"). */
export function findAccountType(text: string): AccountType | undefined {
  const wanted = normalName(text)
  return ACCOUNT_TYPES.find((type) => normalName(type.key) === wanted || normalName(type.label) === wanted)
}

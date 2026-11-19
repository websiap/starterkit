// Shapes and validation shared by the banking plugin's server, routes, and pages. Pure.
import { isDate, type FieldError } from '@/features/ledger/contract'

// ---- Cash and bank transactions ----

/**
 * The five kinds of money movement that are not a sale or a purchase. `account_id` is always the cash or bank account
 * the money enters or leaves; for a transfer it is where the money leaves and `counter_account_id` where it arrives.
 */
export const TRANSACTION_KINDS = ['money_in', 'money_out', 'transfer', 'owner_contribution', 'owner_drawing'] as const
export type TransactionKind = typeof TRANSACTION_KINDS[number]

export const KIND_LABELS: Record<TransactionKind, string> = {
  money_in: 'Uang masuk',
  money_out: 'Uang keluar',
  transfer: 'Transfer antar akun',
  owner_contribution: 'Setoran modal',
  owner_drawing: 'Prive',
}

/** Money comes into `account_id` for these kinds; it leaves it for the others. */
export const isIncoming = (kind: TransactionKind) => kind === 'money_in' || kind === 'owner_contribution'

export type BankTransactionSummary = {
  id: number
  number: string
  kind: TransactionKind
  date: string
  account_id: number
  account_name: string
  counter_account_id: number
  counter_account_name: string
  contact_id: number | null
  contact_name: string | null
  amount: number
  reference: string
  memo: string
}

export type BankTransaction = BankTransactionSummary & {
  currency_code: string
  exchange_rate: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
}

export type BankTransactionInput = {
  kind: TransactionKind
  number: string
  date: string
  accountId: number
  counterAccountId: number
  contactId: number | null
  amount: number
  reference: string
  memo: string
  version?: number
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) ? value.trim() : null)
const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** The body of `POST /api/bank-transactions` and `PUT /api/bank-transactions/:id`. */
export function parseBankTransaction(value: unknown): BankTransactionInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { kind, number = '', date, accountId, counterAccountId, contactId = null, amount, reference = '', memo = '', version } = value as Record<string, unknown>
  if (typeof kind !== 'string' || !(TRANSACTION_KINDS as readonly string[]).includes(kind)) return { error: 'Jenis transaksi tidak valid.', field: 'kind' }
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  const transfer = kind === 'transfer'
  if (!positiveId(accountId)) return { error: transfer ? 'Pilih akun asal.' : 'Pilih akun kas atau bank.', field: 'accountId' }
  if (!positiveId(counterAccountId)) return { error: transfer ? 'Pilih akun tujuan.' : 'Pilih akun.', field: 'counterAccountId' }
  if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: 'contactId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah harus lebih dari nol.', field: 'amount' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const memoText = text(memo, 500)
  if (memoText === null) return { error: 'Keterangan maks. 500 karakter.', field: 'memo' }
  if (version !== undefined && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  return {
    kind: kind as TransactionKind, number: numberText, date, accountId, counterAccountId, contactId: contactId as number | null, amount,
    reference: referenceText, memo: memoText, ...(version === undefined ? {} : { version }),
  }
}

// ---- Overview ----

/** A cash or bank account on the Kas & Bank page. */
export type BankAccountCard = {
  id: number
  code: string
  name: string
  type: 'cash' | 'bank'
  active: boolean
  balance: number
  /** Statement lines still to categorize, match, or exclude. */
  new_lines: number
  /** The balance on the latest pasted line that has one, and its date; null without such a line. */
  statement_balance: number | null
  statement_date: string | null
}

// ---- Search ----

export type BankingHit = { kind: 'bank_transaction'; id: number; label: string; description: string }

// ---- Bank statements ----

export const STATEMENT_STATUSES = ['new', 'categorized', 'matched', 'excluded'] as const
export type StatementStatus = typeof STATEMENT_STATUSES[number]

export const STATUS_LABELS: Record<StatementStatus, string> = { new: 'Baru', categorized: 'Dikategorikan', matched: 'Dicocokkan', excluded: 'Dikecualikan' }

/** One pasted line of a bank statement. `amount` is signed: + money in, − money out. */
export type StatementLineRow = {
  id: number
  account_id: number
  batch_id: number
  date: string
  description: string
  reference: string
  amount: number
  balance: number | null
  /** As read: a categorized or matched line whose source no longer posts its amount to the account reads as `new`. */
  status: StatementStatus
  /** True when the line was categorized or matched but its source changed or went (the source fields still name it). */
  broken: boolean
  source_type: string | null
  source_id: number | null
  source_number: string | null
  rule_id: number | null
  /** The bank rule that categorized the line, while that rule exists. */
  rule_name: string | null
}

/** The status tabs' counts of one account's statement, the balance of its latest line that has one, and the books' balance on that date. */
export type StatementSummary = Record<StatementStatus | 'all', number> & {
  balance: number | null
  balance_date: string | null
  /** The account's balance in the books on `balance_date` (all entries dated on or before it), to compare with `balance`. */
  books_balance: number | null
}

/**
 * A source that can be matched to a statement line: its entries on the line's account add up to the line's amount and no
 * other line of that account is linked to it. `suggested` is within MATCH_DAYS of the line's date; `mentioned` is when
 * the line's description or reference holds the source's number.
 */
export type MatchCandidate = { source_type: string; source_id: number; number: string | null; date: string; memo: string; amount: number; days: number; suggested: boolean; mentioned: boolean }
/** A contact whose name appears in the line's description: a customer for money in, a vendor for money out. */
export type MatchContact = { id: number; name: string }
export type MatchCandidates = { candidates: MatchCandidate[]; contact: MatchContact | null }
export const MATCH_DAYS = 7

/** `{ sourceType, sourceId }`: the source a line is matched to. */
export function parseMatch(value: unknown): { sourceType: string; sourceId: number } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { sourceType, sourceId } = value as Record<string, unknown>
  if (typeof sourceType !== 'string' || !/^[a-z_]{1,40}$/.test(sourceType) || !positiveId(sourceId)) return { error: 'Pilih transaksi yang dicocokkan.', field: 'source' }
  return { sourceType, sourceId }
}

const MAX_LINES_AT_ONCE = 200

function parseLineIds(value: unknown): number[] | FieldError {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pilih minimal satu baris mutasi.', field: 'lineIds' }
  if (value.length > MAX_LINES_AT_ONCE) return { error: `Paling banyak ${MAX_LINES_AT_ONCE} baris sekaligus.`, field: 'lineIds' }
  if (!value.every(positiveId)) return { error: 'Baris mutasi tidak valid.', field: 'lineIds' }
  return value as number[]
}

/** `{ lineIds, counterAccountId, contactId?, memo? }`: categorize the lines into one account. */
export function parseCategorize(value: unknown): { lineIds: number[]; counterAccountId: number; contactId: number | null; memo: string } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { lineIds, counterAccountId, contactId = null, memo = '' } = value as Record<string, unknown>
  const ids = parseLineIds(lineIds)
  if ('error' in ids) return ids
  if (!positiveId(counterAccountId)) return { error: 'Pilih akun.', field: 'counterAccountId' }
  if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: 'contactId' }
  const memoText = text(memo, 500)
  if (memoText === null) return { error: 'Keterangan maks. 500 karakter.', field: 'memo' }
  return { lineIds: ids, counterAccountId, contactId: contactId as number | null, memo: memoText }
}

/** `{ lineIds }`: lines to exclude. */
export function parseLineSelection(value: unknown): { lineIds: number[] } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const ids = parseLineIds((value as Record<string, unknown>).lineIds)
  return 'error' in ids ? ids : { lineIds: ids }
}

// ---- Bank rules ----

export const RULE_DIRECTIONS = ['in', 'out', 'any'] as const
export type RuleDirection = typeof RULE_DIRECTIONS[number]
export const DIRECTION_LABELS: Record<RuleDirection, string> = { in: 'Uang masuk', out: 'Uang keluar', any: 'Masuk atau keluar' }

export const RULE_MATCHES = ['all', 'any'] as const
export type RuleMatch = typeof RULE_MATCHES[number]

export const TEXT_FIELDS = ['description', 'reference'] as const
export const TEXT_OPS = ['contains', 'equals', 'starts'] as const
export const AMOUNT_OPS = ['equals', 'gt', 'lt', 'between'] as const
export const FIELD_LABELS = { description: 'Keterangan', reference: 'Referensi', amount: 'Jumlah' } as const
export const OP_LABELS = { contains: 'mengandung', equals: 'sama dengan', starts: 'diawali', gt: 'lebih dari', lt: 'kurang dari', between: 'antara' } as const

/** A text condition ignores case and repeated spaces. */
export type TextCondition = { field: typeof TEXT_FIELDS[number]; op: typeof TEXT_OPS[number]; value: string }
/** An amount condition reads the line's amount without its sign (the rule's direction says which way the money goes); `gt` and `lt` exclude the value, `between` includes both ends. */
export type AmountCondition = { field: 'amount'; op: typeof AMOUNT_OPS[number]; value: number; value2: number | null }
export type RuleCondition = TextCondition | AmountCondition

export const MAX_CONDITIONS = 10

export type BankRuleInput = {
  name: string
  /** The cash or bank account whose statement the rule reads; null for every account. */
  accountId: number | null
  direction: RuleDirection
  match: RuleMatch
  conditions: RuleCondition[]
  counterAccountId: number
  contactId: number | null
  memo: string
  autoApply: boolean
  active: boolean
}

export type BankRule = {
  id: number
  name: string
  position: number
  account_id: number | null
  account_name: string | null
  direction: RuleDirection
  match: RuleMatch
  conditions: RuleCondition[]
  counter_account_id: number
  counter_account_name: string
  contact_id: number | null
  contact_name: string | null
  memo: string
  auto_apply: boolean
  active: boolean
  /** Statement lines categorized by this rule that still stand. */
  applied: number
}

function parseCondition(value: unknown, index: number): RuleCondition | FieldError {
  const field = `conditions.${index}`
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Syarat tidak valid.', field }
  const { field: name, op, value: operand, value2 = null } = value as Record<string, unknown>
  if (name === 'amount') {
    if (typeof op !== 'string' || !(AMOUNT_OPS as readonly string[]).includes(op)) return { error: 'Pilih perbandingan jumlah.', field }
    if (typeof operand !== 'number' || !Number.isSafeInteger(operand) || operand < 0) return { error: 'Isi jumlah (angka, tidak negatif).', field }
    if (op === 'between') {
      if (typeof value2 !== 'number' || !Number.isSafeInteger(value2) || value2 < operand) return { error: 'Batas atas harus diisi dan tidak kurang dari batas bawah.', field }
    }
    return { field: 'amount', op: op as AmountCondition['op'], value: operand, value2: op === 'between' ? value2 as number : null }
  }
  if (typeof name !== 'string' || !(TEXT_FIELDS as readonly string[]).includes(name)) return { error: 'Pilih bagian mutasi yang dibaca.', field }
  if (typeof op !== 'string' || !(TEXT_OPS as readonly string[]).includes(op)) return { error: 'Pilih perbandingan teks.', field }
  const text = typeof operand === 'string' ? operand.trim() : ''
  if (!text || text.length > 200 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return { error: 'Isi teks pembanding (maks. 200 karakter).', field }
  return { field: name as TextCondition['field'], op: op as TextCondition['op'], value: text }
}

/** The body of `POST /api/bank-rules`, `PUT /api/bank-rules/:id`, and `POST /api/bank-rules/preview` (a preview needs neither name nor counter account). */
export function parseBankRule(value: unknown, { preview = false }: { preview?: boolean } = {}): BankRuleInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { name = '', accountId = null, direction = 'any', match = 'all', conditions, counterAccountId, contactId = null, memo = '', autoApply = false, active = true } = value as Record<string, unknown>
  const nameText = text(name, 100)
  if (nameText === null) return { error: 'Nama aturan maks. 100 karakter.', field: 'name' }
  if (!nameText && !preview) return { error: 'Nama aturan wajib diisi.', field: 'name' }
  if (accountId !== null && !positiveId(accountId)) return { error: 'Akun tidak valid.', field: 'accountId' }
  if (typeof direction !== 'string' || !(RULE_DIRECTIONS as readonly string[]).includes(direction)) return { error: 'Arah uang tidak valid.', field: 'direction' }
  if (typeof match !== 'string' || !(RULE_MATCHES as readonly string[]).includes(match)) return { error: 'Pilih semua syarat atau salah satu.', field: 'match' }
  if (!Array.isArray(conditions) || conditions.length === 0) return { error: 'Tambahkan minimal satu syarat.', field: 'conditions' }
  if (conditions.length > MAX_CONDITIONS) return { error: `Paling banyak ${MAX_CONDITIONS} syarat.`, field: 'conditions' }
  const parsed: RuleCondition[] = []
  for (const [index, condition] of conditions.entries()) {
    const result = parseCondition(condition, index)
    if ('error' in result) return result
    parsed.push(result)
  }
  if (!preview && !positiveId(counterAccountId)) return { error: 'Pilih akun tujuan.', field: 'counterAccountId' }
  if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: 'contactId' }
  const memoText = text(memo, 500)
  if (memoText === null) return { error: 'Keterangan maks. 500 karakter.', field: 'memo' }
  if (typeof autoApply !== 'boolean' || typeof active !== 'boolean') return { error: 'Data tidak valid.' }
  return {
    name: nameText, accountId: accountId as number | null, direction: direction as RuleDirection, match: match as RuleMatch, conditions: parsed,
    counterAccountId: positiveId(counterAccountId) ? counterAccountId : 0, contactId: contactId as number | null, memo: memoText, autoApply, active,
  }
}

/** What a rule's conditions would catch among the new statement lines: how many, and the first few. */
export type RulePreview = { total: number; lines: { id: number; account_id: number; account_name: string; date: string; description: string; amount: number }[] }
/** What applying rules did: lines categorized, lines whose rule matched but could not post, and why (a few distinct reasons). */
export type RuleApplied = { categorized: number; skipped: number; reasons: string[] }

/** `{ direction: 'up' | 'down' }`. */
export function parseMove(value: unknown): 'up' | 'down' | FieldError {
  const direction = value && typeof value === 'object' ? (value as Record<string, unknown>).direction : undefined
  return direction === 'up' || direction === 'down' ? direction : { error: 'Arah tidak valid.', field: 'direction' }
}

/** `{ active }`. */
export function parseActive(value: unknown): boolean | FieldError {
  const active = value && typeof value === 'object' ? (value as Record<string, unknown>).active : undefined
  return typeof active === 'boolean' ? active : { error: 'Data tidak valid.', field: 'active' }
}

// ---- Reconciliation ----

/** A source with entries on the account that a reconciliation may clear: its total on the account up to the statement date. `matched`: a statement line of the account is linked to it. */
export type ReconcileItem = { source_type: string; source_id: number; number: string | null; date: string; memo: string; amount: number; matched: boolean }
/** What a reconciliation to a date can clear, and where the last one left off (null for the first). */
export type ReconcilePlan = { previous: { date: string; balance: number } | null; items: ReconcileItem[] }

export type ReconciliationRow = {
  id: number
  account_id: number
  statement_date: string
  statement_balance: number
  previous_balance: number
  /** What the items add up to; always the statement balance less the previous one. */
  cleared: number
  item_count: number
  /** Items whose amount on the account is not what it was when they were cleared (edited, moved, or deleted since). */
  changed: number
  done_at: string
  done_by_name: string | null
  /** The newest of the account's reconciliations: the only one that can be undone. */
  latest: boolean
}
/** An item as it was cleared (`number`, `date`, `amount`), with what its source posts to the account now. */
export type ReconciliationItem = { source_type: string; source_id: number; number: string | null; date: string; memo: string; amount: number; current_amount: number; changed: boolean }
export type ReconciliationDetail = ReconciliationRow & { items: ReconciliationItem[] }

export type ReconcileInput = { accountId: number; statementDate: string; statementBalance: number; items: { sourceType: string; sourceId: number }[] }

const MAX_RECONCILE_ITEMS = 2000

/** The body of `POST /api/reconciliations`. */
export function parseReconcile(value: unknown): ReconcileInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { accountId, statementDate, statementBalance, items } = value as Record<string, unknown>
  if (!positiveId(accountId)) return { error: 'Pilih akun kas atau bank.', field: 'accountId' }
  if (!isDate(statementDate)) return { error: 'Tanggal mutasi tidak valid.', field: 'statementDate' }
  if (typeof statementBalance !== 'number' || !Number.isSafeInteger(statementBalance)) return { error: 'Isi saldo akhir menurut mutasi.', field: 'statementBalance' }
  if (!Array.isArray(items) || items.length === 0) return { error: 'Pilih minimal satu transaksi.', field: 'items' }
  if (items.length > MAX_RECONCILE_ITEMS) return { error: `Paling banyak ${MAX_RECONCILE_ITEMS} transaksi sekaligus.`, field: 'items' }
  const parsed: ReconcileInput['items'] = []
  for (const item of items) {
    const { sourceType, sourceId } = (item ?? {}) as Record<string, unknown>
    if (typeof sourceType !== 'string' || !/^[a-z_]{1,40}$/.test(sourceType) || !positiveId(sourceId)) return { error: 'Transaksi tidak valid.', field: 'items' }
    parsed.push({ sourceType, sourceId })
  }
  return { accountId, statementDate, statementBalance, items: parsed }
}

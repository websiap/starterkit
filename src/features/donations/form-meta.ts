// The eight donation form variants (INVENTORY 3.1–3.8, the prototype's "Formulir donasi"). Pure data, the formula
// parser and the variants' arithmetic, shared by the server (the authoritative checkout computation, phase 3) and the
// browser (the editor, its preview and the public donation box). No server or browser imports here.
//
// Legacy form type 9 (an administrator option with no public rendering, INVENTORY 3.9) is deliberately absent: it is
// an explicit import exception in phase 9, never a ninth variant here.

import { displayAmount, parseAmount, share, type Currency } from './money'

const isInt = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : null

/** Validates the answer the browser sent before anything computes with it (the checkout's first gate). The caps are
 *  generous — the variant arithmetic enforces the real ones — but the shape must be exact: no unknown fields, no
 *  negative or fractional counts, money answers as strings. Null when anything is off. Pure. */
export function variantAnswerInput(value: unknown): VariantAnswer | null {
  if (!value || typeof value !== 'object') return null
  const answer = value as Record<string, unknown>
  const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max ? v : null
  const names = (v: unknown) =>
    Array.isArray(v) && v.length <= 100 ? v.map(name => typeof name === 'string' ? name.trim().slice(0, 120) : '').filter(Boolean) : null
  switch (answer.t) {
    case 'preset': {
      // `preset` is the picked card's amount value (the box sends `data-pick`), not an index.
      const preset = answer.preset === null ? null : isInt(answer.preset, 0, 1e15)
      const custom = str(answer.custom, 20)
      return preset === null && custom === null ? null : { t: 'preset', preset, custom: custom ?? '' }
    }
    case 'bebas': {
      const amount = str(answer.amount, 20)
      return amount === null ? null : { t: 'bebas', amount }
    }
    case 'paket': {
      const qty = isInt(answer.qty, 0, 10_000)
      return qty === null ? null : { t: 'paket', qty }
    }
    case 'multi': {
      if (!Array.isArray(answer.qtys) || answer.qtys.length > 20) return null
      const qtys: number[] = []
      for (const q of answer.qtys) {
        const qty = isInt(q, 0, 10_000)
        if (qty === null) return null
        qtys.push(qty)
      }
      return { t: 'multi', qtys }
    }
    case 'qurban': {
      const animal = isInt(answer.animal, 0, 99)
      const qty = isInt(answer.qty, 0, 10_000)
      const list = names(answer.names)
      return animal === null || qty === null || list === null ? null : { t: 'qurban', animal, qty, names: list }
    }
    case 'zakat': {
      const kind = ZAKAT_KINDS.includes(answer.kind as ZakatKind) ? answer.kind as ZakatKind : null
      const income = str(answer.income, 20)
      const debt = str(answer.debt, 20)
      const grams = isInt(answer.grams, 0, 10_000_000)
      const harvest = isInt(answer.harvest, 0, 10_000_000_000)
      const irrigation = isInt(answer.irrigation, 0, 100)
      return kind === null || income === null || debt === null || grams === null || harvest === null || irrigation === null
        ? null
        : { t: 'zakat', kind, income, debt, grams, harvest, irrigation }
    }
    case 'fitrah': {
      const qty = isInt(answer.qty, 0, 10_000)
      const list = names(answer.names)
      return qty === null || list === null ? null : { t: 'fitrah', qty, names: list }
    }
    default:
      return null
  }
}

/** The variant ids, in the type cards' order. */
export const FORM_TYPES = ['preset-card', 'preset-list', 'bebas', 'paket', 'multi', 'qurban', 'zakat', 'fitrah'] as const
export type FormType = (typeof FORM_TYPES)[number]


export const FORM_TYPE_META: Record<FormType, { label: string; desc: string }> = {
  'preset-card': { label: 'Nominal pilihan', desc: 'Tombol nominal dalam kotak, plus nominal lain.' },
  'preset-list': { label: 'Nominal berlabel', desc: 'Daftar nominal dengan keterangan, misal “santunan satu anak”.' },
  bebas: { label: 'Nominal bebas', desc: 'Donatur mengetik sendiri nominalnya.' },
  paket: { label: 'Paket', desc: 'Satu paket berharga tetap, donatur memilih jumlahnya.' },
  multi: { label: 'Multi paket', desc: 'Beberapa paket sekaligus, masing-masing dengan jumlahnya.' },
  qurban: { label: 'Qurban', desc: 'Pilih hewan dan bagian, isi nama pequrban.' },
  zakat: { label: 'Kalkulator zakat', desc: 'Menghitung zakat dari harta, dengan nisab.' },
  fitrah: { label: 'Zakat fitrah', desc: 'Nilai per jiwa dikali jumlah jiwa.' },
}

/** The qurban shares the legacy form offered (INVENTORY 3.7). */
export const QURBAN_SHARES = ['1', '1/7', '1/9', '1/10'] as const
export type QurbanShare = (typeof QURBAN_SHARES)[number]

/** The package units the prototype offers. */
export const PAKET_UNITS = ['paket', 'orang', 'box', 'porsi'] as const

/** The zakat kinds (INVENTORY 3.4: agriculture is a calculator subtype). */
export const ZAKAT_KINDS = ['penghasilan', 'maal', 'perdagangan', 'perusahaan', 'emas', 'pertanian'] as const
export type ZakatKind = (typeof ZAKAT_KINDS)[number]

export const ZAKAT_KIND_META: Record<ZakatKind, { label: string; a?: string; b?: string; monthly?: boolean }> = {
  penghasilan: { label: 'Penghasilan', a: 'Penghasilan per bulan', b: 'Cicilan / kebutuhan pokok per bulan', monthly: true },
  maal: { label: 'Maal', a: 'Harta tersimpan setahun', b: 'Utang jatuh tempo' },
  perdagangan: { label: 'Perdagangan', a: 'Aset lancar dan keuntungan setahun', b: 'Utang dagang jatuh tempo' },
  perusahaan: { label: 'Perusahaan', a: 'Aset lancar perusahaan', b: 'Kewajiban lancar' },
  emas: { label: 'Emas' },
  pertanian: { label: 'Pertanian' },
}

/** The custom `angka` answers as formula inputs: the key is the field's formula name, the value the parsed amount in
 *  the currency's stored unit. An invalid or missing answer is skipped — the preview then hides the formula row, and
 *  the checkout has validated the answers before it computes. */
export function angkaAnswers(fields: FormField[], answers: Record<string, string>, currency: Currency): Record<string, bigint> {
  const out: Record<string, bigint> = {}
  for (const field of fields) {
    if (field.type !== 'angka') continue
    const key = fieldKey(field.label)
    const parsed = parseAmount(answers[key] ?? '', currency)
    if (parsed !== null) out[key] = parsed
  }
  return out
}

/** The allocation titles the form text can carry (the prototype's select). */
export const FORM_ALLOCS = ['Donasi', 'Infak', 'Sedekah', 'Zakat', 'Qurban'] as const
export type FormAlloc = (typeof FORM_ALLOCS)[number]

/** One extra donor field. An `angka` field's answer feeds the total formula under its key. */
export const FIELD_TYPE_LABELS: Record<FormField['type'], string> = { angka: 'Angka', teks: 'Teks singkat', pilihan: 'Pilihan' }
export type FormField = { label: string; type: 'angka' | 'teks' | 'pilihan'; req: boolean; options: string[] }

/** The donor-facing options and the form's texts; empty text falls back to the built-in default. */
export type FormDonor = {
  sapaan: boolean
  sapaanOptions: string
  anonim: boolean
  anonimLabel: string
  doa: boolean
  email: boolean
  login: boolean
}
export type FormTexts = { title: string; alloc: FormAlloc; intro: string; info: string; button: string }

/** The per-variant configuration. Amounts are integers in the campaign currency's stored unit. */
export type FormConfig =
  | { kind: 'preset-card'; amounts: { n: number; pop: boolean }[]; other: boolean; min: number | null; max: number | null }
  | { kind: 'preset-list'; amounts: { n: number; l: string; pop: boolean }[]; other: boolean; min: number | null; max: number | null }
  | { kind: 'bebas'; min: number | null; max: number | null; suggest: number | null }
  | { kind: 'paket'; name: string; price: number; unit: (typeof PAKET_UNITS)[number]; max: number | null }
  | { kind: 'multi'; items: { l: string; n: number }[]; max: number | null }
  | { kind: 'qurban'; animals: { l: string; share: QurbanShare; n: number }[] }
  | { kind: 'zakat'; gold: number; grain: number; kinds: ZakatKind[] }
  | { kind: 'fitrah'; price: number; max: number | null }

/** The whole stored form: the variant, its configuration, the donor side, and the texts. */
export type FormSpec = {
  type: FormType
  config: FormConfig
  donor: FormDonor
  fields: FormField[]
  formula: { on: boolean; expr: string } | null
  texts: FormTexts
}

/** The default configuration a new campaign of each variant starts from (the prototype's examples). */
export const FORM_DEFAULTS: Record<FormType, FormConfig> = {
  'preset-card': { kind: 'preset-card', amounts: [{ n: 50000, pop: false }, { n: 100000, pop: false }, { n: 250000, pop: true }, { n: 500000, pop: false }, { n: 1000000, pop: false }], other: true, min: 10000, max: 100000000 },
  'preset-list': { kind: 'preset-list', amounts: [{ n: 25000, l: 'Sedekah subuh', pop: false }, { n: 100000, l: 'Satu paket buka puasa', pop: true }, { n: 350000, l: 'Santunan satu anak', pop: false }, { n: 1000000, l: 'Beasiswa satu bulan', pop: false }], other: true, min: 10000, max: 100000000 },
  bebas: { kind: 'bebas', min: 10000, max: 100000000, suggest: 100000 },
  paket: { kind: 'paket', name: 'Paket santunan', price: 250000, unit: 'paket', max: 20 },
  multi: { kind: 'multi', items: [{ l: 'Paket sembako', n: 150000 }, { l: 'Paket buka puasa', n: 35000 }, { l: 'Al-Qur’an & iqro', n: 85000 }], max: 20 },
  qurban: { kind: 'qurban', animals: [{ l: 'Kambing', share: '1', n: 2800000 }, { l: 'Sapi', share: '1/7', n: 3150000 }] },
  zakat: { kind: 'zakat', gold: 1350000, grain: 6500, kinds: ['penghasilan', 'maal', 'perdagangan', 'emas', 'pertanian'] },
  fitrah: { kind: 'fitrah', price: 40000, max: 20 },
}

export const DEFAULT_DONOR: FormDonor = { sapaan: true, sapaanOptions: 'Bapak, Ibu, Kak', anonim: true, anonimLabel: 'Hamba Allah', doa: true, email: false, login: false }
export const DEFAULT_TEXTS: FormTexts = { title: 'Pilih nominal donasi', alloc: 'Donasi', intro: '', info: '', button: 'Donasi sekarang' }

/** The formula name an `angka` field's answer is reachable under (the prototype's `keyOf`). */
export const fieldKey = (label: string) =>
  label.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

/** Money bounds for one configuration value: non-negative, under int64, and under a sane 10^13 ceiling. */
export const MONEY_LIMIT = 10_000_000_000_000
export const moneyOk = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MONEY_LIMIT

// ---- The total formula (INVENTORY 3.11): the legacy arithmetic subset, parsed — never eval'd (DESIGN §3).

export type FormulaError = string

interface Token { t: 'num' | 'name' | 'op' | 'lparen' | 'rparen'; v: string }

const tokenize = (src: string): Token[] | FormulaError => {
  const tokens: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (c >= '0' && c <= '9' || c === '.') {
      const m = /^\d+(?:\.\d+)?/.exec(src.slice(i))
      if (!m) return 'Angka tidak lengkap.'
      tokens.push({ t: 'num', v: m[0] }); i += m[0].length; continue
    }
    if (/[a-z_]/.test(c)) {
      const m = /^[a-z_][a-z0-9_]*/.exec(src.slice(i))!
      tokens.push({ t: 'name', v: m[0] }); i += m[0].length; continue
    }
    if ('+-*/'.includes(c)) { tokens.push({ t: 'op', v: c }); i++; continue }
    if (c === '(') { tokens.push({ t: 'lparen', v: c }); i++; continue }
    if (c === ')') { tokens.push({ t: 'rparen', v: c }); i++; continue }
    return `Tanda “${c}” tidak diizinkan.`
  }
  return tokens
}

// ---- Exact arithmetic for the totals (DESIGN §3: no unsafe JS number ever becomes money).

/** A rational number: exact bigint numerator over a positive bigint denominator, kept in lowest terms. */
type Rat = { n: bigint; d: bigint }

const gcd = (a: bigint, b: bigint): bigint => { while (b) { [a, b] = [b, a % b] } return a }

const rat = (n: bigint, d: bigint): Rat => {
  if (d === 0n) throw new RangeError('division by zero')
  if (d < 0n) { n = -n; d = -d }
  const g = gcd(n < 0n ? -n : n, d) || 1n
  return { n: n / g, d: d / g }
}

const ratAdd = (a: Rat, b: Rat) => rat(a.n * b.d + b.n * a.d, a.d * b.d)
const ratSub = (a: Rat, b: Rat) => rat(a.n * b.d - b.n * a.d, a.d * b.d)
const ratMul = (a: Rat, b: Rat) => rat(a.n * b.n, a.d * b.d)
const ratDiv = (a: Rat, b: Rat) => rat(a.n * b.d, a.d * b.n)

/** A formula literal: digits with at most one decimal point. */
const ratOfLiteral = (literal: string): Rat => {
  const dot = literal.indexOf('.')
  return dot === -1 ? { n: BigInt(literal), d: 1n } : rat(BigInt(literal.slice(0, dot) + literal.slice(dot + 1)), 10n ** BigInt(literal.length - dot - 1))
}

/** Rounds a rational half away from zero (2.5 → 3, -2.5 → -3), the same rule as money.ts `share`. */
const ratRound = (a: Rat): bigint => {
  const negative = a.n < 0n
  const magnitude = negative ? -a.n : a.n
  const rounded = (magnitude * 2n + a.d) / (a.d * 2n)
  return negative ? -rounded : rounded
}

/**
 * Parses and evaluates the formula with the given variable values, exactly, in bigint rationals: usual precedence,
 * unary minus, division by zero refused, the result rounded once at the end. The editor's live evaluation, the public
 * box and the server's authoritative checkout share these semantics, so the preview can never drift from the charge.
 * Returns the error message the editor shows when the formula cannot be used.
 */
export function evalFormula(src: string, vars: Record<string, bigint>): bigint | FormulaError {
  const normalized = src.trim().toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  if (!normalized) return 'Tulis rumusnya, atau matikan pilihan ini.'
  const tokens = tokenize(normalized)
  if (typeof tokens === 'string') return tokens
  let p = 0
  const peek = () => tokens[p]
  const atom = (): Rat | FormulaError => {
    const t = tokens[p++]
    if (!t) return 'Rumus belum lengkap.'
    if (t.t === 'lparen') return sum()
    if (t.t === 'op' && t.v === '-') { const v = atom(); return typeof v === 'string' ? v : { n: -v.n, d: v.d } }
    if (t.t === 'num') return ratOfLiteral(t.v)
    if (t.t === 'name') return t.v in vars ? { n: vars[t.v]!, d: 1n } : `“${t.v}” tidak ada. Klik salah satu nama di atas untuk menyisipkannya.`
    return `Tanda “${t.v}” tidak diizinkan.`
  }
  const product = (): Rat | FormulaError => {
    const first = atom(); if (typeof first === 'string') return first
    let v = first
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op' || (t.v !== '*' && t.v !== '/')) return v
      p++
      const r = atom(); if (typeof r === 'string') return r
      if (t.v === '/' && r.n === 0n) return 'Pembagian dengan nol.'
      v = t.v === '*' ? ratMul(v, r) : ratDiv(v, r)
    }
  }
  const sum = (): Rat | FormulaError => {
    const first = product(); if (typeof first === 'string') return first
    let v = first
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op' || (t.v !== '+' && t.v !== '-')) return v
      p++
      const r = product(); if (typeof r === 'string') return r
      v = t.v === '+' ? ratAdd(v, r) : ratSub(v, r)
    }
  }
  const result = sum()
  if (typeof result === 'string') return result
  if (p < tokens.length) return `Tanda “${tokens[p].v}” tidak diharapkan.`
  return ratRound(result)
}

/** Validates the formula's shape without values: syntax, allowed names, and no literal division by zero. */
export function formulaOk(src: string, allowedNames: readonly string[]): FormulaError | null {
  const normalized = src.trim().toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  if (!normalized) return 'Tulis rumusnya, atau matikan pilihan ini.'
  const tokens = tokenize(normalized)
  if (typeof tokens === 'string') return tokens
  // Walk the token stream with the same grammar, tracking names and refusing `x / 0`.
  let depth = 0
  let expectAtom = true
  let prev: Token | null = null
  for (const t of tokens) {
    if (t.t === 'lparen') { depth++; expectAtom = true; prev = t; continue }
    if (t.t === 'rparen') {
      depth--
      if (depth < 0) return 'Kurung tutup berlebih.'
      if (!prev || prev.t === 'op' || prev.t === 'lparen') return 'Rumus belum lengkap.'
      expectAtom = false; prev = t; continue
    }
    if (t.t === 'num') {
      if (!expectAtom) return `Tanda “${t.v}” tidak diharapkan.`
      expectAtom = false; prev = t; continue
    }
    if (t.t === 'name') {
      if (!expectAtom) return `Tanda “${t.v}” tidak diharapkan.`
      if (!allowedNames.includes(t.v)) return `“${t.v}” tidak ada. Klik salah satu nama di atas untuk menyisipkannya.`
      expectAtom = false; prev = t; continue
    }
    // operator
    if (t.t === 'op') {
      if (t.v !== '-' && expectAtom) return 'Rumus belum lengkap.'
      if (t.v === '/') {
        // a literal zero right after a slash is refused at save time; other zero divisors surface at use.
        const idx = tokens.indexOf(t)
        const next = tokens[idx + 1]
        if (next && next.t === 'num' && Number(next.v) === 0) return 'Pembagian dengan nol.'
      }
      expectAtom = true; prev = t; continue
    }
    return 'Rumus belum lengkap.'
  }
  if (depth > 0) return 'Kurung tutup kurang.'
  if (expectAtom) return 'Rumus belum lengkap.'
  return null
}

// ---- The variants' arithmetic, server-authoritative (DESIGN §3): the box and the preview call this same function,
// so what the donor sees is exactly what the server charges. Money answers arrive as canonical decimal strings and
// every amount is a bigint in the campaign currency's stored unit.

/** One line of the donation: what the invoice's item list shows. Amounts are stored units. */
export type VariantLine = { label: string; qty: number; unit: bigint; total: bigint }

/** A beneficiary the donation is made for: a qurban share ("1", "1/7"…) or a fitrah soul (share null). */
export type Beneficiary = { name: string; share: string | null }

/** One row of the calculator's breakdown, already formatted for display. */
export type VariantRow = { label: string; value: string }

/** What the donor answered for one variant. Money answers are canonical decimal strings ("" = not filled). */
export type VariantAnswer =
  | { t: 'preset'; preset: number | null; custom: string }
  | { t: 'bebas'; amount: string }
  | { t: 'paket'; qty: number }
  | { t: 'multi'; qtys: number[] }
  | { t: 'qurban'; animal: number; qty: number; names: string[] }
  | { t: 'zakat'; kind: ZakatKind; income: string; debt: string; grams: number; harvest: number; irrigation: number }
  | { t: 'fitrah'; qty: number; names: string[] }

export type VariantOk = {
  /** The variant's total before the form's total formula (which `applyFormula` combines it with). */
  total: bigint
  lines: VariantLine[]
  beneficiaries: Beneficiary[]
  /** The zakat kinds say it: below the nisab the zakat is 0 and there is nothing to donate through this form. */
  belowNisab: boolean
  rows: VariantRow[]
}
export type VariantResult = { ok: true } & VariantOk | { ok: false; error: string }

const NAME_LIMIT = 120

const nameOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name && name.length <= NAME_LIMIT ? name : null
}

/** The zakat computation proper (INVENTORY 3.4): exact bigint arithmetic over the evidenced parameters — the nisab
 *  of 85 g of gold (yearly; ÷ 12 monthly for income), the 2.5% rate as 1/40, and agriculture on 653 kg of grain
 *  with 5% for costlier irrigation and 10% for rain-fed. Pure. */
export function zakatOf(config: Extract<FormConfig, { kind: 'zakat' }>, kind: ZakatKind, input: { income: bigint; debt: bigint; grams: number; harvest: number; irrigation: number }, format: (units: bigint) => string): VariantOk {
  const fail = (): VariantOk => ({ total: 0n, lines: [], beneficiaries: [], belowNisab: true, rows: [] })
  if (kind === 'pertanian') {
    const value = BigInt(input.harvest) * BigInt(config.grain)
    if (input.harvest < 653) return { ...fail(), rows: [{ label: 'Nilai panen', value: format(value) }, { label: 'Nisab', value: '653 kg gabah' }, { label: `Zakat ${input.irrigation}%`, value: format(0n) }] }
    const zakat = share(value, BigInt(input.irrigation), 100n)!
    return { total: zakat, lines: [], beneficiaries: [], belowNisab: false, rows: [
      { label: 'Nilai panen', value: format(value) }, { label: 'Nisab', value: '653 kg gabah' },
      { label: `Zakat ${input.irrigation}%`, value: format(zakat) }] }
  }
  if (kind === 'emas') {
    const value = BigInt(input.grams) * BigInt(config.gold)
    if (input.grams < 85) return { ...fail(), rows: [{ label: 'Nilai emas', value: format(value) }, { label: 'Nisab', value: '85 g emas' }, { label: 'Zakat 2,5%', value: format(0n) }] }
    const zakat = share(value, 1n, 40n)!
    return { total: zakat, lines: [], beneficiaries: [], belowNisab: false, rows: [
      { label: 'Nilai emas', value: format(value) }, { label: 'Nisab', value: '85 g emas' }, { label: 'Zakat 2,5%', value: format(zakat) }] }
  }
  const base = input.income > input.debt ? input.income - input.debt : 0n
  const nisab = kind === 'penghasilan' ? share(BigInt(config.gold) * 85n, 1n, 12n)! : BigInt(config.gold) * 85n
  const zakat = base < nisab ? 0n : share(base, 1n, 40n)!
  return { total: zakat, lines: [], beneficiaries: [], belowNisab: base < nisab, rows: [
    { label: 'Harta bersih', value: format(base) },
    { label: kind === 'penghasilan' ? 'Nisab bulanan (85 g emas ÷ 12)' : 'Nisab tahunan (85 g emas)', value: format(nisab) },
    { label: 'Zakat 2,5%', value: format(zakat) }] }
}

/** The donor-facing note when the zakat lands below the nisab: nothing is due, the breakdown still shows. */
export const belowNisabMessage = (currency: Currency) => `Di bawah nisab: zakat ${displayAmount(0n, currency)}. Anda tetap bisa berinfak.`

/**
 * Computes one variant's donation from the donor's answer. This is the arithmetic the server charges by; the box and
 * the editor's preview only display its result. Returns the error the donor sees when the answer is incomplete or
 * out of range. A zakat below the nisab is `ok` with total 0 and `belowNisab` set: the caller refuses it with
 * `belowNisabMessage`. Pure.
 */
export function computeVariant(config: FormConfig, answer: VariantAnswer, currency: Currency): VariantResult {
  const show = (units: bigint) => displayAmount(units, currency)
  const parse = (value: string) => parseAmount(value, currency)
  switch (config.kind) {
    case 'preset-card': case 'preset-list': {
      const custom = answer.t === 'preset' ? answer.custom.trim() : ''
      if (custom) {
        if (!config.other) return { ok: false, error: 'Nominal lain sedang ditutup. Pilih salah satu nominal.' }
        const units = parse(custom)
        if (units === null || units <= 0n) return { ok: false, error: `Nominal ${custom} tidak valid.` }
        if (config.min !== null && units < BigInt(config.min)) return { ok: false, error: `Minimal ${show(BigInt(config.min))}.` }
        if (config.max !== null && units > BigInt(config.max)) return { ok: false, error: `Maksimal ${show(BigInt(config.max))}.` }
        return { ok: true, total: units, lines: [{ label: 'Donasi', qty: 1, unit: units, total: units }], beneficiaries: [], belowNisab: false, rows: [] }
      }
      const preset = answer.t === 'preset' ? answer.preset : null
      if (preset === null) return { ok: false, error: 'Pilih nominal donasi.' }
      const row = config.amounts.find(a => a.n === preset)
      if (!row) return { ok: false, error: 'Pilih salah satu nominal yang tersedia.' }
      const label = 'l' in row ? String(row.l) : 'Donasi'
      return { ok: true, total: BigInt(row.n), lines: [{ label, qty: 1, unit: BigInt(row.n), total: BigInt(row.n) }], beneficiaries: [], belowNisab: false, rows: [] }
    }
    case 'bebas': {
      const raw = answer.t === 'bebas' ? answer.amount.trim() : ''
      const units = raw ? parse(raw) : null
      if (!raw || units === null || units <= 0n) return { ok: false, error: raw ? `Nominal ${raw} tidak valid.` : 'Isi nominal donasi.' }
      if (config.min !== null && units < BigInt(config.min)) return { ok: false, error: `Minimal ${show(BigInt(config.min))}.` }
      if (config.max !== null && units > BigInt(config.max)) return { ok: false, error: `Maksimal ${show(BigInt(config.max))}.` }
      return { ok: true, total: units, lines: [{ label: 'Donasi', qty: 1, unit: units, total: units }], beneficiaries: [], belowNisab: false, rows: [] }
    }
    case 'paket': {
      const qty = answer.t === 'paket' ? answer.qty : 0
      if (!Number.isSafeInteger(qty) || qty < 1) return { ok: false, error: 'Isi jumlah paket.' }
      if (config.max !== null && qty > config.max) return { ok: false, error: `Maksimal ${config.max} ${config.unit}.` }
      const total = BigInt(qty) * BigInt(config.price)
      return { ok: true, total, lines: [{ label: config.name, qty, unit: BigInt(config.price), total }], beneficiaries: [], belowNisab: false, rows: [] }
    }
    case 'multi': {
      const qtys = answer.t === 'multi' ? answer.qtys : []
      if (!Array.isArray(qtys) || qtys.length !== config.items.length) return { ok: false, error: 'Jumlah paket tidak lengkap.' }
      if (qtys.some(q => !Number.isSafeInteger(q) || q < 0)) return { ok: false, error: 'Jumlah paket tidak valid.' }
      const max = config.max
      if (max !== null && qtys.some(q => q > max)) return { ok: false, error: `Maksimal ${max} per paket.` }
      const lines: VariantLine[] = []
      config.items.forEach((item, i) => {
        if (qtys[i]! > 0) lines.push({ label: item.l, qty: qtys[i]!, unit: BigInt(item.n), total: BigInt(qtys[i]!) * BigInt(item.n) })
      })
      if (!lines.length) return { ok: false, error: 'Pilih jumlah salah satu paket.' }
      return { ok: true, total: lines.reduce((sum, line) => sum + line.total, 0n), lines, beneficiaries: [], belowNisab: false, rows: [] }
    }
    case 'qurban': {
      if (answer.t !== 'qurban') return { ok: false, error: 'Pilih hewan qurban.' }
      const animal = config.animals[answer.animal]
      if (!animal) return { ok: false, error: 'Pilih salah satu hewan qurban.' }
      const qty = answer.qty
      if (!Number.isSafeInteger(qty) || qty < 1) return { ok: false, error: 'Isi jumlah.' }
      if (qty > 100) return { ok: false, error: 'Maksimal 100 sekaligus. Pisahkan menjadi beberapa donasi.' }
      if (!Array.isArray(answer.names) || answer.names.length !== qty) return { ok: false, error: `Isi ${qty} nama pequrban.` }
      const names: Beneficiary[] = []
      for (const raw of answer.names) {
        const name = nameOf(raw)
        if (!name) return { ok: false, error: 'Setiap pequrban perlu namanya.' }
        names.push({ name, share: animal.share })
      }
      const total = BigInt(qty) * BigInt(animal.n)
      const unit = animal.share === '1' ? 'ekor' : 'bagian'
      return { ok: true, total, lines: [{ label: `${animal.l} (${animal.share === '1' ? 'utuh' : animal.share})`, qty, unit: BigInt(animal.n), total }], beneficiaries: names, belowNisab: false, rows: [] }
    }
    case 'zakat': {
      if (answer.t !== 'zakat') return { ok: false, error: 'Isi kalkulator zakat.' }
      if (!config.kinds.includes(answer.kind)) return { ok: false, error: 'Pilih salah satu jenis zakat.' }
      const income = parse(answer.income), debt = parse(answer.debt)
      if (income === null || income < 0n || debt === null || debt < 0n) return { ok: false, error: 'Isi harta dan kewajiban dengan angka yang valid.' }
      if (!Number.isSafeInteger(answer.grams) || answer.grams < 0 || !Number.isSafeInteger(answer.harvest) || answer.harvest < 0) return { ok: false, error: 'Isi dengan angka yang valid.' }
      if (answer.irrigation !== 5 && answer.irrigation !== 10) return { ok: false, error: 'Pilih jenis pengairan.' }
      const result = zakatOf(config, answer.kind, { income, debt, grams: answer.grams, harvest: answer.harvest, irrigation: answer.irrigation }, show)
      return { ok: true, ...result }
    }
    case 'fitrah': {
      if (answer.t !== 'fitrah') return { ok: false, error: 'Isi jumlah jiwa.' }
      const qty = answer.qty
      if (!Number.isSafeInteger(qty) || qty < 1) return { ok: false, error: 'Isi jumlah jiwa.' }
      if (config.max !== null && qty > config.max) return { ok: false, error: `Maksimal ${config.max} jiwa.` }
      if (!Array.isArray(answer.names) || answer.names.length !== qty) return { ok: false, error: `Isi ${qty} nama.` }
      const names: Beneficiary[] = []
      for (const raw of answer.names) {
        const name = nameOf(raw)
        if (!name) return { ok: false, error: 'Setiap jiwa perlu namanya.' }
        names.push({ name, share: null })
      }
      const total = BigInt(qty) * BigInt(config.price)
      return { ok: true, total, lines: [{ label: 'Zakat fitrah', qty, unit: BigInt(config.price), total }], beneficiaries: names, belowNisab: false, rows: [] }
    }
  }
}

/**
 * The form's total formula over the variant's total and the donor's `angka` answers (INVENTORY 3.11): exact bigint
 * rationals, rounded once. Off or absent leaves the variant's total. The caller checks the result's range.
 */
export function applyFormula(formula: { on: boolean; expr: string } | null, total: bigint, answers: Record<string, bigint>): bigint | FormulaError {
  if (!formula?.on) return total
  return evalFormula(formula.expr, { total, ...answers })
}

/** Legacy form type 9 (INVENTORY 3.9) has no variant here: imports archive it as an exception (phase 9). */
export const LEGACY_UNSUPPORTED_TYPE = 9

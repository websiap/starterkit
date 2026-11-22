// The eight donation form variants (INVENTORY 3.1–3.8, the prototype's "Formulir donasi"). Pure data and the
// formula parser, shared by the server (validation, later the authoritative checkout arithmetic) and the browser
// (the editor and its preview). No server or browser imports here.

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

/**
 * Parses and evaluates the formula with the given variable values (Numbers; the preview and the server's sample
 * evaluation share these semantics: usual precedence, unary minus, division by zero refused, result rounded once
 * at the end). Returns the error message the editor shows when the formula cannot be used.
 */
export function evalFormula(src: string, vars: Record<string, number>): number | FormulaError {
  const normalized = src.trim().toLowerCase().replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  if (!normalized) return 'Tulis rumusnya, atau matikan pilihan ini.'
  const tokens = tokenize(normalized)
  if (typeof tokens === 'string') return tokens
  let p = 0
  const peek = () => tokens[p]
  const atom = (): number | FormulaError => {
    const t = tokens[p++]
    if (!t) return 'Rumus belum lengkap.'
    if (t.t === 'lparen') return sum()
    if (t.t === 'op' && t.v === '-') { const v = atom(); return typeof v === 'string' ? v : -v }
    if (t.t === 'num') return Number(t.v)
    if (t.t === 'name') return t.v in vars ? vars[t.v] : `“${t.v}” tidak ada. Klik salah satu nama di atas untuk menyisipkannya.`
    return `Tanda “${t.v}” tidak diizinkan.`
  }
  const product = (): number | FormulaError => {
    const first = atom(); if (typeof first === 'string') return first
    let v = first
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op' || (t.v !== '*' && t.v !== '/')) return v
      p++
      const r = atom(); if (typeof r === 'string') return r
      if (t.v === '/' && r === 0) return 'Pembagian dengan nol.'
      v = t.v === '*' ? v * r : v / r
    }
  }
  const sum = (): number | FormulaError => {
    const first = product(); if (typeof first === 'string') return first
    let v = first
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op' || (t.v !== '+' && t.v !== '-')) return v
      p++
      const r = product(); if (typeof r === 'string') return r
      v = t.v === '+' ? v + r : v - r
    }
  }
  const result = sum()
  if (typeof result === 'string') return result
  if (p < tokens.length) return `Tanda “${tokens[p].v}” tidak diharapkan.`
  return Math.round(result)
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

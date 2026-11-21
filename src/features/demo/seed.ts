// Demo data: a year (or `months`) of a made-up business, entered through the app's own HTTP API in date order, so every
// rule, posting, and stock movement is the real one. The same code seeds a local or remote Worker (`scripts/seed.ts`,
// through fetch) and runs in the tests (through `call()`). Pure: no React, Hono, database, or `cloudflare:*` imports.
import { BUSINESSES, CITIES, FIRST_NAMES, LAST_NAMES, STREETS, type Business, type BusinessKey, type CatalogItem } from './catalog'

export type Send = (path: string, method?: string, body?: unknown) => Promise<{ status: number; body: unknown }>
export type SeedOptions = {
  business: BusinessKey
  /** Whole months before the current one; the books start on the first day of the earliest. */
  months: number
  /** The last day with data (the business's today), `YYYY-MM-DD`. */
  today: string
  /** The same seed and today give the same data. */
  seed: number
  log?: (message: string) => void
}
export type SeedSummary = { business: BusinessKey; from: string; to: string; requests: number; counts: Record<string, number> }

type Row = Record<string, unknown> & { id: number }
type Account = { id: number; code: string; type: string; system_key: string | null; children: number }

/** mulberry32: small, fast, and the same everywhere. */
class Random {
  #state: number
  constructor(seed: number) { this.#state = seed >>> 0 }
  next(): number {
    let t = (this.#state += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  int(min: number, max: number): number { return min + Math.floor(this.next() * (max - min + 1)) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]! }
  weighted<T>(list: readonly T[], weight: (value: T) => number): T {
    const total = list.reduce((sum, value) => sum + weight(value), 0)
    let at = this.next() * total
    for (const value of list) { at -= weight(value); if (at < 0) return value }
    return list[list.length - 1]!
  }
  /** How many events happen in a day at `rate` per day (Poisson, small rates). */
  count(rate: number): number {
    let n = 0
    for (let p = Math.exp(-rate), s = p, u = this.next(); u > s; n++) { p *= rate / (n + 1); s += p }
    return n
  }
  /** Rounded to `step` (prices and amounts look typed by a person). */
  amount([min, max]: [number, number], step = 1000): number { return Math.round(this.int(min, max) / step) * step }
}

// ---- Dates (strings, UTC arithmetic) ----

const toDate = (day: string) => new Date(`${day}T00:00:00Z`)
const fromDate = (date: Date) => date.toISOString().slice(0, 10)
export const addDays = (day: string, n: number) => { const d = toDate(day); d.setUTCDate(d.getUTCDate() + n); return fromDate(d) }
const addMonths = (day: string, n: number) => { const d = toDate(day); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return fromDate(d) }
const weekday = (day: string) => toDate(day).getUTCDay()
const dayOf = (day: string) => Number(day.slice(8, 10))
const monthOf = (day: string) => day.slice(0, 7)
const monthEnd = (day: string) => addDays(addMonths(day, 1), -1)
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const monthName = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`
/** `2026-03-05` → `05/03/2026`, as a bank statement prints it. */
const statementDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`
/** 1234567 → `1.234.567,00`. */
const statementAmount = (amount: number) => `${amount < 0 ? '-' : ''}${String(Math.abs(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},00`

const slug = (text: string) => text.toLowerCase().replace(/^(pt|cv|ud|bapak|ibu)\s+/, '').replace(/[^a-z0-9]+/g, '')

export async function seedDemo(send: Send, options: SeedOptions): Promise<SeedSummary> {
  const business: Business = BUSINESSES[options.business]
  const random = new Random(options.seed)
  const log = options.log ?? (() => {})
  const counts: Record<string, number> = {}
  let requests = 0
  const count = (what: string, n = 1) => { counts[what] = (counts[what] ?? 0) + n }

  /** One API call; anything but 2xx stops the seed with the server's message. */
  async function api<T = Row>(path: string, method = 'GET', body?: unknown): Promise<T> {
    requests++
    const { status, body: answer } = await send(path, method, body)
    if (status >= 400) {
      const problem = answer as { error?: string; field?: string } | null
      throw new Error(`${method} ${path} → ${status}: ${problem?.error ?? JSON.stringify(answer)}${problem?.field ? ` (${problem.field})` : ''}`)
    }
    return answer as T
  }
  /** The record a create answers with (`{ invoice }`, `{ payment }`, ...). */
  const created = (answer: unknown): Row => Object.values(answer as Record<string, unknown>).find((value): value is Row => !!value && typeof value === 'object' && 'id' in value)!

  // ---- Books ----

  const state = await api<{ books: unknown; today: string }>('/api/ledger/books')
  if (state.books) throw new Error('Pembukuan sudah disiapkan. Seed hanya mengisi database yang masih kosong.')
  const today = options.today
  const start = addMonths(today, -options.months)
  await api('/api/admin/ledger/setup', 'POST', { baseCurrency: 'IDR', booksStartDate: start, fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: business.key })
  await api('/api/admin/settings/site', 'PUT', { changes: { 'site.title': business.name } })
  await api('/api/admin/settings/business', 'PUT', { changes: { 'business.address': business.address, 'business.phone': business.phone, 'business.email': business.email, 'business.npwp': business.npwp, 'business.bank': business.bank, 'business.footer': business.footer } })
  log(`${business.name}: pembukuan mulai ${start}, data sampai ${today}`)

  if (business.key === 'jasa') {
    await api('/api/ledger/accounts', 'POST', { code: '5-10100', name: 'Biaya Subkontraktor', type: 'cost-of-goods-sold' })
  }
  const accounts = (await api<{ items: Account[] }>('/api/ledger/accounts')).items
  const account = (code: string) => accounts.find((a) => a.code === code)
  const must = (code: string) => { const found = account(code); if (!found) throw new Error(`Akun ${code} tidak ada di template ${business.key}.`); return found.id }
  const system = (key: string) => accounts.find((a) => a.system_key === key)!.id
  const cash = must('1-10001')
  const bank = must('1-10002')
  const receivable = system('receivable')
  const payable = system('payable')
  const salesAccount = must(business.key === 'jasa' ? '4-10000' : '4-10100')
  const serviceIncome = must('4-10000')
  const taxes = (await api<{ items: { id: number; code: string }[] }>('/api/tax-rates')).items
  const ppn = taxes.find((t) => t.code === 'PPN11')!.id

  // ---- Master data ----

  /** The named units or categories: the ones the books already have (the default units), the rest created. */
  async function named(path: string, wanted: string[]) {
    const have = new Map((await api<{ items: { id: number; name: string }[] }>(path)).items.map((row) => [row.name.toLowerCase(), row.id]))
    const ids = new Map<string, number>()
    for (const name of wanted) ids.set(name, have.get(name.toLowerCase()) ?? created(await api(path, 'POST', { name })).id)
    return ids
  }
  const units = await named('/api/units', business.units)
  const categories = await named('/api/item-categories', business.categories)

  const person = () => `${random.pick(FIRST_NAMES)} ${random.pick(LAST_NAMES)}`
  const phone = () => `08${random.pick(['12', '13', '21', '22', '57', '77', '78', '95'])}-${random.int(1000, 9999)}-${random.int(1000, 9999)}`
  const npwp = () => Array.from({ length: 16 }, () => random.int(0, 9)).join('')
  const address = (city: string) => `${random.pick(STREETS)} No. ${random.int(1, 180)}\n${city}`

  type Vendor = { id: number; terms: number; taxed: boolean; name: string }
  const vendors: Vendor[] = []
  for (const v of business.vendors) {
    const company = /^(PT|CV|UD)\s/.test(v.name)
    const contact = created(await api('/api/contacts', 'POST', {
      kind: 'vendor', displayName: v.name, companyName: company ? v.name : '', personName: v.person, email: `${slug(v.name)}@example.com`,
      phone: phone(), billingAddress: address(v.city), paymentTermsDays: v.terms, npwp: v.taxed ? npwp() : '',
    }))
    vendors.push({ id: contact.id, terms: v.terms, taxed: v.taxed, name: v.name })
  }
  count('pemasok', vendors.length)

  type Customer = { id: number; name: string; terms: number; taxed: boolean; weight: number; cash: boolean }
  const customers: Customer[] = []
  const names = new Set<string>()
  while (customers.length < business.customerCount) {
    const [prefix, list] = random.pick(business.customerKinds)
    const name = `${prefix} ${random.pick(list)}`
    if (names.has(name)) { if (names.size >= business.customerKinds.reduce((n, [, l]) => n + l.length, 0)) break; continue }
    names.add(name)
    const company = prefix === 'PT' || prefix === 'CV'
    const city = random.pick(CITIES)
    const terms = company ? random.pick([14, 30, 30, 45]) : random.pick([0, 7, 14])
    const contact = created(await api('/api/contacts', 'POST', {
      kind: 'customer', displayName: name, companyName: company ? name : '', personName: person(), email: `${slug(name)}@example.com`,
      phone: phone(), whatsapp: random.chance(0.7) ? phone() : '', billingAddress: address(city), paymentTermsDays: terms, npwp: company ? npwp() : '',
    }))
    customers.push({ id: contact.id, name, terms, taxed: company, weight: company ? random.int(3, 8) : random.int(1, 4), cash: !company && random.chance(0.3) })
  }
  count('pelanggan', customers.length)

  type Item = CatalogItem & { id: number; qty: number; value: number; account: number }
  const items: Item[] = []
  const rawAccount = account('1-10510')?.id
  for (const entry of business.items) {
    const inventory = entry.kind === 'inventory'
    const subcontract = business.key === 'jasa' && entry.cost !== undefined
    const body = {
      kind: entry.kind, code: entry.code, name: entry.name, categoryId: categories.get(entry.category) ?? null, unitId: units.get(entry.unit) ?? null,
      sellable: entry.sell !== undefined, sellPrice: entry.sell ?? 0, sellAccountId: entry.sell === undefined ? null : entry.kind === 'service' && business.key !== 'jasa' ? serviceIncome : salesAccount,
      sellTaxId: null, purchasable: inventory ? entry.cost !== undefined : subcontract, costPrice: entry.cost ?? 0,
      costAccountId: subcontract ? must('5-10100') : null,
      inventoryAccountId: inventory && entry.raw && rawAccount ? rawAccount : null,
      reorderPoint: (entry.reorder ?? 0) * 1000,
    }
    const item = created(await api('/api/items', 'POST', body))
    items.push({ ...entry, id: item.id, qty: 0, value: 0, account: (item.inventory_account_id as number | null) ?? 0 })
  }
  count('barang', items.length)
  const byCode = new Map(items.map((item) => [item.code, item]))
  const stocked = items.filter((item) => item.kind === 'inventory')
  const sellable = items.filter((item) => item.sell !== undefined && !item.retainer && (item.demand ?? 0) > 0)

  // ---- Opening balances and stock ----

  const balances: { accountId: number; contactId: number | null; debit: number; credit: number }[] = []
  const add = (accountId: number, debit: number, credit: number, contactId: number | null = null) => balances.push({ accountId, contactId, debit, credit })
  add(cash, business.opening.cash, 0)
  add(bank, business.opening.bank, 0)
  add(must('1-20000'), business.opening.equipment, 0)
  add(must('1-20100'), 0, business.opening.depreciation)
  if (business.opening.machines) {
    add(must('1-20200'), business.opening.machines, 0)
    add(must('1-20300'), 0, Math.round(business.opening.machines * 0.15))
  }
  // A few customers and vendors already owed money on the first day.
  const openingReceivables = customers.filter((c) => c.terms > 0).slice(0, 4).map((c) => ({ customer: c, amount: random.amount([4_000_000, 18_000_000], 50_000) }))
  for (const { customer, amount } of openingReceivables) add(receivable, amount, 0, customer.id)
  const openingPayables = vendors.filter((v) => v.terms > 0).slice(0, 3).map((v) => ({ vendor: v, amount: random.amount([5_000_000, 25_000_000], 50_000) }))
  for (const { vendor, amount } of openingPayables) add(payable, 0, amount, vendor.id)
  const stock: { itemId: number; quantity: number; value: number }[] = []
  for (const item of stocked) {
    const units = Math.round((item.reorder ?? 10) * (item.raw || !item.bom ? 2.2 : 1.6))
    const unitCost = item.cost ?? Math.round(materialCost(item) * 1.0)
    item.qty = units * 1000
    item.value = units * unitCost
    stock.push({ itemId: item.id, quantity: item.qty, value: item.value })
  }
  // The owner's capital and last years' profit make up the rest, so nothing lands on Ekuitas Saldo Awal.
  const debit = balances.reduce((sum, line) => sum + line.debit, 0) + stock.reduce((sum, line) => sum + line.value, 0)
  const credit = balances.reduce((sum, line) => sum + line.credit, 0)
  const capital = Math.round((debit - credit) * 0.7 / 1_000_000) * 1_000_000
  add(must('3-10000'), 0, capital)
  add(system('retained_earnings'), 0, debit - credit - capital)
  await api('/api/inventory/opening', 'PUT', { version: null, balances, stock: stock.length ? stock : null })
  count('saldo awal')

  /** What the materials of one unit cost on average now (manufacturing). */
  function materialCost(item: CatalogItem): number {
    return (item.bom ?? []).reduce((sum, [code, per]) => {
      const material = business.items.find((m) => m.code === code)!
      const live = byCode?.get(code)
      const unit = live && live.qty > 0 ? live.value / (live.qty / 1000) : material.cost ?? 0
      return sum + unit * per
    }, 0)
  }

  // ---- Running state ----

  let cashBalance = business.opening.cash
  let bankBalance = business.opening.bank
  type Open = { id: number; contactId: number; balance: number; payOn: string | null; date: string; installment: boolean }
  const openInvoices: Open[] = openingReceivables.map(({ customer, amount }) => ({ id: 0, contactId: customer.id, balance: amount, payOn: addDays(start, random.int(5, 40)), date: start, installment: false }))
  const openBills: Open[] = openingPayables.map(({ vendor, amount }) => ({ id: 0, contactId: vendor.id, balance: amount, payOn: addDays(start, random.int(7, 30)), date: start, installment: false }))
  /** Per month: output tax (sales) and input tax (purchases), settled on the 15th of the next month. */
  const vat = new Map<string, { out: number; in: number }>()
  const addVat = (day: string, side: 'out' | 'in', amount: number) => {
    const month = vat.get(monthOf(day)) ?? { out: 0, in: 0 }
    month[side] += amount
    vat.set(monthOf(day), month)
  }
  /** Freelancers bill a project's work a few days after it is invoiced (services). */
  const subcontracts: { day: string; vendor: Vendor; lines: Record<string, unknown>[] }[] = []
  /** Money on the bank account, for the statement of the month before today's. */
  const bankLines: { date: string; description: string; amount: number; balance: number }[] = []
  const toBank = (date: string, description: string, amount: number) => { bankBalance += amount; bankLines.push({ date, description, amount, balance: bankBalance }) }
  const openEstimates: { id: number; contactId: number; lines: unknown[]; date: string; taxed: boolean }[] = []
  const statementFrom = addMonths(today, -1)

  const growth = (day: string) => {
    const index = (toDate(day).getTime() - toDate(start).getTime()) / (toDate(today).getTime() - toDate(start).getTime() || 1)
    const month = Number(day.slice(5, 7))
    return (0.85 + 0.35 * index) * (month === 12 ? 1.25 : month === 1 ? 0.85 : 1)
  }

  /** Lines of a sale from stock on hand (none for an item with too little left). Takes the goods out of the local count. */
  function saleLines(customer: Customer): { lines: Record<string, unknown>[]; net: number } {
    const lines: Record<string, unknown>[] = []
    let net = 0
    const picked = new Set<number>()
    for (let n = random.int(1, business.key === 'jasa' ? 2 : 4); n > 0; n--) {
      const item = random.weighted(sellable, (i) => (picked.has(i.id) ? 0 : i.demand ?? 1))
      if (picked.has(item.id)) continue
      picked.add(item.id)
      let units = customer.id === 0 ? random.int(1, 3) : random.int(...(item.order ?? [1, 3]))
      if (item.kind === 'inventory') {
        units = Math.min(units, Math.floor(item.qty / 1000) - 2)
        if (units < 1) continue
      }
      const price = customer.weight >= 6 && item.kind === 'inventory' ? Math.round(item.sell! * 0.95 / 500) * 500 : item.sell!
      lines.push({ itemId: item.id, accountId: item.kind === 'service' && business.key !== 'jasa' ? serviceIncome : salesAccount, description: item.name, quantity: units * 1000, unitPrice: price, taxRateId: ppn })
      net += units * price
    }
    const delivery = byCode.get('JS-001')
    if (business.key === 'dagang' && delivery && customer.id !== 0 && lines.length && random.chance(0.3)) {
      lines.push({ itemId: delivery.id, accountId: serviceIncome, description: delivery.name, quantity: 1000, unitPrice: delivery.sell!, taxRateId: ppn })
      net += delivery.sell!
    }
    return { lines, net }
  }
  function takeOut(item: Item, quantity: number) {
    const cost = item.qty > 0 ? Math.round(item.value * quantity / item.qty) : 0
    item.qty -= quantity
    item.value -= cost
    return cost
  }

  async function invoice(day: string, customer: Customer, lines: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
    const draft = day > addDays(today, -4) && random.chance(0.15)
    const saved = created(await api('/api/invoices', 'POST', {
      contactId: customer.id, date: day, dueDate: addDays(day, customer.terms), status: draft ? 'draft' : 'posted', lines,
      reference: random.chance(0.3) ? `PO-${random.int(1000, 9999)}` : '', ...extra,
    }))
    count(draft ? 'faktur draf' : 'faktur')
    if (draft) return // a draft moves no stock and posts nothing
    addVat(day, 'out', saved.tax_total as number)
    for (const line of lines) {
      const item = items.find((i) => i.id === line.itemId)
      if (item?.kind === 'inventory') takeOut(item, line.quantity as number)
      if (business.key === 'jasa' && item?.cost !== undefined && item.vendor !== undefined) {
        const vendor = vendors[item.vendor]!
        subcontracts.push({ day: addDays(day, random.int(3, 12)), vendor, lines: [{ itemId: item.id, accountId: must('5-10100'), description: `${item.name} untuk ${customer.name}`, quantity: line.quantity, unitPrice: item.cost, taxRateId: vendor.taxed ? ppn : null }] })
      }
    }
    const total = saved.total as number
    // Most pay around the due date; some late, a few partly or never (they show on the aging).
    const late = random.chance(0.2) ? random.int(5, 30) : random.int(-5, 4)
    const never = random.chance(0.02)
    openInvoices.push({ id: saved.id, contactId: customer.id, balance: total, payOn: never ? null : addDays(day, Math.max(0, customer.terms + late)), date: day, installment: random.chance(0.1) })
  }

  async function receivePayment(day: string, open: Open) {
    const customer = customers.find((c) => c.id === open.contactId)!
    const amount = open.installment ? Math.round(open.balance / 2 / 1000) * 1000 : open.balance
    const toCash = customer.cash
    await api('/api/payments', 'POST', {
      contactId: open.contactId, date: day, depositAccountId: toCash ? cash : bank, amount,
      allocations: [{ invoiceId: open.id || null, amount }], reference: toCash ? '' : `TRF ${random.int(100000, 999999)}`,
    })
    count('pembayaran diterima')
    if (toCash) cashBalance += amount
    else toBank(day, `TRF DARI ${customer.name.toUpperCase()}`, amount)
    open.balance -= amount
    if (open.installment) { open.installment = false; open.payOn = addDays(day, 14) }
  }

  async function bill(day: string, vendor: Vendor, lines: Record<string, unknown>[]) {
    const saved = created(await api('/api/bills', 'POST', { contactId: vendor.id, date: day, dueDate: addDays(day, vendor.terms), status: 'posted', lines, vendorReference: `INV/${random.int(10000, 99999)}`, confirmDuplicate: true }))
    count('tagihan')
    addVat(day, 'in', saved.tax_total as number)
    openBills.push({ id: saved.id, contactId: vendor.id, balance: saved.total as number, payOn: addDays(day, vendor.terms + random.int(-2, 3)), date: day, installment: false })
    return saved
  }

  async function payBill(day: string, open: Open) {
    const vendor = vendors.find((v) => v.id === open.contactId)!
    await api('/api/payments-made', 'POST', { contactId: open.contactId, date: day, paymentAccountId: bank, amount: open.balance, allocations: [{ billId: open.id || null, amount: open.balance }], reference: '' })
    count('pembayaran tagihan')
    toBank(day, `TRF KE ${vendor.name.toUpperCase()}`, -open.balance)
    open.balance = 0
  }

  async function expense(day: string, accountCode: string, description: string, amount: number, from: 'bank' | 'cash', vendor?: Vendor) {
    const accountId = account(accountCode)?.id
    if (!accountId) return
    await api('/api/expenses', 'POST', { date: day, paymentAccountId: from === 'bank' ? bank : cash, contactId: vendor?.id ?? null, reference: '', lines: [{ accountId, description, amount }] })
    count('biaya')
    if (from === 'cash') cashBalance -= amount
    else toBank(day, vendor ? `TRF KE ${vendor.name.toUpperCase()}` : description.toUpperCase(), -amount)
  }

  async function restock(day: string) {
    const due = stocked.filter((item) => item.cost !== undefined && item.vendor !== undefined && item.qty < (item.reorder ?? 0) * 1000)
    const byVendor = new Map<number, Item[]>()
    for (const item of due) byVendor.set(item.vendor!, [...(byVendor.get(item.vendor!) ?? []), item])
    for (const [index, list] of byVendor) {
      const vendor = vendors[index]!
      const lines = list.map((item) => {
        const units = Math.round((item.reorder ?? 10) * random.int(15, 25) / 10)
        const price = Math.round(item.cost! * (1 + (random.next() - 0.4) * 0.06))
        item.qty += units * 1000
        item.value += units * price
        return { itemId: item.id, accountId: item.account, description: item.name, quantity: units * 1000, unitPrice: price, taxRateId: vendor.taxed ? ppn : null }
      })
      await bill(day, vendor, lines)
    }
  }

  async function produce(day: string) {
    const due = stocked.filter((item) => item.bom && item.qty < (item.reorder ?? 0) * 1000 * 1.5)
    if (!due.length) return
    const lines: Record<string, unknown>[] = []
    const used = new Map<string, number>()
    for (const item of due) {
      const units = Math.round((item.reorder ?? 50) * random.int(15, 22) / 10)
      const enough = item.bom!.every(([code, per]) => byCode.get(code)!.qty - (used.get(code) ?? 0) >= Math.round(units * per * 1000))
      if (!enough) continue
      let value = 0
      for (const [code, per] of item.bom!) {
        const material = byCode.get(code)!
        const quantity = Math.round(units * per * 1000)
        used.set(code, (used.get(code) ?? 0) + quantity)
        value += material.qty > 0 ? Math.round(material.value * quantity / material.qty) : 0
      }
      item.qty += units * 1000
      item.value += value
      lines.push({ itemId: item.id, quantityChange: units * 1000, valueChange: value })
    }
    if (!lines.length) return
    for (const [code, quantity] of used) {
      const material = byCode.get(code)!
      takeOut(material, quantity)
      lines.unshift({ itemId: material.id, quantityChange: -quantity, valueChange: null })
    }
    await api('/api/inventory/adjustments', 'POST', { date: day, kind: 'quantity', accountId: must('5-20000'), reason: 'Produksi', memo: 'Pemakaian bahan baku dan hasil produksi', lines })
    count('produksi')
  }

  // ---- Bank rules (before the statement they categorize) ----

  const feeAccount = must('6-10700')
  const interestAccount = must('4-20000')
  await api('/api/bank-rules', 'POST', { name: 'Biaya administrasi bank', accountId: bank, direction: 'out', match: 'all', conditions: [{ field: 'description', op: 'contains', value: 'BIAYA ADM' }], counterAccountId: feeAccount, memo: 'Biaya administrasi bulanan', autoApply: true })
  await api('/api/bank-rules', 'POST', { name: 'Bunga tabungan', accountId: bank, direction: 'in', match: 'all', conditions: [{ field: 'description', op: 'contains', value: 'BUNGA' }], counterAccountId: interestAccount, memo: 'Bunga rekening', autoApply: true })
  await api('/api/bank-rules', 'POST', { name: 'Pajak bunga', accountId: bank, direction: 'out', match: 'all', conditions: [{ field: 'description', op: 'contains', value: 'PAJAK BUNGA' }], counterAccountId: feeAccount, memo: 'Pajak atas bunga', autoApply: true })
  count('aturan bank', 3)

  // ---- Day by day ----

  let lastMonth = ''
  for (let day = start; day <= today; day = addDays(day, 1)) {
    if (monthOf(day) !== lastMonth) { lastMonth = monthOf(day); log(`  ${monthName(day)}… (${requests} permintaan)`) }
    const working = weekday(day) !== 0
    const dom = dayOf(day)
    const end = day === monthEnd(day)

    // Monthly fixed costs.
    for (const cost of business.costs) {
      if (cost.day !== dom) continue
      if (cost.every && Number(day.slice(5, 7)) % cost.every !== 0) continue
      await expense(day, cost.account, `${cost.description} ${monthName(day)}`, random.amount(cost.amount, 10_000), cost.from, cost.vendor === undefined ? undefined : vendors[cost.vendor])
    }
    if (dom === 25) await expense(day, '6-10000', `Gaji karyawan ${monthName(day)}`, Math.round(business.salaries * (0.97 + random.next() * 0.06) / 10_000) * 10_000, 'bank')

    // Retainer clients are billed on the first working day of the month.
    if (business.key === 'jasa' && dom === 1) {
      const retainers = items.filter((i) => i.retainer)
      for (const customer of customers.filter((c) => c.taxed).slice(0, 9)) {
        const service = retainers[customer.id % retainers.length]!
        await invoice(day, customer, [{ itemId: service.id, accountId: salesAccount, description: `${service.name} ${monthName(day)}`, quantity: 1000, unitPrice: service.sell!, taxRateId: ppn }])
      }
    }

    if (working) {
      for (let n = random.count(business.invoicesPerDay * growth(day)); n > 0; n--) {
        const customer = random.weighted(customers, (c) => c.weight)
        const { lines } = saleLines(customer)
        if (lines.length) await invoice(day, customer, lines)
      }
      // Over-the-counter sales of the day.
      if (business.counterSales && random.chance(0.85)) {
        const walkIn: Customer = { id: 0, name: '', terms: 0, taxed: false, weight: 1, cash: true }
        const { lines, net } = saleLines(walkIn)
        if (lines.length) {
          // Counter prices include PPN.
          const receipt = created(await api('/api/receipts', 'POST', { date: day, depositAccountId: cash, pricesIncludeTax: true, lines, notes: 'Penjualan tunai toko' }))
          addVat(day, 'out', receipt.tax_total as number)
          for (const line of lines) { const item = items.find((i) => i.id === line.itemId)!; if (item.kind === 'inventory') takeOut(item, line.quantity as number) }
          count('kuitansi')
          cashBalance += net
        }
      }
      // Quotes: some become invoices, some are turned down, the rest wait.
      if (random.chance(business.estimatesPerMonth / 26)) {
        const customer = random.weighted(customers, (c) => c.weight)
        const { lines } = saleLines(customer)
        if (lines.length) {
          const saved = created(await api('/api/estimates', 'POST', { contactId: customer.id, date: day, expiryDate: addDays(day, 30), lines }))
          await api(`/api/estimates/${saved.id}/status`, 'POST', { status: 'sent' })
          openEstimates.push({ id: saved.id, contactId: customer.id, lines, date: day, taxed: customer.taxed })
          count('penawaran')
        }
      }
      for (const estimate of openEstimates.filter((e) => addDays(e.date, 10) === day)) {
        const fate = random.next()
        const customer = customers.find((c) => c.id === estimate.contactId)!
        if (fate < 0.5) {
          // Accepted: invoiced with the quoted lines when the stock is there.
          const lines = estimate.lines as Record<string, unknown>[]
          const ok = lines.every((line) => { const item = items.find((i) => i.id === line.itemId)!; return item.kind !== 'inventory' || item.qty - (line.quantity as number) >= 2000 })
          if (ok) await invoice(day, customer, lines, { estimateId: estimate.id })
        } else if (fate < 0.7) await api(`/api/estimates/${estimate.id}/status`, 'POST', { status: 'rejected' })
      }

      if (weekday(day) === 1 || weekday(day) === 4) await restock(day)
      if (business.key === 'manufaktur' && (weekday(day) === 2 || weekday(day) === 5)) await produce(day)
      if (weekday(day) === 3 && business.key !== 'jasa') await expense(day, business.key === 'dagang' ? '6-11000' : '6-10400', `Ongkos kirim minggu ${dom}`, random.amount([350_000, 1_400_000], 5_000), 'cash')
      if (weekday(day) === 3 && business.key === 'jasa') await expense(day, '6-10400', 'Transportasi kunjungan klien', random.amount([200_000, 650_000], 5_000), 'cash')
    }

    for (const work of subcontracts.filter((w) => w.day === day)) await bill(day, work.vendor, work.lines)

    // Payments that fall today.
    for (const open of openInvoices.filter((o) => o.payOn === day && o.balance > 0)) await receivePayment(day, open)
    for (const open of openBills.filter((o) => o.payOn !== null && o.payOn <= day && o.balance > 0)) {
      if (bankBalance - open.balance < 20_000_000) { open.payOn = addDays(day, 7); continue }
      await payBill(day, open)
    }

    // Monday: petty cash is topped up from the bank when it runs low.
    if (weekday(day) === 1 && cashBalance < 3_000_000) {
      const amount = Math.ceil((7_500_000 - cashBalance) / 100_000) * 100_000
      await api('/api/bank-transactions', 'POST', { kind: 'transfer', date: day, accountId: bank, counterAccountId: cash, amount, memo: 'Isi kas kecil' })
      count('transaksi bank')
      cashBalance += amount
      toBank(day, 'TARIK TUNAI', -amount)
    }
    // Saturday: the week's cash goes to the bank, keeping a float.
    if (weekday(day) === 6 && cashBalance > 8_000_000) {
      const amount = Math.floor((cashBalance - 5_000_000) / 100_000) * 100_000
      await api('/api/bank-transactions', 'POST', { kind: 'transfer', date: day, accountId: cash, counterAccountId: bank, amount, memo: 'Setor kas ke bank' })
      count('transaksi bank')
      cashBalance -= amount
      toBank(day, 'SETORAN TUNAI', amount)
    }

    // Returns now and then: a customer sends goods back (a credit note, applied to an open invoice), or the business does.
    if (working && random.chance(1 / 40)) {
      const open = openInvoices.filter((o) => o.id && o.balance > 0 && o.payOn && o.payOn > day && o.date < day)
      const target = open.length ? random.pick(open) : null
      const item = random.pick(sellable)
      if (target && item.sell) {
        const customer = customers.find((c) => c.id === target.contactId)!
        const units = Math.max(1, Math.round((item.order?.[0] ?? 1) / 2))
        const amount = units * item.sell * 1.11
        if (amount * 1.02 < target.balance) {
          const note = created(await api('/api/credit-notes', 'POST', { contactId: customer.id, date: day, notes: 'Barang rusak saat pengiriman', lines: [{ itemId: item.id, accountId: item.kind === 'service' && business.key !== 'jasa' ? serviceIncome : salesAccount, description: item.name, quantity: units * 1000, unitPrice: item.sell, taxRateId: ppn, restock: item.kind === 'inventory' }] }))
          const total = note.total as number
          await api(`/api/credit-notes/${note.id}/apply`, 'PUT', { allocations: [{ invoiceId: target.id, amount: total }] })
          addVat(day, 'out', -(note.tax_total as number))
          target.balance -= total
          if (item.kind === 'inventory') { item.qty += units * 1000; item.value += units * (item.cost ?? 0) }
          count('nota kredit')
        }
      }
    }
    if (working && business.key !== 'jasa' && random.chance(1 / 70)) {
      const candidates = stocked.filter((i) => i.cost !== undefined && i.qty > (i.reorder ?? 0) * 1000)
      if (candidates.length) {
        const item = random.pick(candidates)
        const vendor = vendors[item.vendor!]!
        const units = Math.max(1, Math.round((item.reorder ?? 10) / 10))
        const credit = created(await api('/api/vendor-credits', 'POST', { contactId: vendor.id, date: day, notes: 'Retur barang tidak sesuai pesanan', lines: [{ itemId: item.id, accountId: item.account, description: item.name, quantity: units * 1000, unitPrice: item.cost, taxRateId: vendor.taxed ? ppn : null, restock: true }] }))
        takeOut(item, units * 1000)
        addVat(day, 'in', -(credit.tax_total as number))
        const open = openBills.find((o) => o.id && o.contactId === vendor.id && o.balance > (credit.total as number))
        if (open) {
          await api(`/api/vendor-credits/${credit.id}/apply`, 'PUT', { allocations: [{ billId: open.id, amount: credit.total }] })
          open.balance -= credit.total as number
        }
        count('nota kredit pemasok')
      }
    }

    // An invoice left unpaid for five months is either written off as a bad debt or, after reminders, paid at last.
    for (const stale of openInvoices.filter((o) => o.id && o.payOn === null && o.balance > 0 && o.date <= addDays(day, -150))) {
      if (random.chance(0.5)) {
        await api(`/api/invoices/${stale.id}/write-offs`, 'POST', { date: day, amount: stale.balance, memo: 'Pelanggan tidak dapat dihubungi' })
        stale.balance = 0
        count('penghapusan piutang')
      } else stale.payOn = addDays(day, random.int(1, 20))
    }

    // The month's VAT is paid on the 15th of the next.
    if (dom === 15) {
      const previous = monthOf(addMonths(day, -1))
      const { out, in: input } = vat.get(previous) ?? { out: 0, in: 0 }
      // Input tax offsets output tax; what is left over carries to the next month.
      const offset = Math.max(0, Math.min(out, input))
      const owed = out - offset
      if (out > 0 && offset + owed > 0) {
        const journal = [{ accountId: system('vat_out'), debit: out, credit: 0, memo: '' }, { accountId: system('vat_in'), debit: 0, credit: offset, memo: '' }]
        if (owed > 0) journal.push({ accountId: bank, debit: 0, credit: owed, memo: 'Setoran ke kas negara' })
        await api('/api/ledger/journals', 'POST', { number: '', date: day, reference: `SPT PPN ${previous}`, memo: `PPN masa ${monthName(`${previous}-01`)}`, status: 'posted', lines: journal.filter((line) => line.debit || line.credit) })
        if (owed > 0) toBank(day, 'PAJAK PPN', -owed)
        count('jurnal')
      }
      if (input !== offset) addVat(day, 'in', input - offset)
      if (out < 0) addVat(day, 'out', out)
      vat.delete(previous)
    }

    if (end) {
      // Depreciation, and (but for the month the statement covers) the bank's own lines.
      const depreciation = [{ accountId: must('6-10800'), debit: business.opening.monthlyDepreciation, credit: 0, memo: 'Peralatan' }, { accountId: must('1-20100'), debit: 0, credit: business.opening.monthlyDepreciation, memo: '' }]
      if (business.opening.machineDepreciation) depreciation.push({ accountId: must('5-20300'), debit: business.opening.machineDepreciation, credit: 0, memo: 'Mesin produksi' }, { accountId: must('1-20300'), debit: 0, credit: business.opening.machineDepreciation, memo: '' })
      await api('/api/ledger/journals', 'POST', { number: '', date: day, reference: '', memo: `Penyusutan aset tetap ${monthName(day)}`, status: 'posted', lines: depreciation })
      count('jurnal')
      const interest = Math.round(bankBalance * 0.0025 / 12 / 100) * 100
      if (monthOf(day) !== monthOf(statementFrom)) {
        await api('/api/bank-transactions', 'POST', { kind: 'money_out', date: day, accountId: bank, counterAccountId: feeAccount, amount: 25_000, memo: 'Biaya administrasi bank' })
        if (interest > 0) await api('/api/bank-transactions', 'POST', { kind: 'money_in', date: day, accountId: bank, counterAccountId: interestAccount, amount: interest, memo: 'Bunga rekening' })
        count('transaksi bank', 2)
        bankBalance += interest - 25_000
      } else {
        toBank(day, 'BIAYA ADM', -25_000)
        if (interest > 0) toBank(day, 'BUNGA', interest)
        if (interest > 0) toBank(day, 'PAJAK BUNGA', -Math.round(interest * 0.2))
      }
      if (Number(day.slice(5, 7)) % 3 === 0) {
        const amount = random.amount([5_000_000, 12_000_000], 500_000)
        await api('/api/bank-transactions', 'POST', { kind: 'owner_drawing', date: day, accountId: bank, counterAccountId: must('3-10100'), amount, memo: 'Pengambilan pribadi pemilik' })
        toBank(day, 'TRF KE REKENING PRIBADI', -amount)
        count('transaksi bank')
      }
      // Quarterly stock count: a little is always missing or damaged.
      if (Number(day.slice(5, 7)) % 3 === 0 && stocked.length) {
        const lines = stocked.filter((i) => i.qty >= 20_000 && random.chance(0.25)).slice(0, 4).map((item) => {
          const quantity = random.int(1, 3) * 1000
          takeOut(item, quantity)
          return { itemId: item.id, quantityChange: -quantity, valueChange: null }
        })
        if (lines.length) {
          await api('/api/inventory/adjustments', 'POST', { date: day, kind: 'quantity', reason: 'Stok opname', memo: `Selisih stok opname ${monthName(day)}`, lines })
          count('penyesuaian stok')
        }
      }
    }

    // The bank account is reconciled to each month end, a few days later (all but the last two months).
    if (dom === 5 && addMonths(day, -1) >= start && addMonths(day, -1) < statementFrom) await reconcile(addDays(`${monthOf(day)}-01`, -1))
  }

  async function reconcile(date: string) {
    const plan = await api<{ previous: { balance: number } | null; items: { source_type: string; source_id: number; date: string; amount: number }[] }>(`/api/reconciliations/plan?account=${bank}&date=${date}`)
    const items = plan.items.filter((item) => item.date <= date)
    const balance = (plan.previous?.balance ?? 0) + items.reduce((sum, item) => sum + item.amount, 0)
    await api('/api/reconciliations', 'POST', { accountId: bank, statementDate: date, statementBalance: balance, items: items.map((item) => ({ sourceType: item.source_type, sourceId: item.source_id })) })
    count('rekonsiliasi')
  }

  // ---- Last month's bank statement: pasted, rules applied, most lines matched ----

  const statementTo = monthEnd(statementFrom)
  const lines = bankLines.filter((line) => line.date >= statementFrom && line.date <= statementTo)
  if (lines.length) {
    const records = lines.map((line) => ({ date: statementDate(line.date), description: line.description, credit: line.amount > 0 ? statementAmount(line.amount) : '', debit: line.amount < 0 ? statementAmount(-line.amount) : '', balance: statementAmount(line.balance) }))
    await api(`/api/bank-statements/commit?account=${bank}`, 'POST', { records })
    count('mutasi bank', records.length)
    // Matching takes a line out of the "new" list, so read every page first.
    const fresh: number[] = []
    for (let page = 1; ; page++) {
      const list = await api<{ items: { id: number }[] }>(`/api/bank-statements/account/${bank}?status=new&size=100&page=${page}`)
      fresh.push(...list.items.map((line) => line.id))
      if (list.items.length < 100) break
    }
    const used = new Set<string>()
    for (const id of fresh) {
      if (random.chance(0.15)) continue // left for the user to match
      const { candidates } = await api<{ candidates: { source_type: string; source_id: number }[] }>(`/api/bank-statements/lines/${id}/candidates`)
      const candidate = candidates.find((c) => !used.has(`${c.source_type}:${c.source_id}`))
      if (!candidate) continue
      used.add(`${candidate.source_type}:${candidate.source_id}`)
      await api(`/api/bank-statements/lines/${id}/match`, 'POST', { sourceType: candidate.source_type, sourceId: candidate.source_id })
      count('mutasi dicocokkan')
    }
  }

  log(`Selesai: ${requests} permintaan.`)
  return { business: business.key, from: start, to: today, requests, counts }
}

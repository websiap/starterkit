// Shared by client and server: roles, error shape, and input parsers for ids, money, and quantities.

export const OUTLET_ROLES = ['supervisor', 'cashier', 'waiter', 'kitchen'] as const
export type OutletRole = (typeof OUTLET_ROLES)[number]
/** `company_admin` is a company-wide membership flag; the others are per-outlet assignments. */
export type RestoRole = 'company_admin' | OutletRole

export const ROLE_LABELS: Record<RestoRole, string> = { company_admin: 'Admin perusahaan', supervisor: 'Supervisor', cashier: 'Kasir', waiter: 'Pelayan', kitchen: 'Dapur' }

/** `current` carries the up-to-date state with a 409, so a stale client can refresh instead of guessing. */
export type RestoError = { error: string; status: number; current?: unknown }

/** The outlet and role the current user acts as. `outletId` is absent for company-level scope. */
export type Access = { companyId: number; outletId?: number; role: RestoRole }

export type MeOutlet = { id: number; code: string; name: string; timezone: string; active: boolean; role: RestoRole; flow: OutletFlow }
export type MeCompany = { id: number; name: string; admin: boolean; outlets: MeOutlet[] }
export type Me = { companies: MeCompany[] }

/**
 * Company admin satisfies every need; a supervisor also satisfies cashier needs (SPEC: supervisors perform
 * cashier operations); every other role satisfies only itself.
 */
export function satisfies(role: RestoRole, need: RestoRole): boolean {
  if (role === 'company_admin') return true
  if (role === 'supervisor') return need === 'supervisor' || need === 'cashier'
  return role === need
}

// Money is rupiah as a non-negative integer. With these caps price x quantity and sums of any realistic
// bill stay far below Number.MAX_SAFE_INTEGER (9e15).
export const MAX_MONEY = 10_000_000_000
export const MAX_QTY = 1000

export function parseMoney(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_MONEY ? value : null
}

export function parseQty(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_QTY ? value : null
}

/** A positive integer id, given as a number or as the plain digit string of a URL parameter. */
export function parseId(value: unknown): number | null {
  const id = typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 ? id : null
}

// ---- Company, outlet, and member inputs ----

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const onlyKeys = (input: Record<string, unknown>, allowed: string[]) => Object.keys(input).every(key => allowed.includes(key))

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null
}

export type Company = { id: number; name: string }
export type Outlet = { id: number; code: string; name: string; address: string; timezone: string; active: boolean }
/** An outlet with its receipt identity and flow options, shown to every role of the outlet. */
export type OutletDetail = Outlet & { receiptHeader: string; receiptFooter: string; flow: OutletFlow; charges: OutletCharges }

/**
 * Which steps people perform at an outlet (SPEC "Outlet flow options"). Off means the shortened step: one kitchen
 * button instead of two, no waiter screen (ready lines are delivered at once), bills close by hand instead of automatically.
 */
export type OutletFlow = { twoStepKitchen: boolean; waiterScreen: boolean; autoClose: boolean }
/** New outlets start with the short flow. Outlets from before the options keep the full one (migration resto_0008). */
export const DEFAULT_FLOW: OutletFlow = { twoStepKitchen: false, waiterScreen: false, autoClose: true }
export const FULL_FLOW: OutletFlow = { twoStepKitchen: true, waiterScreen: true, autoClose: false }

/** Any subset of the three options, each a boolean; at least one. */
export function parseFlowEdit(value: unknown): Partial<OutletFlow> | null {
  const keys = ['twoStepKitchen', 'waiterScreen', 'autoClose'] as const
  if (!isRecord(value) || !onlyKeys(value, [...keys]) || !Object.keys(value).length) return null
  const result: Partial<OutletFlow> = {}
  for (const key of keys) if (key in value) { if (typeof value[key] !== 'boolean') return null; result[key] = value[key] }
  return result
}

// ---- Charges and discounts (SPEC "Charges, discounts, and refunds"; computed in charges.ts) ----

export const ROUNDINGS = [0, 100, 500] as const
export type Rounding = (typeof ROUNDINGS)[number]
/** Rates in basis points (1000 = 10%), and the step the total is rounded to (0: not rounded). */
export type ChargeRates = { serviceBps: number; taxBps: number; rounding: Rounding }
export type OutletCharges = ChargeRates & { cashierDiscountPct: number }
export type DiscountKind = 'PERCENT' | 'AMOUNT'
/** `value` is a percent (1–100) or whole rupiah. */
export type Discount = { kind: DiscountKind; value: number }
export type BillDiscount = Discount & { reason: string }
export type Charges = { subtotal: number; discount: number; service: number; tax: number; rounding: number; total: number }

const whole = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max

/** Any subset of the four charge settings, each within bounds; at least one. */
export function parseChargesEdit(value: unknown): Partial<OutletCharges> | null {
  if (!isRecord(value) || !onlyKeys(value, ['serviceBps', 'taxBps', 'rounding', 'cashierDiscountPct']) || !Object.keys(value).length) return null
  for (const key of ['serviceBps', 'taxBps'] as const) if (key in value && !whole(value[key], 0, 10_000)) return null
  if ('rounding' in value && !(ROUNDINGS as readonly unknown[]).includes(value.rounding)) return null
  if ('cashierDiscountPct' in value && !whole(value.cashierDiscountPct, 0, 100)) return null
  return value as Partial<OutletCharges>
}

/** A discount with its required reason. */
export function parseDiscount(value: unknown): BillDiscount | null {
  if (!isRecord(value) || !onlyKeys(value, ['kind', 'value', 'reason']) || (value.kind !== 'PERCENT' && value.kind !== 'AMOUNT')) return null
  if (!whole(value.value, 1, value.kind === 'PERCENT' ? 100 : MAX_MONEY)) return null
  const reason = text(value.reason, 1, 300)
  return reason ? { kind: value.kind, value: value.value, reason } : null
}

export type Station = { id: number; name: string; active: boolean }
export type Table = { id: number; label: string; area: string; capacity: number | null; active: boolean }
/** HTML `pattern` allowing a username or an email address (valid in both JS `u` and HTML `v` regex modes). */
export const ACCOUNT_IDENTIFIER_PATTERN = '[a-zA-Z0-9_\\-]{3,40}|[^\\s@]+@[^\\s@]+\\.[^\\s@]+'
/** An outlet's role assignment; `stationIds` is only ever non-empty for kitchen staff. */
export type StaffAssignment = { userId: number; username: string; displayName?: string; role: OutletRole; active: boolean; stationIds: number[] }
export type Member = { userId: number; username: string; displayName?: string; admin: boolean; active: boolean; outlets: { outletId: number; role: OutletRole }[] }

export const parseCompanyName = (value: unknown) => text(value, 1, 100)

export type OutletInput = { code: string; name: string; address: string }
/** New outlet: uppercase letters and digits only, 2 to 8 characters. */
export function parseNewOutlet(value: unknown): OutletInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['code', 'name', 'address'])) return null
  const code = typeof value.code === 'string' ? value.code.trim().toUpperCase() : ''
  const name = text(value.name, 1, 100)
  const address = value.address === undefined ? '' : text(value.address, 0, 300)
  return /^[A-Z0-9]{2,8}$/.test(code) && name && address !== null ? { code, name, address } : null
}

export type OutletEdit = { name?: string; address?: string; timezone?: string; active?: boolean }
/** Outlet edits; the code never changes after creation. */
export function parseOutletEdit(value: unknown): OutletEdit | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'address', 'timezone', 'active']) || !Object.keys(value).length) return null
  const result: OutletEdit = {}
  if ('name' in value) { const name = text(value.name, 1, 100); if (!name) return null; result.name = name }
  if ('address' in value) { const address = text(value.address, 0, 300); if (address === null) return null; result.address = address }
  if ('timezone' in value) { const timezone = parseTimezone(value.timezone); if (!timezone) return null; result.timezone = timezone }
  if ('active' in value) { if (typeof value.active !== 'boolean') return null; result.active = value.active }
  return result
}

/** An IANA timezone name known to the runtime, returned in its canonical spelling ("asia/makassar" gives "Asia/Makassar"). */
export function parseTimezone(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(value) || value.length > 64) return null
  try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone } catch { return null }
}

export type ReceiptEdit = { header?: string; footer?: string }
/** Receipt identity: free text printed above and below the receipt, up to 300 characters each. */
export function parseReceiptEdit(value: unknown): ReceiptEdit | null {
  if (!isRecord(value) || !onlyKeys(value, ['header', 'footer']) || !Object.keys(value).length) return null
  const result: ReceiptEdit = {}
  for (const key of ['header', 'footer'] as const) {
    if (key in value) { const part = text(value[key], 0, 300); if (part === null) return null; result[key] = part }
  }
  return result
}

/** Station names are unique per outlet, ignoring case. */
export function parseNewStation(value: unknown): { name: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ['name'])) return null
  const name = text(value.name, 1, 50)
  return name ? { name } : null
}

export function parseStationEdit(value: unknown): { name?: string; active?: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'active']) || !Object.keys(value).length) return null
  const result: { name?: string; active?: boolean } = {}
  if ('name' in value) { const name = text(value.name, 1, 50); if (!name) return null; result.name = name }
  if ('active' in value) { if (typeof value.active !== 'boolean') return null; result.active = value.active }
  return result
}

export type TableInput = { label: string; area: string; capacity: number | null }
const parseCapacity = (value: unknown) => value === null ? null : typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 500 ? value : undefined

/** New table: a label unique per outlet (ignoring case), and an optional area and seat count. */
export function parseNewTable(value: unknown): TableInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['label', 'area', 'capacity'])) return null
  const label = text(value.label, 1, 20)
  const area = value.area === undefined ? '' : text(value.area, 0, 50)
  const capacity = value.capacity === undefined ? null : parseCapacity(value.capacity)
  return label && area !== null && capacity !== undefined ? { label, area, capacity } : null
}

export function parseTableEdit(value: unknown): (Partial<TableInput> & { active?: boolean }) | null {
  if (!isRecord(value) || !onlyKeys(value, ['label', 'area', 'capacity', 'active']) || !Object.keys(value).length) return null
  const result: Partial<TableInput> & { active?: boolean } = {}
  if ('label' in value) { const label = text(value.label, 1, 20); if (!label) return null; result.label = label }
  if ('area' in value) { const area = text(value.area, 0, 50); if (area === null) return null; result.area = area }
  if ('capacity' in value) { const capacity = parseCapacity(value.capacity); if (capacity === undefined) return null; result.capacity = capacity }
  if ('active' in value) { if (typeof value.active !== 'boolean') return null; result.active = value.active }
  return result
}

/** The complete set of stations a kitchen staff member works at, as ids (duplicates collapse, order is kept). */
export function parseStationIds(value: unknown): number[] | null {
  if (!isRecord(value) || !onlyKeys(value, ['stationIds']) || !Array.isArray(value.stationIds) || value.stationIds.length > 50) return null
  const result: number[] = []
  for (const item of value.stationIds) {
    const id = typeof item === 'number' ? parseId(item) : null
    if (id === null) return null
    if (!result.includes(id)) result.push(id)
  }
  return result
}

/** Membership edits are only the two flags. Credentials are never editable here. */
export function parseMemberEdit(value: unknown): { admin?: boolean; active?: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ['admin', 'active']) || !Object.keys(value).length) return null
  const result: { admin?: boolean; active?: boolean } = {}
  for (const key of ['admin', 'active'] as const) {
    if (key in value) { if (typeof value[key] !== 'boolean') return null; result[key] = value[key] }
  }
  return result
}

export function parseOutletRole(value: unknown): OutletRole | null {
  return typeof value === 'string' && (OUTLET_ROLES as readonly string[]).includes(value) ? value as OutletRole : null
}

// ---- Catalog (company scope) and outlet menu ----

export type Category = { id: number; name: string; active: boolean }
export type Modifier = { id: number; name: string; active: boolean }
/** `required`: every order line of the product must include the modifier. `isDefault`: preselected when ordering. */
export type ProductModifier = { modifierId: number; required: boolean; isDefault: boolean }
export type Product = { id: number; name: string; description: string; categoryId: number | null; active: boolean; modifiers: ProductModifier[] }

/** A name-only record (category or modifier): 1 to 50 characters, unique per company ignoring case. */
export function parseNamed(value: unknown): { name: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ['name'])) return null
  const name = text(value.name, 1, 50)
  return name ? { name } : null
}

export function parseNamedEdit(value: unknown): { name?: string; active?: boolean } | null {
  return parseStationEdit(value)
}

const parseCategoryId = (value: unknown) => value === null ? null : parseIdNumber(value)
const parseIdNumber = (value: unknown) => typeof value === 'number' ? parseId(value) : null

export type ProductInput = { name: string; description: string; categoryId: number | null }
export function parseNewProduct(value: unknown): ProductInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'description', 'categoryId'])) return null
  const name = text(value.name, 1, 100)
  const description = value.description === undefined ? '' : text(value.description, 0, 300)
  const categoryId = value.categoryId === undefined ? null : parseCategoryId(value.categoryId)
  return name && description !== null && (value.categoryId === undefined || value.categoryId === null || categoryId !== null) ? { name, description, categoryId } : null
}

export function parseProductEdit(value: unknown): (Partial<ProductInput> & { active?: boolean }) | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'description', 'categoryId', 'active']) || !Object.keys(value).length) return null
  const result: Partial<ProductInput> & { active?: boolean } = {}
  if ('name' in value) { const name = text(value.name, 1, 100); if (!name) return null; result.name = name }
  if ('description' in value) { const description = text(value.description, 0, 300); if (description === null) return null; result.description = description }
  if ('categoryId' in value) { const categoryId = parseCategoryId(value.categoryId); if (value.categoryId !== null && categoryId === null) return null; result.categoryId = categoryId }
  if ('active' in value) { if (typeof value.active !== 'boolean') return null; result.active = value.active }
  return result
}

/** The complete set of modifiers a product offers. Duplicates are rejected, not collapsed. */
export function parseProductModifiers(value: unknown): ProductModifier[] | null {
  if (!isRecord(value) || !onlyKeys(value, ['modifiers']) || !Array.isArray(value.modifiers) || value.modifiers.length > 50) return null
  const result: ProductModifier[] = []
  for (const item of value.modifiers) {
    if (!isRecord(item) || !onlyKeys(item, ['modifierId', 'required', 'isDefault'])) return null
    const modifierId = parseIdNumber(item.modifierId)
    const required = item.required === undefined ? false : item.required
    const isDefault = item.isDefault === undefined ? false : item.isDefault
    if (modifierId === null || typeof required !== 'boolean' || typeof isDefault !== 'boolean' || result.some(r => r.modifierId === modifierId)) return null
    result.push({ modifierId, required, isDefault })
  }
  return result
}

/** The menu entry of one product at one outlet, as it appears to staff. `entry` is null until first edited. */
export type MenuEntry = { price: number; published: boolean; available: boolean; stationId: number | null; skipKitchen: boolean }
export type MenuProduct = {
  productId: number; name: string; categoryId: number | null; categoryName: string | null; productActive: boolean
  entry: MenuEntry | null; modifiers: ProductModifier[]
}
/** A shared modifier as offered by one outlet: `price` is null while the outlet does not offer it. */
export type OutletModifier = { modifierId: number; name: string; active: boolean; price: number | null; available: boolean }

export type MenuEdit = { price?: number; published?: boolean; available?: boolean; stationId?: number | null; skipKitchen?: boolean }
/** Partial edit of a menu entry. A station and skip-kitchen together are contradictory and rejected. */
export function parseMenuEdit(value: unknown): MenuEdit | null {
  if (!isRecord(value) || !onlyKeys(value, ['price', 'published', 'available', 'stationId', 'skipKitchen']) || !Object.keys(value).length) return null
  const result: MenuEdit = {}
  if ('price' in value) { const price = parseMoney(value.price); if (price === null) return null; result.price = price }
  for (const key of ['published', 'available', 'skipKitchen'] as const) {
    if (key in value) { if (typeof value[key] !== 'boolean') return null; result[key] = value[key] }
  }
  if ('stationId' in value) { const stationId = parseCategoryId(value.stationId); if (value.stationId !== null && stationId === null) return null; result.stationId = stationId }
  if (result.skipKitchen === true && result.stationId != null) return null
  return result
}

export function parseOutletModifierEdit(value: unknown): { price?: number; available?: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ['price', 'available']) || !Object.keys(value).length) return null
  const result: { price?: number; available?: boolean } = {}
  if ('price' in value) { const price = parseMoney(value.price); if (price === null) return null; result.price = price }
  if ('available' in value) { if (typeof value.available !== 'boolean') return null; result.available = value.available }
  return result
}

// ---- Bills ----

export const SERVICE_TYPES = ['DINE_IN', 'TAKEAWAY'] as const
export const SERVICE_MODES = ['PREPAID', 'POSTPAID'] as const
export type ServiceType = (typeof SERVICE_TYPES)[number]
export type ServiceMode = (typeof SERVICE_MODES)[number]
export type BillStatus = 'OPEN' | 'PAID' | 'CANCELED'
export const ITEM_STATUSES = ['ADDED', 'SENT', 'IN_PREP', 'READY', 'DELIVERED', 'CANCELED', 'VOID'] as const
export type ItemStatus = (typeof ITEM_STATUSES)[number]

/** Limits that keep every bill total far below Number.MAX_SAFE_INTEGER. */
export const MAX_BILL_ITEMS = 100
export const MAX_ITEM_MODIFIERS = 20

export type BillItem = {
  id: number; productId: number; name: string; unitPrice: number; qty: number; note: string
  stationId: number | null; stationName: string | null; skipKitchen: boolean; status: ItemStatus; statusReason: string | null
  /** When the line was submitted, and when it last changed status. */
  sentAt: string | null; statusChangedAt: string | null
  modifiers: { modifierId: number; name: string; price: number }[]; lineTotal: number
}
export type BillSummary = {
  id: number; number: string; businessDate: string; status: BillStatus; serviceType: ServiceType; serviceMode: ServiceMode
  tableId: number | null; tableLabel: string | null; customerName: string; notes: string
  createdAt: string; createdByName: string; closedAt: string | null; canceledAt: string | null; cancelReason: string | null
  /** What the bill comes to: the settled total, or the counted lines with the outlet's charges and the discount. */
  total: number; itemCount: number
}
/** What was paid. `total` is the amount fixed at settlement; it never changes afterwards, whatever happens to the lines. */
export type Settlement = {
  settledAt: string; settledByName: string; businessDate: string; total: number
  cashTendered: number | null; cashChange: number | null; payments: { method: PaymentMethod; amount: number; reference: string | null }[]
}
export type Bill = BillSummary & {
  items: BillItem[]; settlement: Settlement | null
  /** How `total` is made up, the rates it was computed with while open, and the discount. */
  charges: Charges; rates: ChargeRates; discount: BillDiscount | null
  refund: Refund | null
}
/** A paid bill given back in full. `cash` is the part that left a shift's drawer. */
export type Refund = { at: string; byName: string; reason: string; total: number; cash: number }

/** `shiftId` names the open shift the cash comes out of; null when nothing was paid in cash. */
export type RefundInput = { key: string; reason: string; shiftId: number | null }
export function parseRefund(value: unknown): RefundInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'reason', 'shiftId'])) return null
  if (typeof value.key !== 'string' || !OPERATION_KEY.test(value.key)) return null
  const reason = text(value.reason, 1, 300)
  const shiftId = value.shiftId === null || value.shiftId === undefined ? null : parseIdNumber(value.shiftId)
  if (!reason || (value.shiftId !== null && value.shiftId !== undefined && shiftId === null)) return null
  return { key: value.key, reason, shiftId }
}

const OPERATION_KEY = /^[A-Za-z0-9_-]{8,64}$/
export type NewBill = { key: string; serviceType: ServiceType; serviceMode: ServiceMode; tableId: number | null; customerName: string; notes: string }

/** A new bill. `key` is the client's operation key: sending the same request again returns the same bill. */
export function parseNewBill(value: unknown): NewBill | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'serviceType', 'serviceMode', 'tableId', 'customerName', 'notes'])) return null
  const { key, serviceType, serviceMode } = value
  if (typeof key !== 'string' || !OPERATION_KEY.test(key)) return null
  if (!(SERVICE_TYPES as readonly unknown[]).includes(serviceType) || !(SERVICE_MODES as readonly unknown[]).includes(serviceMode)) return null
  const tableId = value.tableId === undefined || value.tableId === null ? null : parseIdNumber(value.tableId)
  const customerName = value.customerName === undefined ? '' : text(value.customerName, 0, 100)
  const notes = value.notes === undefined ? '' : text(value.notes, 0, 300)
  if (value.tableId != null && tableId === null) return null
  if (customerName === null || notes === null || (serviceType === 'TAKEAWAY' && tableId !== null)) return null
  return { key, serviceType: serviceType as ServiceType, serviceMode: serviceMode as ServiceMode, tableId, customerName, notes }
}

export type BillEdit = { customerName?: string; notes?: string; tableId?: number | null; serviceType?: ServiceType }
export function parseBillEdit(value: unknown): BillEdit | null {
  if (!isRecord(value) || !onlyKeys(value, ['customerName', 'notes', 'tableId', 'serviceType']) || !Object.keys(value).length) return null
  const result: BillEdit = {}
  if ('serviceType' in value) { if (!(SERVICE_TYPES as readonly unknown[]).includes(value.serviceType)) return null; result.serviceType = value.serviceType as ServiceType }
  if ('customerName' in value) { const v = text(value.customerName, 0, 100); if (v === null) return null; result.customerName = v }
  if ('notes' in value) { const v = text(value.notes, 0, 300); if (v === null) return null; result.notes = v }
  if ('tableId' in value) { const v = value.tableId === null ? null : parseIdNumber(value.tableId); if (value.tableId !== null && v === null) return null; result.tableId = v }
  return result
}

export type NewItem = { productId: number; qty: number; note: string; modifierIds: number[] }
export function parseNewItem(value: unknown): NewItem | null {
  if (!isRecord(value) || !onlyKeys(value, ['productId', 'qty', 'note', 'modifierIds'])) return null
  const productId = parseIdNumber(value.productId)
  const qty = parseQty(value.qty)
  const note = value.note === undefined ? '' : text(value.note, 0, 200)
  const raw = value.modifierIds === undefined ? [] : value.modifierIds
  if (productId === null || qty === null || note === null || !Array.isArray(raw) || raw.length > MAX_ITEM_MODIFIERS) return null
  const modifierIds: number[] = []
  for (const item of raw) {
    const id = parseIdNumber(item)
    if (id === null || modifierIds.includes(id)) return null
    modifierIds.push(id)
  }
  return { productId, qty, note, modifierIds }
}

/** `fromQty` is the quantity the device showed: a new quantity goes with it, so a stale screen cannot overwrite another's. */
export function parseItemEdit(value: unknown): { qty?: number; fromQty?: number; note?: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ['qty', 'fromQty', 'note']) || !Object.keys(value).length) return null
  if (('qty' in value) !== ('fromQty' in value)) return null
  const result: { qty?: number; fromQty?: number; note?: string } = {}
  if ('qty' in value) {
    const qty = parseQty(value.qty)
    const fromQty = parseQty(value.fromQty)
    if (qty === null || fromQty === null) return null
    result.qty = qty
    result.fromQty = fromQty
  }
  if ('note' in value) { const note = text(value.note, 0, 200); if (note === null) return null; result.note = note }
  return result
}

/** A cancellation reason: 1 to 300 characters once trimmed. */
export function parseReason(value: unknown, required: boolean): { reason: string | null } | null {
  if (!isRecord(value) || !onlyKeys(value, ['reason'])) return null
  if (value.reason === undefined) return required ? null : { reason: null }
  const reason = text(value.reason, required ? 1 : 0, 300)
  return reason === null ? null : { reason: reason || null }
}

// ---- Fulfillment: status changes, kitchen queue, waiter list, split ----

export type ItemTransition = { from: ItemStatus; to: ItemStatus; reason: string | null }

/** A status change: the state the client saw (`from`), the one it wants, and a reason where the rules ask for one. */
export function parseTransition(value: unknown): ItemTransition | null {
  if (!isRecord(value) || !onlyKeys(value, ['from', 'to', 'reason'])) return null
  const { from, to } = value
  if (!(ITEM_STATUSES as readonly unknown[]).includes(from) || !(ITEM_STATUSES as readonly unknown[]).includes(to)) return null
  const reason = value.reason === undefined ? '' : text(value.reason, 0, 300)
  return reason === null ? null : { from: from as ItemStatus, to: to as ItemStatus, reason: reason || null }
}

/** Submitting a bill takes no input; an empty object is the only valid body. */
export const parseEmpty = (value: unknown): boolean => isRecord(value) && Object.keys(value).length === 0

export type SplitInput = { key: string; itemIds: number[]; keepTable: boolean }
export const MAX_SPLIT_ITEMS = MAX_BILL_ITEMS

/** Whole lines to move to a new bill. `keepTable` (default true) puts the new bill at the same table. */
export function parseSplit(value: unknown): SplitInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'itemIds', 'keepTable'])) return null
  if (typeof value.key !== 'string' || !OPERATION_KEY.test(value.key)) return null
  if (!Array.isArray(value.itemIds) || !value.itemIds.length || value.itemIds.length > MAX_SPLIT_ITEMS) return null
  const itemIds: number[] = []
  for (const raw of value.itemIds) {
    const id = parseIdNumber(raw)
    if (id === null || itemIds.includes(id)) return null
    itemIds.push(id)
  }
  if (value.keepTable !== undefined && typeof value.keepTable !== 'boolean') return null
  return { key: value.key, itemIds, keepTable: value.keepTable ?? true }
}

/** A line on a kitchen or waiter screen: what to make and for whom, never a price. */
export type QueueItem = {
  id: number; billId: number; billNumber: string; serviceType: ServiceType; tableLabel: string | null; customerName: string
  name: string; qty: number; note: string; modifiers: string[]; stationId: number | null; stationName: string | null
  status: ItemStatus; sentAt: string | null; statusChangedAt: string | null
}
export type KitchenQueue = { stations: { id: number; name: string }[]; items: QueueItem[]; twoStepKitchen: boolean }

export type ItemsAdvance = { to: ItemStatus; items: { id: number; from: ItemStatus }[] }
/** Several lines moved to one state together (a kitchen card): 1 to 100 distinct lines, each with the state the screen showed. */
export function parseAdvance(value: unknown): ItemsAdvance | null {
  if (!isRecord(value) || !onlyKeys(value, ['to', 'items']) || !(ITEM_STATUSES as readonly unknown[]).includes(value.to) || !Array.isArray(value.items)) return null
  if (!value.items.length || value.items.length > 100) return null
  const items: ItemsAdvance['items'] = []
  for (const item of value.items) {
    if (!isRecord(item) || !onlyKeys(item, ['id', 'from']) || !(ITEM_STATUSES as readonly unknown[]).includes(item.from)) return null
    const id = parseIdNumber(item.id)
    if (id === null || items.some(i => i.id === id)) return null
    items.push({ id, from: item.from as ItemStatus })
  }
  return { to: value.to as ItemStatus, items }
}
/** Ready lines of one table (several bills may share it), or of one bill for takeaway and dine-in without a table. */
export type ReadyGroup = { key: string; kind: 'TABLE' | 'BILL'; tableLabel: string | null; billNumber: string | null; items: QueueItem[] }
export type ReadyList = { groups: ReadyGroup[] }

// ---- Settlement, closure, receipts ----

export const PAYMENT_METHODS = ['CASH', 'QRIS', 'TRANSFER', 'DEBIT', 'CREDIT', 'OTHER'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export const MAX_PAYMENTS = 10
export type PaymentInput = { method: PaymentMethod; amount: number; reference: string | null }
export type SettleInput = { key: string; payments: PaymentInput[]; cashTendered: number | null }

/**
 * A settlement request: an operation key, the allocations (each a positive whole amount in one method), and for cash the
 * amount handed over. There is no total here: the server computes it. `cashTendered` needs a CASH allocation and must cover it.
 */
export function parseSettle(value: unknown): SettleInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'payments', 'cashTendered'])) return null
  if (typeof value.key !== 'string' || !OPERATION_KEY.test(value.key)) return null
  if (!Array.isArray(value.payments) || value.payments.length > MAX_PAYMENTS) return null
  const payments: PaymentInput[] = []
  for (const raw of value.payments) {
    if (!isRecord(raw) || !onlyKeys(raw, ['method', 'amount', 'reference'])) return null
    const amount = parseMoney(raw.amount)
    const reference = raw.reference === undefined || raw.reference === null ? null : text(raw.reference, 0, 100)
    if (!(PAYMENT_METHODS as readonly unknown[]).includes(raw.method) || amount === null || amount < 1 || (raw.reference != null && reference === null)) return null
    payments.push({ method: raw.method as PaymentMethod, amount, reference: reference || null })
  }
  const cash = payments.filter(p => p.method === 'CASH').reduce((sum, p) => sum + p.amount, 0)
  let cashTendered: number | null = null
  if (value.cashTendered !== undefined && value.cashTendered !== null) {
    cashTendered = parseMoney(value.cashTendered)
    if (cashTendered === null || !cash || cashTendered < cash) return null
  }
  return { key: value.key, payments, cashTendered }
}

/** The immutable record of a sale, written with the settlement. Printing and reprinting read only this. */
export type Receipt = {
  billNumber: string; serviceType: ServiceType; serviceMode: ServiceMode; tableLabel: string | null; customerName: string
  createdAt: string; settledAt: string; businessDate: string; cashierName: string
  outlet: { code: string; name: string; address: string; receiptHeader: string; receiptFooter: string; timezone: string }
  lines: { name: string; qty: number; unitPrice: number; modifiers: { name: string; price: number }[]; note: string; lineTotal: number }[]
  total: number; payments: { method: PaymentMethod; amount: number; reference: string | null }[]; cashTendered: number | null; cashChange: number | null
  /** How `total` is made up; missing on receipts from before charges, where the total is the subtotal. */
  charges?: Charges; rates?: ChargeRates
  /** Added when the receipt is read, not part of the snapshot: the sale was refunded then. */
  refundedAt?: string
}

/** A table with unclosed bills, and whether a waiter can release it now (every bill paid and every counted line delivered). */
export type OccupiedTable = {
  id: number; label: string; area: string; canRelease: boolean; blockers: string[]
  bills: { id: number; number: string; status: BillStatus; serviceType: ServiceType; customerName: string }[]
}

// ---- Live notices ----

export type LiveKind = 'queue' | 'bill' | 'table'
/** What a socket receives: that something changed at an outlet, never what. The client refetches through the normal, access-checked API. */
export type LiveNotice = { outletId: number; kinds: LiveKind[] }
/** Clients send PING every 30 s; the runtime answers PONG without waking the Durable Object. */
export const PING = 'ping'
export const PONG = 'pong'

// ---- Reports and audit views ----

export type Totals = {
  billCount: number; sales: number; payments: { method: PaymentMethod; amount: number }[]; paidVoids: { count: number; amount: number }
  /** Net of the refunds made in the range. */
  discount: number; service: number; tax: number; rounding: number
  refunds: { count: number; amount: number }
}
export type OutletTotals = { id: number; code: string; name: string; totals: Totals }
export type CompanyReport = { from: string; to: string; totals: Totals; outlets: OutletTotals[] }
export type OutletReport = {
  from: string; to: string; outlet: { id: number; code: string; name: string }; totals: Totals
  bills: { id: number; number: string; businessDate: string; settledAt: string; total: number; charges: Charges; customerName: string; closed: boolean; payments: { method: PaymentMethod; amount: number }[] }[]
  paidVoids: { itemId: number; billId: number; billNumber: string; name: string; qty: number; amount: number; reason: string; at: string; actorName: string }[]
  /** Refunds made in the range, newest first; `saleDate` may be earlier than the range. */
  refunds: { billId: number; billNumber: string; saleDate: string; at: string; actorName: string; reason: string; charges: Charges }[]
  /** Cursor of the next page of `bills` (`/transactions?before=`); null when the list is complete. */
  nextBefore: number | null
}
export type TransactionPage = Pick<OutletReport, 'bills' | 'nextBefore'>
export type AuditRow = { id: number; at: string; outletId: number | null; outletCode: string | null; actorName: string; entity: string; entityId: string | null; action: string; reason: string | null; detail: string | null }
export type AuditPage = { rows: AuditRow[]; nextBefore: number | null }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dayNumber = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  const time = Date.UTC(y, m - 1, d)
  const back = new Date(time)
  return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? time / 86_400_000 : null
}

/** An inclusive range of local dates ("YYYY-MM-DD"), real calendar days, from not after to, at most 366 days. */
export function parseDateRange(from: unknown, to: unknown): { from: string; to: string } | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !DATE.test(from) || !DATE.test(to)) return null
  const a = dayNumber(from), b = dayNumber(to)
  return a !== null && b !== null && a <= b && b - a <= 365 ? { from, to } : null
}

/** `limit` 1 to 200 (default 50) and an optional `before` id, both as they arrive in a query string. */
export function parseAuditQuery(limit: unknown, before: unknown): { limit: number; before: number | null } | null {
  const size = limit === undefined ? 50 : typeof limit === 'string' && /^\d{1,3}$/.test(limit) ? Number(limit) : 0
  const cursor = before === undefined ? null : parseId(before)
  return size >= 1 && size <= 200 && (before === undefined || cursor !== null) ? { limit: size, before: cursor } : null
}

// ---- Cashier shifts (SPEC "Cashier shifts") ----

export type CashKind = 'IN' | 'OUT'
export type CashMovement = { id: number; kind: CashKind; amount: number; reason: string; at: string; actorName: string }
/** Reasons offered as buttons; any other text up to 100 characters is allowed. */
export const CASH_REASONS: Record<CashKind, string[]> = { IN: ['Tambah modal'], OUT: ['Belanja', 'Setor ke pemilik'] }

/** One cashier's drawer at one outlet. While it is open its owner sees no expected cash (blind close). */
export type Shift = {
  id: number; number: string; businessDate: string; outletId: number; userId: number; userName: string
  openingFloat: number; openedAt: string; closedAt: string | null; closedByName: string | null; forced: boolean
  counted: number | null; expected: number | null; difference: number | null; note: string
}
/** The shift with what happened in it. `totals` is null for the owner while the shift is open. */
export type ShiftRecap = {
  shift: Shift
  movements: CashMovement[]
  /** Bills of the outlet not closed yet: a warning on the close screen, never a blocker. */
  openBills: number
  totals: {
    billCount: number; sales: number; payments: { method: PaymentMethod; amount: number }[]; cashSales: number; cashIn: number; cashOut: number
    paidVoids: { count: number; amount: number }
    /** Refunds whose cash came out of this drawer. */
    refunds: { count: number; cash: number }
  } | null
}
export type ShiftFilter = { status?: 'open' | 'closed'; difference?: boolean; userId?: number; from?: string; to?: string }

export type OpenShiftInput = { key: string; openingFloat: number }
export function parseOpenShift(value: unknown): OpenShiftInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'openingFloat'])) return null
  if (typeof value.key !== 'string' || !OPERATION_KEY.test(value.key)) return null
  const openingFloat = parseMoney(value.openingFloat)
  return openingFloat === null ? null : { key: value.key, openingFloat }
}

export type CashInput = { key: string; kind: CashKind; amount: number; reason: string }
export function parseCash(value: unknown): CashInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'kind', 'amount', 'reason'])) return null
  if (typeof value.key !== 'string' || !OPERATION_KEY.test(value.key)) return null
  const amount = parseMoney(value.amount)
  const reason = text(value.reason, 1, 100)
  if ((value.kind !== 'IN' && value.kind !== 'OUT') || amount === null || amount < 1 || reason === null) return null
  return { key: value.key, kind: value.kind, amount, reason }
}

/** Counted cash at close, and the note a difference needs. A forced close also needs it as the reason. */
export type CloseShiftInput = { counted: number; note: string }
export function parseCloseShift(value: unknown): CloseShiftInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['counted', 'note'])) return null
  const counted = parseMoney(value.counted)
  const note = value.note === undefined ? '' : text(value.note, 0, 300)
  return counted === null || note === null ? null : { counted, note }
}

/** Query string of the shift list: `status`, `difference=1`, `userId`, `from`/`to` (opening dates). */
export function parseShiftFilter(query: Record<string, string | undefined>): ShiftFilter | null {
  const filter: ShiftFilter = {}
  if (query.status !== undefined) { if (query.status !== 'open' && query.status !== 'closed') return null; filter.status = query.status }
  if (query.difference !== undefined) { if (query.difference !== '1') return null; filter.difference = true }
  if (query.userId !== undefined) { const id = parseId(query.userId); if (id === null) return null; filter.userId = id }
  if (query.from !== undefined || query.to !== undefined) { const range = parseDateRange(query.from, query.to); if (!range) return null; Object.assign(filter, range) }
  return filter
}

// ---- One-screen cashier (SPEC "Cashier screen (rev 2)") ----

export type StartOrder = { bill: NewBill; item: NewItem }
/** The first tap of a new order: the bill's fields (no mode: the action decides it later) and its first line. */
export function parseStartOrder(value: unknown): StartOrder | null {
  if (!isRecord(value) || !onlyKeys(value, ['key', 'serviceType', 'tableId', 'customerName', 'item'])) return null
  const { item, ...rest } = value
  const bill = parseNewBill({ ...rest, serviceMode: 'POSTPAID' })
  const line = parseNewItem(item)
  return bill && line ? { bill, item: line } : null
}

// ---- Product form (SPEC "Administration and menu", rev 2) ----

/** Where and how a product sells at one outlet. Unchecked (`sell: false`) withdraws it there; price is the outlet's own ("harga khusus" when it differs). */
export type ProductFormOutlet = { outletId: number; sell: boolean; price: number | null; stationId: number | null; skipKitchen: boolean; available: boolean }
export type ProductForm = { productId: number | null; product: ProductInput; modifiers: ProductModifier[]; outlets: ProductFormOutlet[] }
/** What the form shows: the product (null for a new one) and every outlet of the company with its stations and current entry. */
export type ProductFormData = {
  product: Product | null
  outlets: { id: number; code: string; name: string; active: boolean; stations: { id: number; name: string; active: boolean }[]; entry: MenuEntry | null }[]
}

export function parseProductForm(value: unknown): ProductForm | null {
  if (!isRecord(value) || !onlyKeys(value, ['productId', 'name', 'description', 'categoryId', 'modifiers', 'outlets'])) return null
  const productId = value.productId === undefined || value.productId === null ? null : parseIdNumber(value.productId)
  if (value.productId != null && productId === null) return null
  const product = parseNewProduct({ name: value.name, ...(value.description === undefined ? {} : { description: value.description }), ...(value.categoryId === undefined ? {} : { categoryId: value.categoryId }) })
  const modifiers = parseProductModifiers({ modifiers: value.modifiers ?? [] })
  if (!product || !modifiers || !Array.isArray(value.outlets) || value.outlets.length > 100) return null
  const outlets: ProductFormOutlet[] = []
  for (const raw of value.outlets) {
    if (!isRecord(raw) || !onlyKeys(raw, ['outletId', 'sell', 'price', 'stationId', 'skipKitchen', 'available'])) return null
    const outletId = parseIdNumber(raw.outletId)
    const price = raw.price === undefined || raw.price === null ? null : parseMoney(raw.price)
    const stationId = raw.stationId === undefined || raw.stationId === null ? null : parseIdNumber(raw.stationId)
    const skipKitchen = raw.skipKitchen ?? false, available = raw.available ?? true
    if (outletId === null || outlets.some(o => o.outletId === outletId) || typeof raw.sell !== 'boolean' || typeof skipKitchen !== 'boolean' || typeof available !== 'boolean') return null
    if ((raw.price != null && price === null) || (raw.stationId != null && stationId === null) || (raw.sell && price === null)) return null
    outlets.push({ outletId, sell: raw.sell, price, stationId, skipKitchen, available })
  }
  return { productId, product, modifiers, outlets }
}

// ---- Setup wizard and checklist (SPEC "Onboarding and navigation", rev 2) ----

/** One row of the wizard's menu step: a product sold at the outlet at `price`, in the "Dapur" kitchen unless `skipKitchen`. */
export type QuickItem = { name: string; category: string | null; price: number; skipKitchen: boolean }
export type Checklist = { menu: boolean; tables: boolean; staff: boolean; receipt: boolean; firstSale: boolean }

export function parseQuickMenu(value: unknown): QuickItem[] | null {
  if (!isRecord(value) || !onlyKeys(value, ['items']) || !Array.isArray(value.items) || !value.items.length || value.items.length > 50) return null
  const items: QuickItem[] = []
  for (const raw of value.items) {
    if (!isRecord(raw) || !onlyKeys(raw, ['name', 'category', 'price', 'skipKitchen'])) return null
    const name = text(raw.name, 1, 100)
    const category = raw.category === undefined || raw.category === null || raw.category === '' ? null : text(raw.category, 1, 50)
    const price = parseMoney(raw.price)
    const skipKitchen = raw.skipKitchen ?? false
    if (!name || price === null || typeof skipKitchen !== 'boolean' || (raw.category && !category)) return null
    if (items.some(i => i.name.toLowerCase() === name.toLowerCase())) return null
    items.push({ name, category, price, skipKitchen })
  }
  return items
}

export type TableBatch = { labels: string[]; area: string; capacity: number | null }
export const MAX_TABLE_BATCH = 100

/** The labels of a batch: the prefix followed by each number from `from` to `to`. Shared with the dialog's preview. */
export function batchLabels(prefix: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`)
}

/** Tables made at once: `{ count }` (labels 1..count, the wizard) or `{ from, to, prefix?, area?, capacity? }`
 *  (labels prefix+from .. prefix+to, at most 100). The prefix keeps a trailing space ("VIP " makes "VIP 1"). */
export function parseTableBatch(value: unknown): TableBatch | null {
  if (!isRecord(value)) return null
  const whole = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max
  if ('count' in value) {
    if (!onlyKeys(value, ['count']) || !whole(value.count, 1, MAX_TABLE_BATCH)) return null
    return { labels: batchLabels('', 1, value.count as number), area: '', capacity: null }
  }
  if (!onlyKeys(value, ['from', 'to', 'prefix', 'area', 'capacity'])) return null
  if (!whole(value.from, 0, 9999) || !whole(value.to, 0, 9999)) return null
  const from = value.from as number, to = value.to as number
  if (to < from || to - from + 1 > MAX_TABLE_BATCH) return null
  const prefix = value.prefix === undefined ? '' : typeof value.prefix === 'string' && value.prefix.length <= 10 ? value.prefix.trimStart() : null
  const area = value.area === undefined ? '' : text(value.area, 0, 50)
  const capacity = value.capacity === undefined ? null : parseCapacity(value.capacity)
  if (prefix === null || area === null || capacity === undefined) return null
  return { labels: batchLabels(prefix, from, to), area, capacity }
}

// ---- Kiosk screens (kitchen display & customer display) ----

export const SCREEN_KINDS = ['kitchen', 'waiter', 'customer'] as const
export type ScreenKind = (typeof SCREEN_KINDS)[number]
export const SCREEN_KIND_LABELS: Record<ScreenKind, string> = { kitchen: 'Layar dapur', waiter: 'Layar pelayan', customer: 'Layar pelanggan' }
export const SCREEN_NAME_MAX = 80

export type OutletScreen = {
  id: number
  outletId: number
  kind: ScreenKind
  name: string
  stationIds: number[]
  createdAt: string
  lastSeenAt: string | null
  revoked: boolean
}

export type KioskState =
  | { status: 'new' }
  | { status: 'pending'; code: string; expiresAt: string }
  | { status: 'paired'; screen: { id: number; kind: ScreenKind; name: string; outletId: number; outletName: string; outletCode: string } }

export type KioskKitchenQueue = KitchenQueue & {
  screenName: string
  outletName: string
  outletCode: string
}

export type KioskWaiterView = {
  screenName: string
  outletName: string
  outletCode: string
  waiterScreen: boolean
  groups: ReadyGroup[]
  tables: OccupiedTable[]
}

const isScreenKind = (value: unknown): value is ScreenKind => typeof value === 'string' && (SCREEN_KINDS as readonly string[]).includes(value)

function parseOptionalStationIds(value: unknown): number[] | undefined | null {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 50) return null
  const ids = value.map(parseId)
  if (ids.some(id => id === null)) return null
  return [...new Set(ids as number[])]
}

export type ApproveScreenInput = { code: string; name: string; kind: ScreenKind; stationIds: number[] }
export function parseApproveScreen(value: unknown): ApproveScreenInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['code', 'name', 'kind', 'stationIds'])) return null
  const code = typeof value.code === 'string' ? value.code.replace(/\s+/g, '') : ''
  const name = text(value.name, 1, SCREEN_NAME_MAX)
  const kind = value.kind === undefined ? 'kitchen' : value.kind
  const stationIds = parseOptionalStationIds(value.stationIds)
  if (!/^\d{6}$/.test(code) || name === null || !isScreenKind(kind) || stationIds === null) return null
  return { code, name, kind, stationIds: stationIds ?? [] }
}

export type UpdateScreenInput = { name?: string; stationIds?: number[]; revoked?: boolean }
export function parseUpdateScreen(value: unknown): UpdateScreenInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'stationIds', 'revoked'])) return null
  const out: UpdateScreenInput = {}
  if ('name' in value) { const name = text(value.name, 1, SCREEN_NAME_MAX); if (name === null) return null; out.name = name }
  if ('stationIds' in value) { const stationIds = parseOptionalStationIds(value.stationIds); if (!stationIds) return null; out.stationIds = stationIds }
  if ('revoked' in value) { if (value.revoked !== true) return null; out.revoked = true }
  return Object.keys(out).length ? out : null
}

// ---- Customer display (pole display / second screen) ----

export const DISPLAY_THEMES = ['light', 'dark'] as const
export type DisplayTheme = (typeof DISPLAY_THEMES)[number]
export const MAX_DISPLAY_SLIDES = 8
export const SLIDE_MAX_BYTES = 1_500_000

export type CustomerDisplaySlide = { id: number; sortOrder: number }

export type CustomerDisplayConfig = {
  enabled: boolean
  theme: DisplayTheme
  showItems: boolean
  thankYouSeconds: number
  slideSeconds: number
  welcomeText: string
  tickerText: string
  slides: CustomerDisplaySlide[]
}

export type CustomerDisplayBill = {
  id: number
  number: string
  status: 'OPEN' | 'PAID'
  serviceType: ServiceType
  tableLabel: string | null
  total: number
  charges: Charges
  settledAt: string | null
  cashChange: number | null
  items: { id: number; name: string; qty: number; unitPrice: number; lineTotal: number; modifiers: string[] }[]
}

export type KioskCustomerView = {
  screenName: string
  outletName: string
  outletCode: string
  config: CustomerDisplayConfig
  bill: CustomerDisplayBill | null
}

export type UpdateCustomerDisplayInput = Partial<{
  enabled: boolean
  theme: DisplayTheme
  showItems: boolean
  thankYouSeconds: number
  slideSeconds: number
  welcomeText: string
  tickerText: string
}>

export function parseCustomerDisplayConfig(value: unknown): UpdateCustomerDisplayInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['enabled', 'theme', 'showItems', 'thankYouSeconds', 'slideSeconds', 'welcomeText', 'tickerText'])) return null
  const out: UpdateCustomerDisplayInput = {}
  const whole = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max
  if ('enabled' in value) { if (typeof value.enabled !== 'boolean') return null; out.enabled = value.enabled }
  if ('theme' in value) { if (value.theme !== 'light' && value.theme !== 'dark') return null; out.theme = value.theme }
  if ('showItems' in value) { if (typeof value.showItems !== 'boolean') return null; out.showItems = value.showItems }
  if ('thankYouSeconds' in value) { if (!whole(value.thankYouSeconds, 1, 60)) return null; out.thankYouSeconds = value.thankYouSeconds as number }
  if ('slideSeconds' in value) { if (!whole(value.slideSeconds, 3, 120)) return null; out.slideSeconds = value.slideSeconds as number }
  if ('welcomeText' in value) { const t = text(value.welcomeText, 1, 200); if (t === null) return null; out.welcomeText = t }
  if ('tickerText' in value) { const t = text(value.tickerText, 0, 500); if (t === null) return null; out.tickerText = t }
  return Object.keys(out).length ? out : null
}

export function detectSlideMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return null
}

// Work that locks or blocks changes to outlet setup. Kept in one place so the rules read together.

/** True once the outlet has its first bill (even a canceled one), which locks its timezone: bill numbers and report days must never shift. */
export const outletHasBills = (sql: SqlStorage, outletId: number): boolean =>
  sql.exec('SELECT 1 FROM resto_bills WHERE outlet_id = ? LIMIT 1', outletId).toArray().length > 0

/** True while the outlet has a bill that is neither canceled nor operationally closed. */
export const outletHasUnfinishedWork = (sql: SqlStorage, outletId: number): boolean =>
  sql.exec("SELECT 1 FROM resto_bills WHERE outlet_id = ? AND status IN ('OPEN', 'PAID') AND closed_at IS NULL LIMIT 1", outletId).toArray().length > 0

/** True while a line routed to this kitchen station has not reached DELIVERED, CANCELED, or VOID. */
export const stationHasUnfinishedWork = (sql: SqlStorage, outletId: number, stationId: number): boolean =>
  sql.exec("SELECT 1 FROM resto_bill_items WHERE outlet_id = ? AND status IN ('ADDED', 'SENT', 'IN_PREP', 'READY') AND station_id = ? LIMIT 1", outletId, stationId).toArray().length > 0

/** True while an unclosed, non-canceled bill is assigned to this table (a paid but unclosed bill still occupies it). */
export const tableHasUnfinishedWork = (sql: SqlStorage, tableId: number): boolean =>
  sql.exec("SELECT 1 FROM resto_bills WHERE table_id = ? AND status <> 'CANCELED' AND closed_at IS NULL LIMIT 1", tableId).toArray().length > 0

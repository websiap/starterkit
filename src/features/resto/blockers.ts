// Work that blocks locking or archiving outlet setup. There are no bills yet (step 5) and no kitchen work (step 6),
// so nothing blocks today. Each check is already called where the rule applies; later steps only fill these in.

/** True once the outlet has its first bill, which locks its timezone (bill numbers and report days must never shift). */
export const outletHasBills = (_sql: SqlStorage, _outletId: number): boolean => false

/** True while the outlet has unclosed bills or undelivered items. */
export const outletHasUnfinishedWork = (_sql: SqlStorage, _outletId: number): boolean => false

/** True while a non-canceled item at this kitchen station is not yet delivered or voided. */
export const stationHasUnfinishedWork = (_sql: SqlStorage, _stationId: number): boolean => false

/** True while an unclosed, non-canceled bill is assigned to this table. */
export const tableHasUnfinishedWork = (_sql: SqlStorage, _tableId: number): boolean => false

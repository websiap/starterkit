/** The paired screen a change came from. The actor stays the manager who paired it; the row says which screen it was. */
export type Via = { screenId: number; name: string }

export type AuditEvent = {
  via?: Via
  companyId: number
  outletId?: number
  actorUserId: number
  entity: string
  entityId?: string
  action: string
  reason?: string
  /** What changed, in words or old → new values (for example a timezone or a price). Same secrecy rule as the rest. */
  detail?: string
}

/**
 * Appends one audit row. Call it inside the same transaction as the change it records. Never pass passwords,
 * session tokens, or other secrets: only ids, actions, and the human reason.
 */
export function writeAudit(sql: SqlStorage, event: AuditEvent) {
  sql.exec(`INSERT INTO resto_audit (company_id, outlet_id, actor_user_id, entity, entity_id, action, reason, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, event.companyId, event.outletId ?? null, event.actorUserId, event.entity, event.entityId ?? null, event.action, event.reason ?? null, event.via ? `${event.detail ?? ''} (lewat layar ${event.via.name})`.trim() : event.detail ?? null)
}

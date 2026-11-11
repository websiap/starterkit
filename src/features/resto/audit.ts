export type AuditEvent = {
  companyId: number
  outletId?: number
  actorUserId: number
  entity: string
  entityId?: string
  action: string
  reason?: string
}

/**
 * Appends one audit row. Call it inside the same transaction as the change it records. Never pass passwords,
 * session tokens, or other secrets: only ids, actions, and the human reason.
 */
export function writeAudit(sql: SqlStorage, event: AuditEvent) {
  sql.exec(`INSERT INTO resto_audit (company_id, outlet_id, actor_user_id, entity, entity_id, action, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, event.companyId, event.outletId ?? null, event.actorUserId, event.entity, event.entityId ?? null, event.action, event.reason ?? null)
}

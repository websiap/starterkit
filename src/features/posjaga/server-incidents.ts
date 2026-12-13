// Incidents: reading them with their timeline, and adding to it. Runs in the Durable Object.
import { statusAfter, type Incident, type IncidentStatus, type IncidentUpdate, type UpdateInput } from './contract'
import { audioOf, photosOf } from './server-files'
import { Refused, nameOf } from './server-guests'

/** Incidents matching `where` (a condition on `i`), in `order`, with their whole timeline. */
export function readIncidents(sql: SqlStorage, where: string, params: SqlStorageValue[], order = 'i.occurred_at DESC, i.id'): Incident[] {
  const rows = sql.exec<Omit<Incident, 'updates' | 'photos' | 'audio'>>(`SELECT i.id, i.shift_id, s.slot_name AS shift_name, i.user_id, ${nameOf('u')} AS officer,
      i.occurred_at, i.place, i.description, i.status, i.lat, i.lng
    FROM pj_incidents i JOIN users u ON u.id = i.user_id JOIN pj_shifts s ON s.id = i.shift_id WHERE ${where} ORDER BY ${order}`, ...params).toArray()
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const updates = sql.exec<Omit<IncidentUpdate, 'photos'> & { incident_id: string }>(`SELECT x.id, x.incident_id, x.shift_id, ${nameOf('u')} AS officer, x.status, x.note, x.changed_at
    FROM pj_incident_updates x JOIN users u ON u.id = x.user_id
    WHERE x.incident_id IN (SELECT value FROM json_each(?)) ORDER BY x.changed_at, x.created_at, x.rowid`, JSON.stringify(ids)).toArray()
  const photos = photosOf(sql, [...ids, ...updates.map((update) => update.id)])
  const audio = audioOf(sql, ids)
  const updatesOf = Map.groupBy(updates, (update) => update.incident_id)
  return rows.map((row) => ({
    ...row,
    updates: (updatesOf.get(row.id) ?? []).map(({ incident_id: _, ...update }) => ({ ...update, photos: photos.get(update.id) ?? [] })),
    photos: photos.get(row.id) ?? [], audio: audio.get(row.id) ?? [],
  }))
}

/**
 * Adds to an incident's timeline. The status only moves forward, so a late update is kept as history only.
 * `shiftId` null marks an admin's entry. Call inside a transaction.
 */
export function recordUpdate(sql: SqlStorage, userId: number, shiftId: string | null, incidentId: string, update: UpdateInput) {
  const incident = sql.exec<{ status: IncidentStatus }>('SELECT status FROM pj_incidents WHERE id = ?', incidentId).toArray()[0]
  if (!incident) throw new Refused('Kejadian tidak ditemukan.')
  if (sql.exec('SELECT 1 FROM pj_incident_updates WHERE id = ?', update.id).toArray().length) throw new Refused('Perkembangan ini sudah ada.')
  sql.exec('INSERT INTO pj_incident_updates (id, incident_id, user_id, shift_id, status, note, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    update.id, incidentId, userId, shiftId, update.status, update.note, update.changed_at)
  sql.exec('UPDATE pj_incidents SET status = ?, updated_at = unixepoch() WHERE id = ?', statusAfter(incident.status, update.status), incidentId)
}

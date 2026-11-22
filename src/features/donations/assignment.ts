// The weighted CS team of a campaign (docs/donations/DESIGN.md §3 `campaign_cs`, INVENTORY 4.3). Runs inside the
// Durable Object.
//
// An administrator assigns CS members (accounts with the CS capability, from phase 1) to a campaign with a positive
// weight. New donations are divided among them by weight: `pickAssignee` turns the membership's `assigned` counter
// into a deterministic choice, so the same state always picks the same member and the counts converge to the
// weights. The counter grows in the donation transaction (phase 3); this slice builds the team and the pick.
import { adminActor } from './accounts'
import type { CampaignCs, CampaignCsPage, DomainError } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Kampanye tidak ditemukan.', status: 404 }

const campaignOf = (sql: SqlStorage, id: number) =>
  sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', id).toArray()[0]

/** The campaign's assigned CS members, and the CS members it could still assign (active, capable, not yet on it). */
export function listCampaignCs(sql: SqlStorage, userId: number, campaignId: number): CampaignCsPage | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  if (!campaignOf(sql, campaignId)) return missing
  const members = sql.exec<{ user_id: number; name: string; weight: number; assigned: number; can_mark_paid: number }>(
    `SELECT donations_campaign_cs.user_id, coalesce(donations_parties.name, nullif(users.display_name, ''), users.username) AS name,
       weight, assigned, coalesce(donations_staff.can_mark_paid, 0) AS can_mark_paid
     FROM donations_campaign_cs JOIN users ON users.id = donations_campaign_cs.user_id
     LEFT JOIN donations_parties ON donations_parties.user_id = users.id
     LEFT JOIN donations_staff ON donations_staff.user_id = users.id
     WHERE campaign_id = ? ORDER BY name COLLATE NOCASE`, campaignId).toArray()
    .map(row => ({ userId: row.user_id, name: row.name, weight: row.weight, assigned: row.assigned, canMarkPaid: row.can_mark_paid === 1 }))
  const eligible = sql.exec<{ id: number; name: string }>(
    `SELECT users.id, coalesce(donations_parties.name, nullif(users.display_name, ''), users.username) AS name
     FROM users JOIN donations_staff ON donations_staff.user_id = users.id
     LEFT JOIN donations_parties ON donations_parties.user_id = users.id
     WHERE users.active = 1 AND users.role <> 'admin' AND users.id NOT IN (SELECT user_id FROM donations_campaign_cs WHERE campaign_id = ?)
     ORDER BY name COLLATE NOCASE`, campaignId).toArray()
    .map(row => ({ userId: row.id, name: row.name }))
  return { members, eligible }
}

/**
 * Adds a CS member to the campaign, changes their weight, or removes them (`weight` null). Only an active account
 * with the CS capability can be assigned; an administrator already has every CS permission and is not a CS row.
 * Removing a member keeps their donations (they keep the `assigned` count of their gifts); only the membership goes.
 */
export function setCampaignCs(storage: Storage, userId: number, campaignId: number, targetId: number, weight: number | null): CampaignCsPage | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!campaignOf(sql, campaignId)) return missing
    const now = Date.now()
    if (weight === null) {
      sql.exec('DELETE FROM donations_campaign_cs WHERE campaign_id = ? AND user_id = ?', campaignId, targetId)
    } else {
      const target = sql.exec<{ role: string; active: number; cs: number }>(
        `SELECT users.role, users.active, (donations_staff.user_id IS NOT NULL) AS cs
         FROM users LEFT JOIN donations_staff ON donations_staff.user_id = users.id WHERE users.id = ?`, targetId).toArray()[0]
      if (!target) return { error: 'Anggota tidak ditemukan.', status: 404 }
      if (target.role === 'admin') return { error: 'Admin sudah menangani semua kampanye.', status: 409 }
      if (!target.cs) return badInput('Yang ditugaskan harus CS. Jadikan anggota ini CS dulu di halaman Anggota.')
      if (!target.active) return badInput('Akun ini tidak aktif. Aktifkan dulu di halaman Pengguna.')
      sql.exec(`INSERT INTO donations_campaign_cs (campaign_id, user_id, weight, assigned, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?)
        ON CONFLICT(campaign_id, user_id) DO UPDATE SET weight = excluded.weight, updated_at = excluded.updated_at`,
        campaignId, targetId, weight, now, now)
    }
    return listCampaignCs(sql, userId, campaignId)
  })
}

/**
 * The deterministic weighted pick (DESIGN §3): which CS member takes the donation that is number `seed` of the
 * campaign's assignments. Members are walked in a stable order (by user id); each owns a run of sequence numbers
 * proportional to their weight, so the counts converge to the weights whatever the order of donations. Pure.
 */
export function pickAssignee(members: Pick<CampaignCs, 'userId' | 'weight'>[], seed: number): number | null {
  if (!members.length) return null
  const ordered = [...members].sort((a, b) => a.userId - b.userId)
  const total = ordered.reduce((sum, member) => sum + member.weight, 0)
  let n = ((seed % total) + total) % total
  for (const member of ordered) {
    if (n < member.weight) return member.userId
    n -= member.weight
  }
  throw new Error('unreachable')
}

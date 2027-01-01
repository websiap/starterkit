import { administrator, sessionHash } from '@/features/auth/server'
import { parseCompanyName, type Company, type RestoError } from './contract'
import { writeAudit } from './audit'
import { findActiveAccountId, parseAccountIdentifier } from './members'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const invalid = (error: string): RestoError => ({ error, status: 400 })

/**
 * Starter admins only, including the very first company. Names the first company admin (an existing active
 * account, possibly the starter admin itself). Public signup alone never reaches this.
 */
export async function createCompany(storage: Storage, token: string | null, value: unknown): Promise<{ company: Company } | RestoError> {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  const name = parseCompanyName(input?.name)
  const identifier = parseAccountIdentifier(input?.adminUsername)
  if (!name || !identifier) return invalid('Isi nama perusahaan dan username atau email admin pertama.')
  const tokenHash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, tokenHash)
    if ('error' in actor) return actor
    const first = findActiveAccountId(storage.sql, identifier)
    if (first === null) return { error: 'Akun admin pertama tidak ditemukan.', status: 404 }
    const company = storage.sql.exec<Company>('INSERT INTO resto_companies (name, created_by) VALUES (?, ?) RETURNING id, name', name, actor.id).one()
    storage.sql.exec('INSERT INTO resto_members (company_id, user_id, is_admin, active) VALUES (?, ?, 1, 1)', company.id, first)
    writeAudit(storage.sql, { companyId: company.id, actorUserId: actor.id, entity: 'company', entityId: String(company.id), action: 'company.create' })
    writeAudit(storage.sql, { companyId: company.id, actorUserId: actor.id, entity: 'member', entityId: String(first), action: 'member.grant_admin' })
    return { company }
  })
}

export function getCompany(sql: SqlStorage, userId: number, companyId: number): { company: Company } | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  const company = sql.exec<Company>('SELECT id, name FROM resto_companies WHERE id = ?', companyId).toArray()[0]
  return company ? { company } : notFound
}

export function renameCompany(storage: Storage, userId: number, companyId: number, value: unknown): { company: Company } | RestoError {
  const name = parseCompanyName((value as { name?: unknown } | null)?.name)
  if (!name) return invalid('Nama perusahaan tidak valid.')
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    const company = storage.sql.exec<Company>('UPDATE resto_companies SET name = ? WHERE id = ? RETURNING id, name', name, companyId).one()
    writeAudit(storage.sql, { companyId, actorUserId: userId, entity: 'company', entityId: String(companyId), action: 'company.rename' })
    return { company }
  })
}

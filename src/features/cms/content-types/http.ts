// The request and refusals of the type form routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { fileRouteConflict } from '@/features/cms/templates/routes'
import type { DefinitionError } from './contract'
import type { TypeQuestion, TypeSave } from './form'

export async function readSave(c: Context<Env>): Promise<TypeSave | null> {
  const body = await c.req.json().catch(() => null) as { definition?: unknown; schemaVersion?: unknown; token?: unknown; values?: unknown; pages?: unknown; pagesWere?: unknown } | null
  if (!body || typeof body !== 'object' || !Number.isSafeInteger(body.schemaVersion) || (body.schemaVersion as number) < 0) return null
  return {
    definition: body.definition, schemaVersion: body.schemaVersion as number,
    ...(typeof body.token === 'string' ? { token: body.token } : {}),
    // Checked with the migration document it becomes part of.
    ...(body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? { values: body.values as TypeSave['values'] } : {}),
    ...(typeof body.pagesWere === 'string' ? { pagesWere: body.pagesWere } : {}),
    ...(body.pages === null ? { pages: null } : typeof (body.pages as { address?: unknown } | undefined)?.address === 'string' ? { pages: { address: (body.pages as { address: string }).address.trim() } } : {}),
  }
}

export const BAD_SAVE = { error: 'Kirim definition dan schemaVersion yang dibuka.' }

/** An address that a file of the site or the app already answers: only the Worker knows those (SPEC §5). */
export function addressErrors(save: TypeSave): DefinitionError[] {
  const address = save.pages?.address
  if (!address || !/^[a-z0-9-]+$/.test(address)) return []
  const taken = [`/${address}`, `/${address}/:slug`, `/${address}/*path`].some(pattern => fileRouteConflict(pattern))
  return taken ? [{ path: 'address', message: `Alamat /${address} dipakai aplikasi. Pilih alamat lain.` }] : []
}

export const formRefusal = (c: Context<Env>, refusal: { errors: DefinitionError[] } | { conflict: string } | { blocked: string } | { questions: TypeQuestion[] }) =>
  'errors' in refusal ? c.json({ error: refusal.errors[0]?.message ?? 'Periksa isian yang ditandai.', errors: refusal.errors }, 400)
    : 'questions' in refusal ? c.json({ error: `Masih ada ${refusal.questions.length} isi yang belum dijawab.`, questions: refusal.questions }, 409)
      : c.json({ error: 'conflict' in refusal ? refusal.conflict : refusal.blocked }, 409)

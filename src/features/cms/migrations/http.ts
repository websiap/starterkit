// Worker-side helpers for the migration API routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { MigrationWrite } from './server'

export const migrationNotFound = (c: Context<Env>) => c.json({ error: 'Migrasi tidak ditemukan.' }, 404)

export function migrationResponse(c: Context<Env>, result: MigrationWrite | null, status: 200 | 201 = 200) {
  if (!result) return migrationNotFound(c)
  if ('errors' in result) return c.json({ error: 'Dokumen migrasi tidak valid.', errors: result.errors }, 400)
  if ('conflict' in result) return c.json({ error: 'Migrasi sudah diubah orang lain sejak dibuka. Muat versi terbaru sebelum menyimpan lagi.', current: result.conflict }, 409)
  if ('error' in result) return c.json({ error: result.error }, 409)
  return c.json(result.migration, status)
}

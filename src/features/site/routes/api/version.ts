import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { BUILD } from '@/server/build'
import { migrations } from '@/server/migrations'

// Public on purpose: the web installer (docs/decisions/0002-web-installer.md) reads the live build before an upgrade.
// `migrations` are this build's, in order: the database has applied them, or applies them when it next starts. It
// refuses to start on a name its Worker does not know, so an upgrade must ship every one of these names.
export const access = 'public'

export const GET: Handler<Env> = c =>
  c.json({ ...BUILD, migrations: migrations.map(migration => migration.name) }, 200, { 'Cache-Control': 'no-store' })

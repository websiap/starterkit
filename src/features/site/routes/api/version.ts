import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { BUILD } from '@/server/build'
import { migrations } from '@/server/migrations'

// Public on purpose: the web installer (docs/decisions/0002-web-installer.md) reads the live build before an upgrade.
// `migrations` are this build's, in order: the database has applied them, or applies them when it next starts. It
// refuses to start on a name its Worker does not know, so an upgrade must ship every one of these names.
// `capabilities` are what this build's code can do, whatever its secrets: `admin-recovery` means /recover works once the
// Worker has an ADMIN_RECOVERY_CODE secret, and `backup-export` that /api/backup/export works once it has a
// BACKUP_EXPORT_CODE secret.
export const access = 'public'

const CAPABILITIES = ['admin-recovery', 'backup-export']

export const GET: Handler<Env> = c =>
  c.json({ ...BUILD, migrations: migrations.map(migration => migration.name), capabilities: CAPABILITIES }, 200, { 'Cache-Control': 'no-store' })

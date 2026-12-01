import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { canExportBackup } from '../../../contract'
import { issueCode } from '../../../codes'

// "Backup sekarang": a ten-minute, single-use BACKUP_EXPORT_CODE on the member's Worker. The browser then downloads
// the backup from the app itself; it never passes through the installer.
export const POST: Handler<Env> = c => issueCode(c, {
  secret: 'BACKUP_EXPORT_CODE', lifetimeSeconds: 600,
  supported: (probe, app) => canExportBackup(probe, app.usecase),
  unsupported: 'Backup dari installer belum tersedia untuk versi aplikasi ini. Perbarui aplikasinya, atau buat backup di Admin > Backup aplikasi.',
})

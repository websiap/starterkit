import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { canRecoverAdmin } from '../../../contract'
import { issueCode } from '../../../codes'

// A dedicated endpoint so the relay never accepts arbitrary secret writes or returns a secret response from Cloudflare.
export const POST: Handler<Env> = c => issueCode(c, {
  secret: 'ADMIN_RECOVERY_CODE', lifetimeSeconds: 3600, checkSetup: true,
  supported: (probe, app) => canRecoverAdmin(probe, app.usecase),
  unsupported: 'Pemulihan admin belum tersedia untuk aplikasi ini. Pastikan aplikasi sudah disiapkan dan memakai versi yang mendukung pemulihan.',
})

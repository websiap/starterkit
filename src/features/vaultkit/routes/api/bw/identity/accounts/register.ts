import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { errorModel } from '@/features/vaultkit/http'

// Bitwarden's "Create account" is refused: a vault is turned on from /app/vault by a signed-in starter account (SPEC).
export const POST = (c: Context<Env>) => errorModel(c, 'Pendaftaran lewat aplikasi Bitwarden ditutup. Masuk ke situs ini dan aktifkan brankas di /app/vault.', 403)

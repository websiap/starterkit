import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { errorModel } from '@/features/vaultkit/http'

// The same answer for every email, so it reveals no accounts. Hints are not kept (SPEC).
export const POST = (c: Context<Env>) => errorModel(c, 'VaultKit tidak menyimpan petunjuk master password. Periksa lembar darurat Anda.')

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { maskPhone, parseOtpCode } from '@/features/gb/gobiz/contract'
import { otpLogin } from '@/features/gb/gobiz/client'
import { finishLogin, gobizFailure } from '@/features/gb/gobiz/http'
import { database } from '@/server/db'
import { unseal } from '@/features/gb/crypto'

/** POST {otp}: exchanges the SMS code for a GoBiz session. Each pending code allows 5 attempts. */
export const POST: Handler<Env> = async (c) => {
  const input = parseOtpCode(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const db = database(c.env)
  const challenge = await db.gbTakeGobizOtp()
  if (challenge === 'none') return c.json({ error: 'Minta kode OTP dulu.' }, 409)
  if (challenge === 'expired') return c.json({ error: 'Kode OTP sudah kedaluwarsa. Minta kode baru.' }, 409)
  try {
    const tokens = await otpLogin(input.otp, await unseal(c.env.DATA_KEY, challenge.otp_token_sealed), await db.gbGobizConfig(), challenge.device_id)
    return await finishLogin(c, maskPhone(challenge.phone), tokens)
  } catch (error) { return gobizFailure(c, error) }
}

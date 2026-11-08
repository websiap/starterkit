import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { maskPhone, parseOtpCode } from '@/features/gobiz/contract'
import { gobizConfig, otpLogin } from '@/features/gobiz/client'
import { finishLogin, gobizFailure } from '@/features/gobiz/http'
import { database } from '@/server/db'
import { unseal } from '@/server/crypto'

/** POST {otp}: exchanges the SMS code for a GoBiz session. Each pending code allows 5 attempts. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const input = parseOtpCode(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const challenge = await database(c.env).takeGobizOtp(c.get('user').id, id)
  if (challenge === 'missing') return merchantMissing(c)
  if (challenge === 'none') return c.json({ error: 'Minta kode OTP dulu.' }, 409)
  if (challenge === 'expired') return c.json({ error: 'Kode OTP sudah kedaluwarsa. Minta kode baru.' }, 409)
  try {
    const tokens = await otpLogin(input.otp, await unseal(c.env.DATA_KEY, challenge.otp_token_sealed), gobizConfig(c.env), challenge.device_id)
    return await finishLogin(c, id, maskPhone(challenge.phone), tokens)
  } catch (error) { return gobizFailure(c, error) }
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { maskPhone, parseOtpRequest, type OtpSent } from '@/features/gobiz/contract'
import { gobizConfig, requestOtp } from '@/features/gobiz/client'
import { gobizFailure } from '@/features/gobiz/http'
import { database } from '@/server/db'
import { seal } from '@/server/crypto'

/**
 * POST {phone}: asks GoBiz to send a login code by SMS to the outlet account's phone. The otp_token GoBiz
 * returns is sealed and kept on the server for the verify step; the dashboard only learns the code length
 * and timers. At most 3 codes per 10 minutes per user (GoBiz itself limits these requests too).
 */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const userId = c.get('user').id
  const db = database(c.env)
  if (!id || !await db.getMerchant(userId, id)) return merchantMissing(c)
  const input = parseOtpRequest(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const limited = await db.hitRateLimit(`gobiz-otp:${userId}`, Date.now(), 3, 10 * 60_000)
  if (limited) return c.json({ error: `Terlalu sering meminta OTP. Coba lagi dalam ${Math.ceil(limited.retryAfter / 60)} menit.` }, 429)
  try {
    const deviceId = crypto.randomUUID()
    const challenge = await requestOtp(input.phone, gobizConfig(c.env), deviceId)
    const now = Date.now()
    const expiresAt = now + challenge.expiresInSeconds * 1000
    if (!await db.saveGobizOtp(userId, id, input.phone, await seal(c.env.DATA_KEY, challenge.otpToken), deviceId, expiresAt)) return merchantMissing(c)
    const sent: OtpSent = { phone: maskPhone(input.phone), length: challenge.length, expires_at: expiresAt, resend_at: challenge.resendAfterSeconds ? now + challenge.resendAfterSeconds * 1000 : null }
    return c.json(sent)
  } catch (error) { return gobizFailure(c, error) }
}

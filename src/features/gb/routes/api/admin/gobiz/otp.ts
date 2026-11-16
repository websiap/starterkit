import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { maskPhone, parseOtpRequest, type OtpSent } from '@/features/gb/gobiz/contract'
import { requestOtp } from '@/features/gb/gobiz/client'
import { gobizFailure } from '@/features/gb/gobiz/http'
import { database } from '@/server/db'
import { seal } from '@/features/gb/crypto'

/**
 * POST {phone}: asks GoBiz to send a login code by SMS to the outlet account's phone. The otp_token GoBiz
 * returns is sealed and kept on the server for the verify step; the dashboard only learns the code length
 * and timers. At most 3 codes per 10 minutes (GoBiz itself limits these requests too).
 */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  const input = parseOtpRequest(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const limited = await db.gbHitRateLimit('gobiz-otp', Date.now(), 3, 10 * 60_000)
  if (limited) return c.json({ error: `Terlalu sering meminta OTP. Coba lagi dalam ${Math.ceil(limited.retryAfter / 60)} menit.` }, 429)
  try {
    const deviceId = crypto.randomUUID()
    const challenge = await requestOtp(input.phone, await db.gbGobizConfig(), deviceId)
    const now = Date.now()
    const expiresAt = now + challenge.expiresInSeconds * 1000
    await db.gbSaveGobizOtp(input.phone, await seal(c.env.DATA_KEY, challenge.otpToken), deviceId, expiresAt)
    const sent: OtpSent = { phone: maskPhone(input.phone), length: challenge.length, expires_at: expiresAt, resend_at: challenge.resendAfterSeconds ? now + challenge.resendAfterSeconds * 1000 : null }
    return c.json(sent)
  } catch (error) { return gobizFailure(c, error) }
}

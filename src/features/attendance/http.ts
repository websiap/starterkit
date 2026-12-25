import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { isFailure } from '@/features/common/contract'
import { jsonInput } from '@/features/auth/http'
import { SELFIE } from '@/features/files/contract'
import { parseJpegDataUrl, storeJpeg } from '@/features/files/server'
import { database } from '@/server/db'
import { parsePosition } from './contract'

/**
 * Shared by check-in and check-out: validate position and selfie, store the selfie, record the punch, and delete the
 * stored selfie again if the punch is refused (outside the radius, already checked in, …) so no orphan file stays.
 * A check-out with `finish_overtime: true` closes the running overtime with the same selfie. It is stored twice: a photo is
 * deleted with its row, so two rows never share a key.
 */
export async function punch(c: Context<Env>, kind: 'check-in' | 'check-out') {
  const input = await jsonInput(c)
  const position = parsePosition(input)
  if (!position) return c.json({ error: 'Lokasi tidak valid. Izinkan akses lokasi lalu coba lagi.' }, 400)
  const photo = parseJpegDataUrl(input?.photo, SELFIE.maxBytes)
  if (!photo) return c.json({ error: 'Foto selfie wajib dan harus berupa JPEG (maks. 250 KB).' }, 400)
  const key = await storeJpeg(c.env.FILES, 'attendance', photo)
  const overtimeKey = kind === 'check-out' && input?.finish_overtime === true ? await storeJpeg(c.env.FILES, 'overtime', photo) : null
  const db = database(c.env)
  const user = c.get('user')
  const result = kind === 'check-in' ? await db.absensiCheckIn(user.id, position, key, input?.face)
    : overtimeKey ? await db.absensiCheckOutWithOvertime(user.id, position, key, overtimeKey, input?.face)
    : await db.absensiCheckOut(user.id, position, key, input?.face)
  if (isFailure(result)) await c.env.FILES.delete(overtimeKey ? [key, overtimeKey] : key)
  return respond(c, result, kind === 'check-in' ? 201 : 200)
}

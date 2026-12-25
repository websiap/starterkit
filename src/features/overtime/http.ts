import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { parsePosition } from '@/features/attendance/contract'
import { isFailure } from '@/features/common/contract'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { SELFIE } from '@/features/files/contract'
import { parseJpegDataUrl, storeJpeg } from '@/features/files/server'
import { database } from '@/server/db'
import { REVIEW_NOTE_MAX, parseOutside } from '@/features/review/contract'
import { OVERTIME_LIMITS, parseOvertimeStart } from './contract'

/** Start or finish an incidental overtime session: validate position and selfie, store the selfie, and delete it again if the request is refused. */
export async function overtimePunch(c: Context<Env>, kind: 'start' | 'finish') {
  const input = await jsonInput(c)
  const position = parsePosition(input)
  if (!position) return c.json({ error: 'Lokasi tidak valid. Izinkan akses lokasi lalu coba lagi.' }, 400)
  const started = kind === 'start' ? parseOvertimeStart({ instruction: input?.instruction, detail: input?.detail }) : null
  if (kind === 'start' && !started) return c.json({ error: `Isi instruksi lembur (maks. ${OVERTIME_LIMITS.instruction} karakter).` }, 400)
  const outside = input?.outside === undefined ? null : parseOutside(input.outside)
  if (input?.outside !== undefined && !outside) return c.json({ error: `Pilih alasan absen di luar area. Untuk "Lainnya", isi keterangannya (maks. ${REVIEW_NOTE_MAX} karakter).` }, 400)
  const photo = parseJpegDataUrl(input?.photo, SELFIE.maxBytes)
  if (!photo) return c.json({ error: 'Foto selfie wajib dan harus berupa JPEG (maks. 250 KB).' }, 400)
  const key = await storeJpeg(c.env.FILES, 'overtime', photo)
  const db = database(c.env)
  const userId = c.get('user').id
  const result = started ? await db.absensiStartOvertime(userId, position, key, started, input?.face, outside) : await db.absensiFinishOvertime(userId, position, key, input?.face, outside)
  if (isFailure(result)) await c.env.FILES.delete(key)
  return respond(c, result, kind === 'start' ? 201 : 200)
}

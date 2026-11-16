import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { REPORT_NOTE_MAX } from '@/features/attendance/contract'
import { isFailure, text } from '@/features/common/contract'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { REPORT } from '@/features/files/contract'
import { parseJpegDataUrl, storeJpeg } from '@/features/files/server'
import { database } from '@/server/db'

/** POST /api/attendance/report: an optional work report (photo + note) for the open check-in. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const kind = input?.kind
  const note = text(input?.note ?? '', REPORT_NOTE_MAX)
  if ((kind !== 'start' && kind !== 'end') || note === null) return c.json({ error: `Pilih jenis laporan (awal atau akhir). Keterangan maksimal ${REPORT_NOTE_MAX} karakter.` }, 400)
  const photo = parseJpegDataUrl(input?.photo, REPORT.maxBytes)
  if (!photo) return c.json({ error: 'Foto laporan wajib dan harus berupa JPEG (maks. 300 KB).' }, 400)
  const key = await storeJpeg(c.env.FILES, 'report', photo)
  const result = await database(c.env).absensiSaveReport(c.get('user').id, kind, note, key)
  if (isFailure(result)) await c.env.FILES.delete(key)
  return respond(c, result, 201)
}

// Worker-side helpers shared by the entry API routes: reading IDs and revisions, and turning Durable Object results
// into responses with Indonesian messages.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { DeleteBlock, WriteResult } from './server'
import { isRevision } from './contract'

/** A positive integer from a path or query parameter, or null. */
export function idParam(value: string | undefined): number | null {
  if (!value || !/^[1-9]\d{0,15}$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

/** `expectedRevision` from a JSON body, or null. */
export async function expectedRevision(c: Context<Env>): Promise<{ expected: number; body: Record<string, unknown> } | null> {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body || typeof body !== 'object' || !isRevision(body.expectedRevision)) return null
  return { expected: body.expectedRevision as number, body }
}

export const missingRevision = (c: Context<Env>) => c.json({ error: 'Kirim expectedRevision dari revisi draf yang sedang dibuka.' }, 400)
export const entryNotFound = (c: Context<Env>) => c.json({ error: 'Konten tidak ditemukan.' }, 404)

export function writeResponse(c: Context<Env>, result: WriteResult | null, status: 200 | 201 = 200) {
  if (!result) return entryNotFound(c)
  if ('errors' in result) return c.json({ error: 'Periksa isian yang ditandai.', fields: result.errors, clash: result.clash }, 400)
  if ('conflict' in result) {
    return c.json({ error: 'Konten ini sudah diubah orang lain sejak dibuka. Bandingkan dengan versi terbaru sebelum menyimpan lagi.', current: result.conflict }, 409)
  }
  return c.json(result.entry, status)
}

export const homePageResponse = (c: Context<Env>) => c.json({ error: 'Halaman ini dipakai sebagai beranda. Pilih beranda lain dulu.' }, 409)

export const blockedResponse = (c: Context<Env>, blocked: DeleteBlock, named: string) => c.json({
  error: blocked.children.length
    ? `Halaman ini masih punya subhalaman. Pindahkan atau hapus subhalamannya dulu. Subhalaman: ${named}.`
    : `Konten ini masih ditautkan oleh konten lain. Ditautkan dari: ${named}.`,
  blocked,
}, 409)

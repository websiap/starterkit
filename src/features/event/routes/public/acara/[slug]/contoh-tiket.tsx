import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTicketDesign, type TicketDesignInput } from '@/features/event/contract'
import { canPreview } from '@/features/event/http'
import { Island, publicPage } from '@/features/event/site/Document'
import { database } from '@/server/db'

/** A sample ticket for the ticket design editor (`?pratinjau&desain=<json>`, the unsaved design). Signed-in staff only. */
export const GET: Handler<Env> = async (c) => {
  const path = `/acara/${c.req.param('slug')}/contoh-tiket`
  const sample = await canPreview(c) ? await database(c.env).eventTicketSample(c.req.param('slug') ?? '', draftOf(c.req.query('desain'))) : null
  if (!sample) {
    c.status(404)
    return publicPage(c, { title: 'Halaman tidak ditemukan', path, noindex: true }, <p class="py-16 text-center text-muted-foreground">Halaman tidak ditemukan.</p>)
  }
  return publicPage(c, { title: 'Contoh tiket', path, noindex: true },
    <Island page="ticket-sample"><p class="py-16 text-center text-muted-foreground">Memuat tiket…</p></Island>, { page: 'ticket-sample', data: { sample } })
}

/** The design in the query; null (the saved one) when there is none or it is not valid. */
function draftOf(raw: string | undefined): TicketDesignInput | null {
  try {
    const draft = parseTicketDesign(JSON.parse(raw ?? 'null'))
    return typeof draft === 'string' ? null : draft
  } catch { return null }
}

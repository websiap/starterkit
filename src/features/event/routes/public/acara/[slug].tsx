import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { canPreview } from '@/features/event/http'
import { formatRange } from '@/features/event/format'
import { Island, publicPage } from '@/features/event/site/Document'

/**
 * The event page. Details are server-rendered (search engines and link previews read them); the ticket box is the
 * React island, with the event's dates as its data.
 */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const preview = await canPreview(c)
  const event = await database(c.env).eventPublic(slug, preview)
  if (!event) {
    c.status(404)
    return publicPage(c, { title: 'Acara tidak ditemukan', path: `/acara/${slug}`, noindex: true }, <div class="mx-auto max-w-md space-y-3 py-16 text-center">
      <h1 class="text-2xl font-semibold">Acara tidak ditemukan</h1>
      <p class="text-muted-foreground">Acara ini tidak ada, belum dibuka, atau sudah diarsipkan.</p>
      <a href="/" class="inline-block text-sm underline">Lihat acara lain</a>
    </div>)
  }
  const first = event.dates[0]
  const paragraphs = event.description.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  return publicPage(c, { title: event.title, description: event.description, path: `/acara/${event.slug}`, noindex: event.status !== 'live' }, <div class="space-y-6">
    {event.status === 'draft' && <p class="rounded-lg border border-warning/40 bg-warning/10 px-4 py-2 text-sm">Pratinjau: acara ini masih draf dan belum terlihat oleh publik.</p>}
    <div class="h-40 rounded-2xl bg-gradient-to-br from-primary/30 via-primary/10 to-accent sm:h-56" />
    <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <article class="space-y-6">
        <header class="space-y-2">
          {event.category && <p class="text-sm font-medium text-primary">{event.category}</p>}
          <h1 class="text-3xl font-semibold tracking-tight">{event.title}</h1>
          <p class="text-muted-foreground">{first
            ? event.kind === 'recurring' && event.dates.length > 1 ? `${event.dates.length} jadwal, berikutnya ${formatRange(first.starts_at, first.ends_at, event.timezone)}` : formatRange(first.starts_at, first.ends_at, event.timezone)
            : 'Belum ada jadwal mendatang'}</p>
        </header>
        <section class="space-y-1 rounded-xl border bg-background p-4">
          <h2 class="text-sm font-medium text-muted-foreground">Lokasi</h2>
          {event.location_type === 'online'
            ? <p>Online. Tautan bergabung muncul di halaman pesanan setelah pesanan selesai.</p>
            : <>
              <p class="font-medium">{event.venue_name || 'Lokasi akan diumumkan'}</p>
              {event.venue_address && <p class="text-sm text-muted-foreground">{event.venue_address}</p>}
              {event.maps_url && <a href={event.maps_url} target="_blank" rel="noreferrer" class="text-sm underline">Buka peta</a>}
            </>}
        </section>
        {paragraphs.length > 0 && <section class="space-y-3">
          <h2 class="text-lg font-semibold">Tentang acara</h2>
          {paragraphs.map((p) => <p class="whitespace-pre-line leading-relaxed">{p}</p>)}
        </section>}
      </article>
      <aside class="lg:sticky lg:top-6 lg:self-start">
        <Island page="event">
          <div class="rounded-xl border bg-background p-5 text-sm text-muted-foreground">Memuat tiket…</div>
        </Island>
      </aside>
    </div>
  </div>, { page: 'event', data: { event, preview } })
}

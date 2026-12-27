import type { Handler } from 'hono'
import type { Child } from 'hono/jsx'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { canPreview } from '@/features/event/http'
import { formatRange } from '@/features/event/format'
import { mediaUrl, parseDesign, type EventDesign, type PublicEvent } from '@/features/event/contract'
import { Island, publicPage } from '@/features/event/site/Document'
import { PUBLIC_EVENT_PAGE_CACHE_CONTROL } from '@/features/event/cache'

/**
 * The event page. Details are server-rendered (search engines and link previews read them); the ticket box is the
 * React island, with the event's dates as its data. Its look follows the event's design: cover, accent, layout
 * (Klasik or Fokus), and the order of its sections. Signed-in staff previewing (`?pratinjau`) may pass a design that is
 * not saved yet (`&desain=<json>`), for the editor's live preview.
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
  const design = preview ? draftDesign(c.req.query('desain'), event.design) : event.design
  const first = event.dates[0]
  const when = first
    ? event.kind === 'recurring' && event.dates.length > 1 ? `${event.dates.length} jadwal, berikutnya ${formatRange(first.starts_at, first.ends_at, event.timezone)}` : formatRange(first.starts_at, first.ends_at, event.timezone)
    : event.cancelled ? `Jadwal semula: ${formatRange(event.cancelled.starts_at, event.cancelled.ends_at, event.timezone)}` : 'Belum ada jadwal mendatang'
  const focus = design.layout === 'focus'
  const tickets = <Island page="event"><div class="rounded-xl border bg-background p-5 text-sm text-muted-foreground">Memuat tiket…</div></Island>
  const sections = design.sections.filter((s) => s.visible).map((s) => SECTIONS[s.id](event, design)).filter(Boolean)
  const header = <header class={focus ? 'space-y-2 text-center' : 'space-y-2'}>
    {event.category && <p class="text-sm font-medium text-primary">{event.category}</p>}
    <h1 class="text-3xl font-semibold tracking-tight">{event.title}</h1>
    <p class="text-muted-foreground">{when}</p>
  </header>

  return publicPage(c, {
    title: `${event.cancelled ? 'Dibatalkan: ' : ''}${event.seo.title || event.title}`, description: event.seo.description || event.description, path: `/acara/${event.slug}`,
    noindex: event.status !== 'live' || !event.seo.index, image: event.cover_key, accent: design.accent,
    cacheControl: preview ? 'no-store' : PUBLIC_EVENT_PAGE_CACHE_CONTROL,
  }, <div class="space-y-6">
    {event.status === 'draft' && <p class="rounded-lg border border-warning/40 bg-warning/10 px-4 py-2 text-sm">Pratinjau: acara ini masih draf dan belum terlihat oleh publik.</p>}
    {event.cover_key
      ? <img src={mediaUrl(event.cover_key)} alt="" class={`aspect-[3/1] w-full rounded-2xl object-cover ${focus ? 'mx-auto max-w-3xl' : ''}`} />
      : <div class={`h-40 rounded-2xl bg-gradient-to-br from-primary/30 via-primary/10 to-accent sm:h-56 ${focus ? 'mx-auto max-w-3xl' : ''}`} />}
    {event.cancelled && <section class="space-y-1 rounded-xl border border-destructive/40 bg-destructive/10 p-4">
      <h2 class="font-semibold">Acara ini dibatalkan</h2>
      <p class="text-sm">Tiketnya tidak lagi dijual. Sudah memesan? Buka tautan pesanan Anda, atau cari lewat <a href="/cek-pesanan" class="underline">Cek pesanan</a>.</p>
    </section>}
    {event.cancelled
      ? <article class={`space-y-8 ${focus ? 'mx-auto max-w-2xl' : 'max-w-3xl'}`}>{header}{sections}</article>
      : focus
      ? <div class="mx-auto max-w-2xl space-y-8">{header}{tickets}{sections}</div>
      : <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <article class="space-y-8">{header}{sections}</article>
        <aside class="lg:sticky lg:top-6 lg:self-start">{tickets}</aside>
      </div>}
  </div>, { page: 'event', data: { event: { ...event, description: '', design: undefined, seo: undefined }, preview } })
}

/** A draft design from the editor; its gallery may only reorder or drop saved photos. Invalid drafts are ignored. */
function draftDesign(raw: string | undefined, saved: EventDesign): EventDesign {
  if (!raw) return saved
  try {
    const draft = parseDesign(JSON.parse(raw))
    return typeof draft === 'string' ? saved : { ...draft, gallery: draft.gallery.filter((key) => saved.gallery.includes(key)) }
  } catch { return saved }
}

const SECTIONS: Record<EventDesign['sections'][number]['id'], (event: PublicEvent, design: EventDesign) => Child> = {
  description: (event) => {
    const paragraphs = event.description.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    return paragraphs.length > 0 && <section class="space-y-3">
      <h2 class="text-lg font-semibold">Tentang acara</h2>
      {paragraphs.map((p) => <p class="whitespace-pre-line leading-relaxed">{p}</p>)}
    </section>
  },
  location: (event) => <section class="space-y-1 rounded-xl border bg-background p-4">
    <h2 class="text-sm font-medium text-muted-foreground">Lokasi</h2>
    {event.location_type === 'online'
      ? <p>Online. Tautan bergabung muncul di halaman pesanan setelah pesanan selesai.</p>
      : <>
        <p class="font-medium">{event.venue_name || 'Lokasi akan diumumkan'}</p>
        {event.venue_address && <p class="text-sm text-muted-foreground">{event.venue_address}</p>}
        {event.maps_url && <a href={event.maps_url} target="_blank" rel="noreferrer" class="text-sm underline">Buka peta</a>}
      </>}
  </section>,
  faq: (_event, design) => design.faq.length > 0 && <section class="space-y-3">
    <h2 class="text-lg font-semibold">Pertanyaan umum</h2>
    <div class="divide-y rounded-xl border bg-background">{design.faq.map((item) => <details class="group px-4 py-3">
      <summary class="flex cursor-pointer list-none items-center justify-between gap-3 font-medium marker:hidden [&::-webkit-details-marker]:hidden">
        {item.question}<span aria-hidden="true" class="text-muted-foreground transition-transform group-open:rotate-180">⌄</span>
      </summary>
      {item.answer && <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{item.answer}</p>}
    </details>)}</div>
  </section>,
  gallery: (_event, design) => design.gallery.length > 0 && <section class="space-y-3">
    <h2 class="text-lg font-semibold">Galeri</h2>
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">{design.gallery.map((key) => <a href={mediaUrl(key)} target="_blank" rel="noreferrer">
      <img src={mediaUrl(key)} alt="" loading="lazy" class="aspect-square w-full rounded-lg object-cover transition-opacity hover:opacity-90" />
    </a>)}</div>
  </section>,
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import { formatDay, formatTime, rupiah } from '@/features/event/format'
import { TIMEZONES } from '@/features/event/recurrence'
import { publicPage } from '@/features/event/site/Document'
import { PUBLIC_EVENT_PAGE_CACHE_CONTROL } from '@/features/event/cache'
import { mediaUrl } from '@/features/event/contract'

/** The organizer page: upcoming events as cards, then past ones. Server-rendered, no JavaScript. */
export const GET: Handler<Env> = async (c) => {
  const title = siteTitle(c.get('publicSettings'))
  const settings = c.get('publicSettings')
  const about = settings?.['event.organizerAbout'] ?? ''
  const contact = settings?.['event.organizerContact'] ?? ''
  const website = settings?.['event.organizerWebsite'] ?? ''
  const instagram = settings?.['event.organizerInstagram'] ?? ''
  const db = database(c.env)
  const [page, look] = await Promise.all([db.eventOrganizerPage(title), db.eventOrganizerDesign()])
  const links = [
    // A link only when the contact is exactly one WhatsApp number or one email; otherwise plain text.
    contact && { label: contact, href: /^\+?[0-9][0-9\s-]{6,}$/.test(contact) ? `https://wa.me/${contact.replace(/\D/g, '').replace(/^0/, '62')}` : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? `mailto:${contact}` : null },
    website && { label: website.replace(/^https:\/\//, '').replace(/\/$/, ''), href: website },
    instagram && { label: `@${instagram}`, href: `https://instagram.com/${instagram}` },
  ].filter((l): l is { label: string; href: string | null } => !!l)
  return publicPage(c, { title, description: about || `Acara dari ${title}. Lihat jadwal dan pesan tiket.`, path: '/', cacheControl: PUBLIC_EVENT_PAGE_CACHE_CONTROL }, <div class="space-y-10">
    {look.cover_key && <img src={mediaUrl(look.cover_key)} alt="" class="aspect-[3/1] w-full rounded-2xl object-cover" />}
    <section class="space-y-3">
      <div class="flex items-center gap-4">
        {look.logo_key && <img src={mediaUrl(look.logo_key)} alt="" class="size-16 rounded-xl border bg-background object-contain" />}
        <h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
      </div>
      {about ? about.split(/\n\s*\n/).map((p) => <p class="max-w-prose whitespace-pre-line text-muted-foreground">{p}</p>)
        : <p class="text-muted-foreground">Acara mendatang. Pilih acara untuk melihat jadwal dan memesan tiket.</p>}
      {links.length > 0 && <p class="flex flex-wrap gap-x-4 gap-y-1 text-sm">{links.map((l) => l.href
        ? <a href={l.href} target="_blank" rel="noreferrer" class="underline underline-offset-4">{l.label}</a> : <span>{l.label}</span>)}</p>}
    </section>
    {page.upcoming.length === 0
      ? <p class="rounded-xl border border-dashed bg-background p-8 text-center text-muted-foreground">Belum ada acara yang dibuka. Kunjungi lagi nanti.</p>
      : <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {page.upcoming.map((event) => <a href={`/acara/${event.slug}`} class="group flex flex-col overflow-hidden rounded-xl border bg-background transition-shadow hover:shadow-md">
          {event.cover_key ? <img src={mediaUrl(event.cover_key)} alt="" loading="lazy" class="h-24 w-full object-cover" /> : <div class="h-24 bg-gradient-to-br from-primary/25 via-primary/10 to-accent" />}
          <div class="flex flex-1 flex-col gap-2 p-4">
            <h2 class="font-semibold leading-snug group-hover:underline">{event.title}</h2>
            <p class="text-sm text-muted-foreground">
              {formatDay(event.next_starts_at!, event.timezone)} · {formatTime(event.next_starts_at!, event.timezone)} {TIMEZONES[event.timezone].label}
              {event.kind === 'recurring' && event.date_count > 1 ? ` · ${event.date_count} jadwal` : ''}
            </p>
            <p class="text-sm text-muted-foreground">{event.location_type === 'online' ? 'Online' : event.venue_name || ' '}</p>
            {event.from_price !== null && <p class="mt-auto pt-2 text-sm font-medium">{event.from_price === 0 ? 'Gratis' : `Mulai ${rupiah(event.from_price)}`}</p>}
          </div>
        </a>)}
      </section>}
    {look.show_past && page.past.length > 0 && <section class="space-y-3">
      <h2 class="text-lg font-semibold">Acara yang sudah berlalu</h2>
      <ul class="divide-y rounded-xl border bg-background">
        {page.past.map((event) => <li><a href={`/acara/${event.slug}`} class="flex justify-between gap-4 px-4 py-3 text-sm hover:bg-accent">
          <span>{event.title}</span><span class="text-muted-foreground">{event.last_ends_at && formatDay(event.last_ends_at, event.timezone)}</span>
        </a></li>)}
      </ul>
    </section>}
  </div>)
}

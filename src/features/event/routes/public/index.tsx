import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import { formatDay, formatTime, rupiah } from '@/features/event/format'
import { TIMEZONES } from '@/features/event/recurrence'
import { publicPage } from '@/features/event/site/Document'

/** The organizer page: upcoming events as cards, then past ones. Server-rendered, no JavaScript. */
export const GET: Handler<Env> = async (c) => {
  const title = siteTitle(c.get('publicSettings'))
  const page = await database(c.env).eventOrganizerPage(title)
  return publicPage(c, { title, description: `Acara dari ${title}. Lihat jadwal dan pesan tiket.`, path: '/' }, <div class="space-y-10">
    <section class="space-y-2">
      <h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
      <p class="text-muted-foreground">Acara mendatang. Pilih acara untuk melihat jadwal dan memesan tiket.</p>
    </section>
    {page.upcoming.length === 0
      ? <p class="rounded-xl border border-dashed bg-background p-8 text-center text-muted-foreground">Belum ada acara yang dibuka. Kunjungi lagi nanti.</p>
      : <section class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {page.upcoming.map((event) => <a href={`/acara/${event.slug}`} class="group flex flex-col overflow-hidden rounded-xl border bg-background transition-shadow hover:shadow-md">
          <div class="h-24 bg-gradient-to-br from-primary/25 via-primary/10 to-accent" />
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
    {page.past.length > 0 && <section class="space-y-3">
      <h2 class="text-lg font-semibold">Acara yang sudah berlalu</h2>
      <ul class="divide-y rounded-xl border bg-background">
        {page.past.map((event) => <li><a href={`/acara/${event.slug}`} class="flex justify-between gap-4 px-4 py-3 text-sm hover:bg-accent">
          <span>{event.title}</span><span class="text-muted-foreground">{event.last_ends_at && formatDay(event.last_ends_at, event.timezone)}</span>
        </a></li>)}
      </ul>
    </section>}
  </div>)
}

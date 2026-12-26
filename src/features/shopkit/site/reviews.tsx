// Stars and reviews on the storefront (Hono JSX; from `usecase/kioslink`). Reviews are plain text: JSX escapes them.
import { averageText, HIDDEN_NAME, type ReviewPage, type ReviewTotal } from '../review'

/** `★ 4,7 (12)` on cards and the product page. */
export const Rating = ({ total, class: extra = '' }: { total: ReviewTotal; class?: string }) =>
  <span class={`inline-flex items-center gap-1 ${extra}`} role="img" aria-label={`${averageText(total)} dari 5 bintang, ${total.count} ulasan`}>
    <span class="text-amber-500">★</span><span class="font-medium">{averageText(total)}</span><span class="text-muted-foreground">({total.count})</span>
  </span>

const Stars = ({ rating }: { rating: number }) =>
  <span class="tracking-wide text-amber-500" role="img" aria-label={`${rating} dari 5 bintang`}>{'★'.repeat(rating)}<span class="text-muted-foreground/40">{'★'.repeat(5 - rating)}</span></span>

export function ReviewItems({ page }: { page: ReviewPage }) {
  const day = new Intl.DateTimeFormat('id-ID', { timeZone: page.timeZone, dateStyle: 'long' })
  return <ul class="divide-y">{page.items.map((r) => <li class="space-y-1.5 py-4 text-[15px] first:pt-0" data-review={r.id}>
    <p class="flex flex-wrap items-center gap-x-2 text-sm"><Stars rating={r.rating} /><span class="min-w-0 break-words font-medium">{r.name || HIDDEN_NAME}</span><span class="text-muted-foreground">{day.format(r.at)}</span></p>
    {r.body && <p class="whitespace-pre-line break-words">{r.body}</p>}
    {r.reply && <div class="rounded-lg bg-muted px-3 py-2 text-sm"><p class="font-medium">Balasan toko</p><p class="whitespace-pre-line break-words">{r.reply}</p></div>}
  </li>)}</ul>
}

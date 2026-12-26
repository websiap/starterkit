// Stars and reviews on the storefront (SPEC 19). Reviews are plain text: JSX escapes them.
import { averageText, HIDDEN_NAME, type PublicReview, type ReviewTotal } from '../review'
import { formatDay } from '../time'

/** `★ 4,7 (12)` on cards and the product page. */
export const Rating = ({ total }: { total: ReviewTotal }) =>
  <span class="k-rating" role="img" aria-label={`${averageText(total)} dari 5 bintang, ${total.count} ulasan`}><b>★</b> {averageText(total)} <small>({total.count})</small></span>

const Stars = ({ rating }: { rating: number }) =>
  <span class="k-given" role="img" aria-label={`${rating} dari 5 bintang`}>{'★'.repeat(rating)}<i>{'★'.repeat(5 - rating)}</i></span>

export const ReviewItems = ({ items, zone }: { items: PublicReview[]; zone: string }) => <ul class="k-reviews">
  {items.map((r) => <li>
    <p class="k-review-head"><b>{r.name || HIDDEN_NAME}</b><Stars rating={r.rating} /><small>{formatDay(r.at, zone)}</small></p>
    {r.body && <p class="k-review-text">{r.body}</p>}
    {r.reply && <div class="k-reply"><b>Balasan penjual</b><p class="k-review-text">{r.reply}</p></div>}
  </li>)}
</ul>

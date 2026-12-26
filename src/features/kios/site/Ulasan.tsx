// `/p/:code/ulasan` (SPEC 19): all reviews of a product, 20 per page.
import type { ProductView } from '../contract'
import type { ReviewPage } from '../review'
import { Back } from './Order'
import { Rating, ReviewItems } from './Reviews'
import { productPath } from './Storefront'

export function ReviewsView({ product, page, first, zone, profile, name }: {
  product: NonNullable<ProductView['product']>; page: ReviewPage; first: boolean; zone: string; profile: ProductView['profile']; name: string
}) {
  const path = productPath(product.code)
  return <>
    <Back href="/" profile={profile} name={name} />
    <section class="k-card k-review-card">
      <h1>Ulasan <a href={path}>{product.title}</a></h1>
      {product.reviews && <p><Rating total={product.reviews} /></p>}
      {page.items.length ? <ReviewItems items={page.items} zone={zone} /> : <p class="k-muted">{first ? 'Belum ada ulasan.' : 'Tidak ada ulasan lagi.'}</p>}
      {page.next !== null && <a class="k-link" href={`${path}/ulasan?sebelum=${page.next}`}>Ulasan sebelumnya</a>}
      {!first && <a class="k-link" href={`${path}/ulasan`}>Ulasan terbaru</a>}
    </section>
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}

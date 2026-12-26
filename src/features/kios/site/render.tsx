import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { cacheControlUntil } from '../cache'
import { plainText } from '../description'
import { atMoment, nextFlashChange } from '../flash'
import { blockShows } from '../blocks'
import { productViewOf, storefrontOf } from '../public-cache'
import { creatorName, NotFound, pagePath, productPath, ProductPageView, StorefrontPage, storePage } from './Storefront'
import { CheckoutView, OrderView } from './Order'
import { MemberArea, MemberSignIn } from './Member'
import { buyerHash } from '../http'

/** Renders the storefront's home page (`slug` null) or a tab, or its 404 page, in the creator's theme. */
export async function renderStorefront(c: Context<Env>, slug: string | null) {
  const data = await storefrontOf(slug, () => database(c.env).kiosStorefront(slug))
  const name = creatorName(data.profile, c)
  const theme = data.profile.theme
  const { page } = data
  if (!page) {
    c.status(404)
    return storePage(c, { title: 'Halaman tidak ditemukan', path: c.req.path, cacheControl: 'no-store', noindex: true, theme }, <NotFound data={data} name={name} />)
  }
  const title = page.home ? name : `${page.title} · ${name}`
  const now = Date.now()
  const cacheControl = cacheControlUntil(nextFlashChange(Object.values(data.products).map((p) => p.flash), now), now)
  return storePage(c, { title, description: data.profile.about, path: pagePath(page), cacheControl, theme },
    <StorefrontPage data={{ ...data, page }} name={name} now={now} />)
}

/** A product page, or the storefront's 404 when the product is deleted, hidden, or outside its block's show window. */
export async function renderProduct(c: Context<Env>, code: string, checkout = false) {
  const data = await productViewOf(code, () => database(c.env).kiosProductView(code))
  const name = creatorName(data.profile, c)
  const theme = data.profile.theme
  const { product } = data
  const now = Date.now()
  if (!product || !blockShows({ visible: true, show_from: product.showFrom, show_until: product.showUntil }, now)) {
    c.status(404)
    return storePage(c, { title: 'Halaman tidak ditemukan', path: c.req.path, cacheControl: 'no-store', noindex: true, theme },
      <NotFound data={{ profile: data.profile, pages: [], page: null, blocks: [], products: {} }} name={name} />)
  }
  const cacheControl = cacheControlUntil(nextFlashChange([product.flash], now), now)
  if (checkout) {
    return storePage(c, { title: `Checkout ${product.title} · ${name}`, path: `${productPath(product.code)}/checkout`, cacheControl, noindex: true, theme, script: 'checkout' },
      <CheckoutView data={{ ...data, product }} name={name} now={now} />)
  }
  return storePage(c, { title: `${product.title} · ${name}`, description: plainText(product.description), path: productPath(product.code), cacheControl, theme, script: atMoment(product, now).sale ? 'product' : undefined },
    <ProductPageView data={{ ...data, product }} name={name} now={now} />)
}

/** The buyer's order page: never cached, and 404 unless the secret matches (SPEC 10, TC-16). */
export async function renderOrder(c: Context<Env>, number: string, secret: string) {
  const db = database(c.env)
  const [order, view] = await Promise.all([/^KL-\d{6}-\d{4,}$/.test(number) && /^[0-9a-f]{24}$/.test(secret) ? db.kiosOrder(number, secret) : null, db.kiosOrderPage()])
  const name = creatorName(view.profile, c)
  if (!order) {
    c.status(404)
    return storePage(c, { title: 'Halaman tidak ditemukan', path: c.req.path, cacheControl: 'no-store', noindex: true, theme: view.profile.theme },
      <NotFound data={{ profile: view.profile, pages: [], page: null, blocks: [], products: {} }} name={name} />)
  }
  return storePage(c, { title: `Pesanan ${order.number} · ${name}`, path: c.req.path, cacheControl: 'no-store', noindex: true, theme: view.profile.theme, script: 'checkout' },
    <OrderView order={order} secret={secret} zone={view.zone} profile={view.profile} name={name} />)
}

/** Area Pembeli (`/member`, SPEC 11): the sign-in form, or the session's purchases. Never cached. */
export async function renderMember(c: Context<Env>) {
  const db = database(c.env)
  const [area, view] = await Promise.all([buyerHash(c).then((hash) => (hash ? db.kiosBuyerArea(hash) : null)), db.kiosOrderPage()])
  const name = creatorName(view.profile, c)
  const meta = { path: '/member', cacheControl: 'no-store', noindex: true, theme: view.profile.theme, script: 'checkout' as const }
  return area
    ? storePage(c, { ...meta, title: `Pembelian Saya · ${name}` }, <MemberArea area={area} zone={view.zone} profile={view.profile} name={name} />)
    : storePage(c, { ...meta, title: `Area Pembeli · ${name}` }, <MemberSignIn profile={view.profile} name={name} />)
}

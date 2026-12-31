/** @jsxImportSource react */
// The storefront's script, on every page: the cart count in the header, the product gallery, and the React island
// (`#shopkit-root`, whose `data-page` says which screen mounts, with its data in `#shopkit-data`).
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import type { StoreProduct } from '../picker'
import { onCartCount } from './cart'
import { AccountPage, ForgotForm, LoginForm, ResetForm, SignupForm } from './AccountForms'
import type { Account } from '../customer'
import type { StoreBundle } from '../bundle'
import { BundleBuy } from './BundleBuy'
import { CartPage } from './CartPage'
import { CheckoutLink, CheckoutPage, RecoverCart } from './CheckoutPage'
import { InvoiceActions, LookupForm, type InvoiceIsland } from './InvoiceActions'
import type { PoListView } from '../po'
import { PoFill } from './PoFill'
import { PoPay } from './PoPay'
import { AffiliatePage } from './AffiliatePage'
import { AffiliateSignup } from './AffiliateSignup'
import type { AffiliateSignupPageView, StoreAffiliateView } from '../affiliate-contract'
import { BalancePage } from './BalancePage'
import type { StoreBalanceView } from '../balance-contract'
import { PointsPage } from './PointsPage'
import type { StorePointsView } from '../rewards'
import { ProductBuy } from './ProductBuy'
import { countPurchase } from './purchase'
import { ResellerSignup, type ResellerIsland } from './ResellerSignup'
import { ReviewForms } from './ReviewForms'

onCartCount((count) => {
  for (const badge of document.querySelectorAll<HTMLElement>('[data-cart-count]')) {
    badge.textContent = count > 99 ? '99+' : String(count)
    badge.hidden = count === 0
  }
})

const mainImage = document.querySelector<HTMLImageElement>('[data-main-image]')
for (const thumb of document.querySelectorAll<HTMLButtonElement>('[data-thumb]')) {
  thumb.addEventListener('click', () => {
    if (mainImage) mainImage.src = thumb.dataset.thumb!
    for (const other of document.querySelectorAll('[data-thumb]')) other.setAttribute('aria-pressed', String(other === thumb))
  })
}

// Copy buttons (`data-copy`): the invoice's amount and account numbers. A link with it (Lacak, for a courier whose page
// takes no number from an address) copies while it opens.
for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-copy]')) {
  link.addEventListener('click', () => { void navigator.clipboard.writeText(link.dataset.copy!) })
}
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-copy]')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.dataset.copy!)
    const label = button.textContent
    button.textContent = 'Tersalin'
    setTimeout(() => { button.textContent = label }, 1500)
  })
}

const root = document.getElementById('shopkit-root')
const island = document.getElementById('shopkit-data')
const reviews = document.getElementById('shopkit-reviews')
if (island || root) {
  const data = JSON.parse(island?.textContent || '{}') as { product?: StoreProduct; chosen?: (number | null)[]; bundle?: StoreBundle; invoice?: InvoiceIsland; account?: Account; turnstile?: string; reseller?: ResellerIsland; po?: PoListView; points?: StorePointsView; balance?: StoreBalanceView; affiliate?: StoreAffiliateView; affiliateTermsHtml?: string; affiliateAgreedHtml?: string; affiliateSignup?: AffiliateSignupPageView; recover?: Parameters<typeof RecoverCart>[0]['data'] }
  const screens: Record<string, () => ReactNode> = {
    product: () => <ProductBuy product={data.product!} start={data.chosen!} />,
    bundle: () => <BundleBuy bundle={data.bundle!} />,
    cart: () => <CartPage />,
    checkout: () => <CheckoutPage turnstileKey={data.turnstile ?? ''} />,
    'checkout-link': () => <CheckoutLink />,
    recover: () => <RecoverCart data={data.recover!} />,
    invoice: () => <InvoiceActions data={data.invoice!} />,
    lookup: () => <LookupForm />,
    login: () => <LoginForm />,
    signup: () => <SignupForm />,
    forgot: () => <ForgotForm />,
    reset: () => <ResetForm />,
    account: () => <AccountPage account={data.account!} />,
    points: () => <PointsPage initial={data.points!} />,
    balance: () => <BalancePage initial={data.balance!} />,
    affiliate: () => <AffiliatePage initial={data.affiliate!} latestHtml={data.affiliateTermsHtml ?? ''} agreedHtml={data.affiliateAgreedHtml ?? ''} />,
    'affiliate-signup': () => <AffiliateSignup data={data.affiliateSignup!} initialTermsHtml={data.affiliateTermsHtml ?? ''} />,
    'po-pay': () => <PoPay list={data.po!} turnstileKey={data.turnstile ?? ''} />,
    po: () => <PoFill list={data.po!} />,
    reseller: () => <ResellerSignup data={data.reseller!} />,
  }
  const toaster = <Toaster position="top-center" richColors />
  if (data.invoice) void countPurchase(data.invoice)
  if (root) createRoot(root).render(<>{screens[root.dataset.page ?? '']?.()}{toaster}</>)
  // Beri Ulasan stands lower on the invoice page than its other actions, which a page may not have.
  if (reviews) createRoot(reviews).render(<><ReviewForms data={data.invoice!} />{!root && toaster}</>)
}

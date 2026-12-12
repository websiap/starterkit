/** @jsxImportSource react */
// The storefront's script, on every page: the cart count in the header, the product gallery, and the React island
// (`#shopkit-root`, whose `data-page` says which screen mounts, with its data in `#shopkit-data`).
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import type { StoreProduct } from '../picker'
import { onCartCount } from './cart'
import { CartPage } from './CartPage'
import { ProductBuy } from './ProductBuy'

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

const root = document.getElementById('shopkit-root')
if (root) {
  const data = JSON.parse(document.getElementById('shopkit-data')?.textContent || '{}') as { product?: StoreProduct }
  const screens: Record<string, () => ReactNode> = {
    product: () => <ProductBuy product={data.product!} />,
    cart: () => <CartPage />,
  }
  createRoot(root).render(<>
    {screens[root.dataset.page ?? '']?.()}
    <Toaster position="top-center" richColors />
  </>)
}

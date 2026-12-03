/** @jsxImportSource react */
import { useEffect } from 'react'
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useProducts, workspacePath } from './current-product'

/**
 * The pages before the product workspace (release 0.1.0): `/app/masukan`, `/app/bantuan`, and `/app/rilis` with
 * `?p=<slug>` open that section of the product's workspace (the first product without one), keeping the other params.
 */
export function legacySection(section: string) {
  return function LegacySection() {
    const [params] = useSearchParams()
    const { data: products } = useProducts()
    if (!products) return null
    const product = products.find(item => item.slug === params.get('p')) ?? products[0]
    if (!product) return <Navigate to="/app/produk" replace />
    const rest = new URLSearchParams(params)
    rest.delete('p')
    return <Navigate to={`${workspacePath(product.slug, section)}${rest.size ? `?${rest}` : ''}`} replace />
  }
}

const TABS = new Set(['widget', 'ai', 'aturan', 'sso'])

/**
 * The admin pages before the product workspace: `/admin`, `/admin/feedback/produk[?baru=1]`, and
 * `/admin/feedback/produk/<slug>[?tab=]` move to `/app`, another SPA, so the browser leaves with a full load.
 */
export function AdminRedirect() {
  const { slug } = useParams()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const tab = params.get('tab') ?? ''
  const target = slug ? workspacePath(slug, TABS.has(tab) ? tab : 'umum') : `/app/produk${params.get('baru') === '1' ? '?baru=1' : ''}`
  useEffect(() => { location.replace(target) }, [target])
  return null
}

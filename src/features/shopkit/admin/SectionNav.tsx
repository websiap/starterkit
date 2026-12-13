/** @jsxImportSource react */
import { NavLink } from 'react-router-dom'
import { cn } from '@/ui/utils'
import { currentAccess } from '../access-client'
import { pageAllowed } from '../permissions'

export type SectionLink = { to: string; label: string }

/** The pages of one menu this staff account may open, as tabs under the header (Berdu's second column). */
export function SectionNav({ links, label }: { links: SectionLink[]; label: string }) {
  return <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto border-b">
    {links.filter((link) => pageAllowed(currentAccess(), link.to)).map((link) => <NavLink key={link.to} to={link.to} end className={({ isActive }) => cn(
      'whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors',
      isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
    )}>{link.label}</NavLink>)}
  </nav>
}

/** Pengaturan's pages. Pembayaran joins in Phase 4. */
export const SETTINGS_LINKS: SectionLink[] = [
  { to: '/admin/settings/general', label: 'General' },
  { to: '/admin/settings/payment', label: 'Pembayaran' },
  { to: '/admin/settings/shipping', label: 'Pengiriman' },
  { to: '/admin/users', label: 'Staf' },
  { to: '/admin/staff', label: 'Hak Akses' },
]

/** Produk's pages. Impor joins in Phase 9. */
export const PRODUCT_LINKS: SectionLink[] = [
  { to: '/admin/product/list', label: 'Produk' },
  { to: '/admin/inventory', label: 'Kelola Stok' },
  { to: '/admin/product/category/list', label: 'Kategori' },
  { to: '/admin/product/catalog/list', label: 'Katalog' },
  { to: '/admin/product/bundle/list', label: 'Bundle' },
  { to: '/admin/product/specs', label: 'Spesifikasi' },
]

/** Tampilan's pages. */
export const DESIGN_LINKS: SectionLink[] = [
  { to: '/admin/design/page', label: 'Halaman Tambahan' },
  { to: '/admin/design/email', label: 'Template Email' },
  { to: '/admin/design/whatsapp', label: 'Template WhatsApp' },
]

/** Order's pages. */
export const ORDER_LINKS: SectionLink[] = [
  { to: '/admin/order/list', label: 'Order' },
  { to: '/admin/order/draft/list', label: 'Draft' },
  { to: '/admin/order/abandoned', label: 'Tertinggal' },
  { to: '/admin/order/labels', label: 'Label' },
]

/** Reseller's pages. */
export const RESELLER_LINKS: SectionLink[] = [
  { to: '/admin/reseller/list', label: 'Grup' },
  { to: '/admin/reseller/applications', label: 'Pendaftaran' },
  { to: '/admin/reseller/form', label: 'Formulir' },
]

/** Laporan's pages. */
export const REPORT_LINKS: SectionLink[] = [
  { to: '/admin/report/sales', label: 'Penjualan' },
  { to: '/admin/product/stock/all/all', label: 'Riwayat Stok' },
  { to: '/admin/report/email', label: 'Riwayat Email' },
]

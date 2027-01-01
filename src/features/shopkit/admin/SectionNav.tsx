/** @jsxImportSource react */
import { NavLink } from 'react-router-dom'
import { getPublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { affiliateOpen, currentAccess, pointsOpen } from '../access-client'
import { pageAllowed } from '../permissions'

/** `when`: shown only while it is true (a feature the store can turn off). */
export type SectionLink = { to: string; label: string; when?: () => boolean }

/** The pages of one menu this staff account may open, as tabs under the header (Berdu's second column). */
export function SectionNav({ links, label }: { links: SectionLink[]; label: string }) {
  return <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto border-b">
    {links.filter((link) => pageAllowed(currentAccess(), link.to) && (link.when?.() ?? true)).map((link) => <NavLink key={link.to} to={link.to} end className={({ isActive }) => cn(
      'whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors',
      isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
    )}>{link.label}</NavLink>)}
  </nav>
}

/** Pengaturan toko's pages. */
export const SETTINGS_LINKS: SectionLink[] = [
  { to: '/admin/store/general', label: 'General' },
  { to: '/admin/store/payment', label: 'Pembayaran' },
  { to: '/admin/store/shipping', label: 'Pengiriman' },
  { to: '/admin/store/email', label: 'Template Email' },
  { to: '/admin/store/whatsapp', label: 'Template WhatsApp' },
]

/** Produk's pages. Impor joins in Phase 9. */
export const PRODUCT_LINKS: SectionLink[] = [
  { to: '/admin/product/list', label: 'Produk' },
  { to: '/admin/product/inventory', label: 'Kelola Stok' },
  { to: '/admin/product/review', label: 'Ulasan', when: () => getPublicSettings()['shopkit.reviews'] === true },
  { to: '/admin/product/category/list', label: 'Kategori' },
  { to: '/admin/product/catalog/list', label: 'Katalog' },
  { to: '/admin/product/bundle/list', label: 'Bundle' },
  { to: '/admin/product/specs', label: 'Spesifikasi' },
]

/** Tampilan's pages. */
export const DESIGN_LINKS: SectionLink[] = [
  { to: '/admin/design/page', label: 'Halaman Tambahan' },
]

/** Apps' pages. */
export const APP_LINKS: SectionLink[] = [
  { to: '/admin/app/checkoutLinks', label: 'Checkout Links' },
  { to: '/admin/app/tracking', label: 'Pelacakan' },
  { to: '/admin/app/googleShopping', label: 'Google Merchant' },
  { to: '/admin/app/points', label: 'Poin Loyalitas' },
  { to: '/admin/app/balance', label: 'Saldo Pelanggan' },
  { to: '/admin/app/affiliate', label: 'Afiliasi' },
]

/** Pelanggan's pages. */
export const CUSTOMER_LINKS: SectionLink[] = [
  { to: '/admin/customer', label: 'Pelanggan' },
  { to: '/admin/customer/redemption', label: 'Penukaran Hadiah', when: () => pointsOpen() },
  { to: '/admin/affiliate/list', label: 'Afiliasi', when: () => affiliateOpen() },
]

/** Pelanggan > Afiliasi tabs. */
export const AFFILIATE_LINKS: SectionLink[] = [
  { to: '/admin/affiliate/list', label: 'Anggota' },
  { to: '/admin/affiliate/commission', label: 'Komisi' },
  { to: '/admin/affiliate/payout', label: 'Pencairan' },
  { to: '/admin/affiliate/program', label: 'Program' },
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

/** PO List's pages. */
export const PO_LINKS: SectionLink[] = [
  { to: '/admin/po/list', label: 'Periode' },
  { to: '/admin/po/report', label: 'Laporan PO' },
]

/** Laporan's pages. */
export const REPORT_LINKS: SectionLink[] = [
  { to: '/admin/report/sales', label: 'Penjualan' },
  { to: '/admin/report/stock', label: 'Riwayat Stok' },
  { to: '/admin/report/email', label: 'Riwayat Email' },
]

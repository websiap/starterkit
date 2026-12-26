import type { PublicSettings } from '@/features/settings/contract'

/**
 * Where the admin sells cards (Pengaturan, "Penjualan kartu"), or null when no shop is filled in: then nothing on the
 * public pages promotes cards. `price` is '' when none is given.
 */
export function cardShop(settings: PublicSettings | undefined) {
  const shops = [
    { name: 'Tokopedia', href: settings?.['ulaslink.tokopediaUrl'] },
    { name: 'Shopee', href: settings?.['ulaslink.shopeeUrl'] },
  ].flatMap(({ name, href }) => href ? [{ name, href }] : [])
  return shops.length ? { shops, price: settings?.['ulaslink.cardPrice'] ?? '' } : null
}

/** The rupiah amount of a price text such as "Rp49.000", for search engines; null when the text is not just that. */
export function rupiah(price: string): string | null {
  const amount = /^(?:Rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d+)$/i.exec(price)?.[1]
  return amount ? amount.replaceAll('.', '') : null
}

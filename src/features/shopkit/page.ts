// Halaman Tambahan (pure): the store's own text pages, their form, and the sample texts a new page can start from.
import { MEDIA_KEY, slugify, VISIBILITY, type FieldErrors, type Visibility } from './contract'

/** `public` pages are linked in the store's footer; `link` pages open only for who has the address. */
export type PageInput = { title: string; slug: string; body: string; visibility: Visibility }
export type PageSummary = { id: number; title: string; slug: string; visibility: Visibility; updatedAt: number }
export type StaticPage = PageSummary & { body: string }
export type PageLink = { title: string; slug: string }

export const PAGE_LIMITS = { title: 120, slug: 80, body: 50_000, pages: 100 } as const
export const PAGE_VISIBILITY_LABELS: Record<Visibility, string> = { public: 'Tampil di footer toko', link: 'Hanya lewat link', hidden: 'Tersembunyi' }

export function parsePage(value: unknown): { value: PageInput } | FieldErrors | null {
  const v = value as Record<keyof PageInput, unknown> | null
  if (!v || typeof v !== 'object' || typeof v.title !== 'string' || typeof v.body !== 'string' || !VISIBILITY.includes(v.visibility as Visibility)) return null
  const errors: Record<string, string> = {}
  const title = v.title.trim(), body = v.body.trim()
  if (!title || title.length > PAGE_LIMITS.title) errors.title = 'Isi judul halaman.'
  const slug = (typeof v.slug === 'string' ? v.slug.trim() : '') || slugify(title)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > PAGE_LIMITS.slug) errors.slug = 'Slug hanya huruf kecil, angka, dan tanda hubung.'
  if (!body) errors.body = 'Isi halaman masih kosong.'
  else if (body.length > PAGE_LIMITS.body) errors.body = `Maks. ${PAGE_LIMITS.body.toLocaleString('id-ID')} karakter.`
  return Object.keys(errors).length ? { errors } : { value: { title, slug, body, visibility: v.visibility as Visibility } }
}

/** The uploaded images a page's Markdown shows. */
export const pageImages = (body: string) => [...new Set([...body.matchAll(/\/media\/(m-[0-9a-f]{32}\.\w+)/g)].map((m) => m[1]!).filter((key) => MEDIA_KEY.test(key)))]

/** Texts to start from. `[…]` marks what the store must fill in: a sample never states a policy for it. */
export const PAGE_SAMPLES: { title: string; body: string }[] = [
  { title: 'Tentang Kami', body: `[Nama toko] menjual [jenis produk] sejak [tahun].

[Ceritakan mengapa toko ini dibuat dan apa yang membedakannya.]

## Hubungi kami

- WhatsApp: [nomor WhatsApp]
- Alamat: [alamat toko]
- Jam buka: [hari dan jam]` },
  { title: 'Cara Order', body: `1. Pilih produk di halaman [Produk](/produk), tentukan variasi dan jumlahnya, lalu tekan **Tambah ke Keranjang**.
2. Buka [Keranjang](/keranjang) dan lanjutkan ke checkout.
3. Isi data pembeli, alamat, dan pilihan pengiriman.
4. Pilih cara bayar, lalu buat pesanan. Total dan cara membayarnya ada di halaman invoice.
5. Setelah transfer, kirim [Konfirmasi Pembayaran](/konfirmasi).

Pesanan kami proses dalam [jumlah] hari kerja setelah pembayaran diterima.` },
  { title: 'Kebijakan Retur', body: `## Yang bisa diretur

- [Misal: barang rusak, cacat, atau tidak sesuai pesanan]

## Syarat

- Ajukan paling lambat [jumlah] hari setelah barang diterima.
- [Misal: sertakan foto atau video saat paket dibuka]

## Cara mengajukan

1. Hubungi kami lewat WhatsApp [nomor] dengan nomor order Anda.
2. [Siapa yang menanggung ongkos kirim balik]
3. [Penggantian: barang baru atau uang kembali, dan berapa lama]` },
]

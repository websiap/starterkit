// Types, limits, and messages of the kios plugin, shared by routes, pages, and the Durable Object. Browser-safe.

export const BLOCK_TYPES = ['image', 'text', 'link', 'video', 'social', 'product'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]
/** The block types whose data `readBlockData` reads; a product block is written by the product form (phase 3). */
export const BASIC_BLOCK_TYPES = ['image', 'text', 'link', 'video', 'social'] as const
export type BasicBlockType = (typeof BASIC_BLOCK_TYPES)[number]

export const LINK_LAYOUTS = ['default', 'besar'] as const
export type LinkLayout = (typeof LINK_LAYOUTS)[number]

export type ImageBlockData = { imageKey: string; title: string; url: string }
export type TextBlockData = { html: string; color: string; background: string }
export type LinkBlockData = { title: string; url: string; thumbnailKey: string; layout: LinkLayout }
export type VideoBlockData = { url: string; provider: 'youtube' | 'tiktok'; videoId: string }
export type SocialBlockData = Record<string, never>
export type BlockData = {
  image: ImageBlockData
  text: TextBlockData
  link: LinkBlockData
  video: VideoBlockData
  social: SocialBlockData
}

/** An image stored by the upload route, served at /media/:key. */
export const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png|gif)$/

export const LIMITS = { title: 100, url: 2000, html: 50_000, pages: 10, imageBytes: 2 * 1024 * 1024 }

export const MESSAGES = {
  imageRequired: 'Gambar wajib diisi.',
  imageTooLarge: 'Gambar lebih besar dari 2 MB.',
  imageType: 'Gunakan gambar JPG, PNG, WebP, atau GIF.',
  imageMissing: 'Kirim gambar pada field file.',
  textRequired: 'Teks wajib diisi.',
  textTooLong: 'Teks maksimal 50.000 karakter.',
  titleRequired: 'Judul wajib diisi.',
  titleTooLong: 'Judul maksimal 100 karakter.',
  url: 'Alamat link harus diawali http:// atau https://.',
  video: 'Hanya link YouTube atau TikTok.',
  color: 'Warna harus berupa kode hex, misalnya #1f2a24.',
  layout: 'Tata letak tidak dikenal.',
  window: 'Waktu selesai harus setelah waktu mulai.',
  type: 'Jenis blok tidak dikenal.',
  pages: 'Maksimal 10 halaman.',
} as const

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

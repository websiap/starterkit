import { AtSign, FileDown, Image, Link2, SquarePlay, Type, type LucideIcon } from 'lucide-react'
import type { BlockType } from '../contract'

/** The editor's names, icons, and one-line hints per block type (the reference product's words). */
export const BLOCK_LABELS: Record<BlockType, { label: string; hint: string; icon: LucideIcon }> = {
  image: { label: 'Gambar', hint: 'Tambahkan gambar', icon: Image },
  text: { label: 'Teks', hint: 'Judul dan keterangan', icon: Type },
  link: { label: 'Link', hint: 'Tombol pintasan', icon: Link2 },
  video: { label: 'Video', hint: 'YouTube atau TikTok', icon: SquarePlay },
  social: { label: 'Sosial', hint: 'Akun media sosial', icon: AtSign },
  product: { label: 'Produk Digital', hint: 'Jual file atau link', icon: FileDown },
}

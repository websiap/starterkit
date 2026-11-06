import { PublicLayout } from '@/public/layout'

export function NotFound() {
  return <PublicLayout><main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman ini belum punya cerita.</h1><a class="button" href="/">Kembali ke beranda</a></main></PublicLayout>
}

import { PublicLayout } from '@/public/layout'
import { PROJECT_PUBLIC } from '@/public/project'

export function NotFound() {
  const { NotFound: Content } = PROJECT_PUBLIC
  if (Content) return <PublicLayout><Content /></PublicLayout>
  return <PublicLayout><main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman tidak ditemukan.</h1><a class="button" href="/">Kembali ke beranda</a></main></PublicLayout>
}

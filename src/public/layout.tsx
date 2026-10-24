import type { Child } from 'hono/jsx'

const Header = () => <header class="site-header"><a class="brand" href="/">ruang<span>.</span></a><nav aria-label="Navigasi utama"><a href="/">Catatan</a><a class="admin-link" href="/admin">Kelola konten <span aria-hidden="true">↗</span></a></nav></header>
const Footer = () => <footer class="site-footer"><a class="brand" href="/">ruang<span>.</span></a><span>Sebuah ruang untuk berbagi cerita.</span></footer>

export function PublicLayout({ children }: { children: Child }) {
  return <div class="public-shell"><Header />{children}<Footer /></div>
}

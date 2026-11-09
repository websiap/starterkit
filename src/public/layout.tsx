import type { Child } from 'hono/jsx'
import { APP_NAME } from '@/app.config'

const Header = () => <header class="site-header"><a class="brand" href="/">{APP_NAME}</a><nav aria-label="Navigasi utama" class="site-nav"><a href="/panduan">Panduan</a><a class="admin-link" href="/app">Masuk</a></nav></header>
const Footer = () => <footer class="site-footer"><span>© {APP_NAME}</span></footer>

export function PublicLayout({ children }: { children: Child }) {
  return <div class="public-shell"><Header />{children}<Footer /></div>
}

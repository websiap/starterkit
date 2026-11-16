// Ruang's public header, footer, and 404 page (replacing the starter's; see src/public/project.ts).
import { useRequestContext } from 'hono/jsx-renderer'
import type { Child } from 'hono/jsx'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

// The brand is the site title (setting `site.title`, default APP_NAME) in lowercase, followed by the accent dot.
const Brand = () => <a class="brand" href="/">{siteTitle(useRequestContext<Env>().get('publicSettings')).toLowerCase()}<span>.</span></a>

const Header = () => <header class="site-header"><Brand /><nav aria-label="Navigasi utama"><a href="/">Catatan</a><a class="admin-link" href="/admin">Kelola konten <span aria-hidden="true">↗</span></a></nav></header>
const Footer = () => <footer class="site-footer"><Brand /><span>Sebuah ruang untuk berbagi cerita.</span></footer>

export const Layout = ({ children }: { children: Child }) => <div class="public-shell"><Header />{children}<Footer /></div>

export const NotFound = () => <main class="not-found"><p class="eyebrow">404 / TIDAK DITEMUKAN</p><h1>Halaman ini belum punya cerita.</h1><a class="button" href="/">Kembali ke beranda</a></main>

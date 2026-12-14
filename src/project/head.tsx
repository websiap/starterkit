import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'
import { THEME_COLORS, brandOf } from '@/features/brand/brand'
import type { Env } from '@/server/types'

// The landing page at `/` (src/features/installer/landing/) has its own look: its stylesheet replaces the starter's
// public one there. Every other page keeps the starter's.
export const starterStylesheet = (path: string) => path !== '/'

export default function Head() {
  const c = useRequestContext<Env>()
  const path = c.req.path
  if (path === '/') {
    return <>
      <meta name="description" content="Aplikasi web siap pakai untuk keluarga, usaha, dan komunitas. Dibuka lewat browser di HP atau laptop, tanpa unduh dari Play Store. Pasang dalam beberapa menit di akun Cloudflare Anda sendiri, gratis, tanpa coding." />
      <meta name="theme-color" content="#1E2A5E" />
      <Link href="/src/features/installer/landing/landing.css" rel="stylesheet" />
    </>
  }
  const app = /^\/app(\/|$)/.test(path)
  const member = app || path === '/login' || path === '/signup'
  const fallback = (app || /^\/admin(\/|$)/.test(path)) && !brandOf(c.get('publicSettings')).icon
  return <>
    {member && <Link href="/src/project/theme.css" rel="stylesheet" />}
    {fallback && <>
      <meta name="theme-color" media="(prefers-color-scheme: light)" content={THEME_COLORS.light} />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content={THEME_COLORS.dark} />
    </>}
  </>
}

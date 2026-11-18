import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'

// The landing page at `/` (src/features/installer/landing/) has its own look: its stylesheet replaces the starter's
// public one there. Every other page keeps the starter's.
export const starterStylesheet = (path: string) => path !== '/'

export default function Head() {
  const landing = useRequestContext().req.path === '/'
  return landing ? <>
    <meta name="description" content="Aplikasi web siap pakai untuk keluarga, usaha, dan komunitas. Dibuka lewat browser di HP atau laptop, tanpa unduh dari Play Store. Pasang dalam beberapa menit di akun Cloudflare Anda sendiri, gratis, tanpa coding." />
    <meta name="theme-color" content="#1E2A5E" />
    <Link href="/src/features/installer/landing/landing.css" rel="stylesheet" />
  </> : null
}

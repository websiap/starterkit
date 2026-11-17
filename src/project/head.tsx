import { useRequestContext } from 'hono/jsx-renderer'
import { Link } from 'vite-ssr-components/hono'

// The landing page at `/` (src/features/installer/landing/) has its own look: its stylesheet replaces the starter's
// public one there. Every other page keeps the starter's.
export const starterStylesheet = (path: string) => path !== '/'

export default function Head() {
  const landing = useRequestContext().req.path === '/'
  return landing ? <>
    <meta name="description" content="Pasang aplikasi web untuk usaha atau komunitas Anda ke akun Cloudflare Anda sendiri, gratis. Datanya tersimpan di akun Anda, bukan di server kami." />
    <meta name="theme-color" content="#1E2A5E" />
    <Link href="/src/features/installer/landing/landing.css" rel="stylesheet" />
  </> : null
}

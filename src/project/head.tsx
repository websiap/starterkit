import { Link } from 'vite-ssr-components/hono'

// The loading screen's colors (src/server/spa.tsx), in Absensi's blue.
const loading = ':root{--spa-loading-bg:#f9fafb;--spa-loading-text:#6b7280;--spa-loading-track:#e5e7eb;--spa-loading-accent:#2563eb;'
  + '--spa-loading-bg-dark:#0b1220;--spa-loading-text-dark:#94a3b8;--spa-loading-track-dark:#1f2a44;--spa-loading-accent-dark:#60a5fa}'

export default function Head({ spa }: { spa: boolean }) {
  if (!spa) return <Link href="/src/project/public.css" rel="stylesheet" />
  return <>
    <style dangerouslySetInnerHTML={{ __html: loading }} />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <Link href="/src/project/theme.css" rel="stylesheet" />
  </>
}

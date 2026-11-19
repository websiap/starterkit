// Ruang Tim's additions to <head>: the web app manifest and icons (installable app, SPEC "Phase 5"), and the /app
// shell's marker for the service worker (public/sw.js), which caches /app for offline use only when the page carries
// it. Name and icons follow the company's settings (src/features/ruangtim/logo.ts). The shell holds no account data
// (only the public settings), whatever the session. The starter's theme stays.
import { useRequestContext } from 'hono/jsx-renderer'
import { appIdentity } from '@/features/ruangtim/logo'
import type { Env } from '@/server/types'

export default function Head({ spa }: { spa: boolean }) {
  const c = useRequestContext<Env>()
  const path = c.req.path
  const identity = appIdentity(c.get('publicSettings') ?? {})
  const app = path === '/app' || path.startsWith('/app/')
  return <>
    {app && <meta name="ruangtim-shell" content="app" />}
    {spa && <>
      <link rel="manifest" href="/manifest.webmanifest" />
      <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content="#121513" media="(prefers-color-scheme: dark)" />
      <link rel="apple-touch-icon" href={identity.icons.apple} />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content={identity.shortName} />
    </>}
  </>
}

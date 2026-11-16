// The /app shell's marker for the service worker (public/sw.js): it caches /app for offline use only when the page
// carries it. The shell holds no account or ledger data (only the public settings), whatever the session.
import { useRequestContext } from 'hono/jsx-renderer'

export default function Head() {
  const path = useRequestContext().req.path
  return path === '/app' || path.startsWith('/app/') ? <meta name="catatbareng-shell" content="app" /> : null
}

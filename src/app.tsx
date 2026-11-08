/** @jsxImportSource react */
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/features/meals/app/App'
import { request } from '@/ui/shared'
import type { AuthUser } from '@/features/auth/contract'

// /app: the meal helper (chat plus side pane). The server redirects visitors without a session, so
// this only loads the signed-in user for the header and handles a session that ended while the page was open.
function Root() {
  const [user, setUser] = useState<AuthUser | null>(null)

  useEffect(() => {
    void request<{ user: AuthUser | null }>('/api/auth/me').then(({ user }) => {
      if (!user) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`)
      else setUser(user)
    })
  }, [])

  if (!user) return <div className="splash">Menyiapkan dapur…</div>
  return <App
    user={{ name: user.username, email: user.username }}
    isAdmin={user.role === 'admin'}
    onSignOut={async () => { await request('/api/auth/logout', 'POST'); window.location.assign('/login') }}
  />
}

createRoot(document.getElementById('spa-root')!).render(<StrictMode><Root /></StrictMode>)

// The widget's boot script: all that loads while the panel is hidden. It answers the loader, passes `identify` and
// `logout` to the server, keeps the host page's title and address for new conversations, reports unread replies
// (asking `/unread` every 60 seconds, paused in hidden tabs, only when the browser holds a token and the visitor has a
// conversation), and loads the full widget on the first open.
import { storedToken, visitorApi } from '../portal/visitor-api'
import { data, forgetToken, fromParent, getState, hasConversation, setState, slug, standalone, toParent } from './bridge'

let loaded: Promise<unknown> | null = null
function loadApp() {
  loaded ??= import('./app').then(app => app.mount(document.getElementById('fw-root')!))
  return loaded
}

async function identify(token: string) {
  try {
    await visitorApi(slug, '/identify', 'POST', { token })
    setState({ identity: getState().identity + 1 })
    void pollUnread()
  } catch (error) {
    console.warn(`Widget ${data.product.name}: identify gagal.`, error)
  }
}

async function logout() {
  if (storedToken(slug)) await visitorApi(slug, '/logout', 'POST').catch(() => {})
  forgetToken()
  setState({ identity: getState().identity + 1 })
  toParent({ type: 'unread', count: 0 })
}

/** Asks the server for unread replies and tells the host page (its launcher badge). */
export async function pollUnread() {
  if (!storedToken(slug) || !hasConversation()) return
  try {
    const { unread } = await visitorApi<{ unread: number }>(slug, '/unread')
    toParent({ type: 'unread', count: unread })
  } catch { /* offline: try again later */ }
}

window.addEventListener('message', event => {
  if (!fromParent(event)) return
  const message = event.data as { fw?: number; type?: string; token?: unknown; url?: unknown; title?: unknown }
  if (!message || message.fw !== 1) return
  switch (message.type) {
    case 'hello': toParent({ type: 'ready' }); void pollUnread(); return
    case 'open': setState({ open: true }); void loadApp(); return
    case 'close': setState({ open: false }); return
    case 'identify': if (typeof message.token === 'string') void identify(message.token); return
    case 'logout': void logout(); return
    case 'page':
      if (typeof message.url === 'string' && /^https?:\/\//.test(message.url)) setState({ page: { url: message.url.slice(0, 500), title: String(message.title ?? '').slice(0, 200) } })
  }
})

window.setInterval(() => { if (document.visibilityState === 'visible' && !getState().open) void pollUnread() }, 60_000)
if (standalone) void loadApp()

// The checkout's Turnstile widget (copied from usecase/donations' turnstile-widget.ts, as a React hook). Cloudflare's
// script loads only when the store set a site key. A token is spent once: after a failed order the widget resets.
import { useCallback, useEffect, useRef, useState } from 'react'

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

type Turnstile = {
  render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; 'error-callback': () => void; theme: 'light'; size: 'flexible' }) => string
  reset: (id?: string) => void
  remove: (id?: string) => void
}
declare global { interface Window { turnstile?: Turnstile } }

/**
 * `ref` goes on the widget's box (a callback ref: the box may mount later, in a step that opens); `token` is empty until
 * the visitor passed; `reset` asks for a fresh one.
 */
export function useTurnstile(sitekey: string) {
  const [box, ref] = useState<HTMLDivElement | null>(null)
  const widget = useRef<string | null>(null)
  const [token, setToken] = useState('')
  useEffect(() => {
    if (!sitekey || !box) return
    if (!document.querySelector(`script[src="${SCRIPT}"]`)) {
      const script = document.createElement('script')
      script.src = SCRIPT
      script.async = true
      document.head.appendChild(script)
    }
    // The script may be loading, loaded, or blocked: try for ten seconds, then give up (the server answers clearly).
    let tries = 0
    let timer = 0
    const render = () => {
      if (!widget.current && window.turnstile) {
        widget.current = window.turnstile.render(box, {
          sitekey, theme: 'light', size: 'flexible',
          callback: setToken, 'expired-callback': () => setToken(''), 'error-callback': () => setToken(''),
        })
      }
      if (!widget.current && ++tries < 40) timer = window.setTimeout(render, 250)
    }
    render()
    return () => { window.clearTimeout(timer); if (widget.current) window.turnstile?.remove(widget.current); widget.current = null }
  }, [sitekey, box])
  const reset = useCallback(() => { setToken(''); if (widget.current) window.turnstile?.reset(widget.current) }, [])
  return { ref, token, reset, enabled: !!sitekey }
}

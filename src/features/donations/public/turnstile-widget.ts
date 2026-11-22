// The Turnstile widget (INVENTORY 16.5; PLAN phase 8 item 5). The page only carries the site key; the answer is checked
// by the server against Cloudflare with the private secret, so a page cannot make a wrong token right. The token lives
// in a hidden input and is cleared after a submission, because a Turnstile token is spent once.
//
// Written as a plain client entry (`document`, no framework), loaded lazily from the donate box only when a key is set:
// a deployment without Turnstile never downloads Cloudflare's script. Readiness is polled rather than awaited from the
// script's `load` event, because that event has already fired for a script another box on the page added.
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

type Turnstile = {
  render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; theme: 'auto'; appearance: 'interaction-only' }) => string
  reset: (id?: string) => void
}

declare global {
  interface Window { turnstile?: Turnstile }
}

/** Mounts one widget into the donate box. The box reads the answer from the hidden input, never here. */
export function mountTurnstile(root: HTMLElement): void {
  const slot = root.querySelector<HTMLElement>('[data-turnstile]')
  const input = root.querySelector<HTMLInputElement>('[data-turnstile-token]')
  const sitekey = slot?.dataset.sitekey ?? ''
  if (!slot || !input || !sitekey) return

  let widget: string | null = null
  const render = () => {
    if (widget || !window.turnstile) return
    widget = window.turnstile.render(slot, {
      sitekey,
      appearance: 'interaction-only',
      theme: 'auto',
      callback: token => { input.value = token },
      'expired-callback': () => { input.value = '' },
    })
  }

  if (!document.querySelector(`script[src="${SCRIPT}"]`)) {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    document.head.appendChild(script)
  }
  // Cloudflare's api.js may be loading, may already be loaded, or may be blocked: wait a bounded while, then stop.
  let tries = 0
  const wait = () => {
    render()
    if (widget || ++tries > 40) return
    setTimeout(wait, 250)
  }
  wait()
}

/** Forgets the token after a successful submission: the next gift needs its own. */
export function resetTurnstile(root: HTMLElement): void {
  const input = root.querySelector<HTMLInputElement>('[data-turnstile-token]')
  const slot = root.querySelector<HTMLElement>('[data-turnstile]')
  if (input) input.value = ''
  if (slot && window.turnstile) window.turnstile.reset()
}

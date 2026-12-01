// The YouTube IFrame Player API in the browser (no API key). The admin reads video lengths with it (YouTube refuses the
// Worker's fetches); the lesson page watches its player to go on to the next lesson.
import { youtubeId } from '@/features/lms/contract'

type Player = { getDuration(): number; playVideo(): void; destroy(): void }
type YT = { Player: new (element: HTMLElement, options: unknown) => Player }
declare global {
  interface Window { YT?: YT; onYouTubeIframeAPIReady?: () => void }
}

let api: Promise<YT> | null = null

function loadApi(): Promise<YT> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  api ??= new Promise<YT>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT!) }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => { api = null; reject(new Error('Pemutar YouTube tidak bisa dimuat.')) }
    document.head.appendChild(script)
  })
  return api
}

const TIMEOUT = 15_000

/** The length of the video at `url` in whole seconds, rounded down as YouTube shows it. Rejects with an Indonesian message. */
export async function youtubeDuration(url: string): Promise<number> {
  const id = youtubeId(url)
  if (!id) throw new Error('URL YouTube tidak valid.')
  const yt = await loadApi()
  // Off screen, not hidden: a player with no size may never get ready.
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:180px;pointer-events:none'
  const slot = document.createElement('div')
  host.appendChild(slot)
  document.body.appendChild(host)
  let player: Player | null = null
  try {
    return await new Promise<number>((resolve, reject) => {
      let settled = false
      const finish = (end: () => void) => { if (!settled) { settled = true; clearTimeout(timer); end() } }
      const timer = setTimeout(() => finish(() => reject(new Error('Durasi video tidak ditemukan.'))), TIMEOUT)
      const done = (seconds: number) => finish(() => resolve(Math.floor(seconds)))
      player = new yt.Player(slot, {
        videoId: id,
        width: 320,
        height: 180,
        playerVars: { autoplay: 0, controls: 0 },
        events: {
          onReady: (event: { target: Player }) => {
            // Usually known at once; poll briefly while the metadata loads.
            const poll = () => {
              if (settled) return
              const seconds = event.target.getDuration()
              if (seconds > 0) done(seconds)
              else setTimeout(poll, 250)
            }
            poll()
          },
          onError: () => finish(() => reject(new Error('Video tidak bisa dibuka (dihapus, privat, atau tidak boleh disematkan).'))),
        },
      })
    })
  } finally {
    ;(player as Player | null)?.destroy()
    host.remove()
  }
}

/** The player's states this app reacts to (YT.PlayerState). */
export const PLAYING = 1
export const ENDED = 0

/**
 * Controls an embed already on the page (its src needs `enablejsapi=1`). `onState` gets every state change; the promise
 * resolves with the player once it is ready, or rejects when the API cannot load.
 */
export async function attachPlayer(iframe: HTMLIFrameElement, onState: (state: number) => void): Promise<Pick<Player, 'playVideo'>> {
  const yt = await loadApi()
  return new Promise((resolve) => {
    const player = new yt.Player(iframe, {
      events: {
        onReady: () => resolve(player),
        onStateChange: (event: { data: number }) => onState(event.data),
      },
    })
  })
}

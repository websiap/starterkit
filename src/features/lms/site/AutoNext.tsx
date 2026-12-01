/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/ui/components/button'
import { Switch } from '@/ui/components/switch'
import { attachPlayer, ENDED, PLAYING } from '../youtube'

// A choice of the device, not of the account: it works signed out too.
const KEY = 'lms:auto-next'
const SECONDS = 5
// Added to the next lesson's URL when this page goes on by itself, so that page starts its video.
const AUTOPLAY = 'autoplay'

function stored(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

/**
 * Watches the lesson's video (`#lms-player`): tells `onEnded` when it ends and, with the switch on, counts down over the
 * player and opens the next lesson, which starts playing (the browser may block that; then the visitor presses play).
 * Without the IFrame API (blocked or offline) the video still plays, without these.
 */
export function AutoNext({ next, onEnded }: { next: string | null | undefined; onEnded: () => void }) {
  const [box] = useState(() => document.getElementById('lms-player'))
  const [on, setOn] = useState(stored)
  const [left, setLeft] = useState<number | null>(null)
  const latest = useRef({ on, onEnded })
  latest.current = { on, onEnded }
  const target = next ? `${next}?${AUTOPLAY}=1` : null

  useEffect(() => {
    const iframe = box?.querySelector('iframe')
    if (!iframe) return
    const url = new URL(location.href)
    const autoplay = url.searchParams.has(AUTOPLAY)
    if (autoplay) {
      url.searchParams.delete(AUTOPLAY)
      history.replaceState(history.state, '', url)
    }
    attachPlayer(iframe, (state) => {
      if (state === ENDED) {
        latest.current.onEnded()
        if (latest.current.on && target) setLeft(SECONDS)
      } else if (state === PLAYING) setLeft(null)
    }).then((player) => { if (autoplay) player.playVideo() }).catch(() => {})
  }, [box, target])

  useEffect(() => {
    if (left === null || !target) return
    if (left === 0) { location.href = target; return }
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [left, target])

  function change(value: boolean) {
    setOn(value)
    if (!value) setLeft(null)
    try { localStorage.setItem(KEY, value ? '1' : '0') } catch { /* private mode: the switch lasts for this page */ }
  }

  if (!box?.querySelector('iframe') || !target) return null
  return <>
    <div className="flex items-center gap-2">
      <Switch id="lms-auto-next" checked={on} onCheckedChange={change} />
      <label htmlFor="lms-auto-next" className="text-sm">Putar otomatis pelajaran berikutnya</label>
    </div>
    {left !== null && createPortal(
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/80 p-4 text-center text-white" role="status" aria-live="polite">
        <p className="text-sm sm:text-base">Pelajaran berikutnya dalam <span className="tabular-nums">{left}</span> detik…</p>
        <div className="flex gap-2">
          <Button asChild size="sm"><a href={target}>Putar sekarang</a></Button>
          <Button size="sm" variant="secondary" onClick={() => setLeft(null)}>Batal</Button>
        </div>
      </div>,
      box,
    )}
  </>
}

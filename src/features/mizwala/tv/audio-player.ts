// The TV's audio player: plays the cue the App computes each second (lib/audio.ts), one HTMLAudioElement for all of
// them. Files come from the media cache through the service worker, so they play offline. A cue started late is
// joined at its position when it allows catch-up, else skipped for that window; "stop" skips the current window.
import { useEffect, useRef, useState } from 'react'
import { LATE_START_S, type AudioCue } from '../lib/audio'
import { mediaUrl } from './media-cache'

/** `stopSignal`: changes when an administrator presses "Hentikan audio". */
export function useAudioPlayer(cue: AudioCue | null, stopSignal: number): { playing: boolean; blocked: boolean } {
  const element = useRef<HTMLAudioElement | null>(null)
  const current = useRef<string | null>(null) // the itemKey started last (kept after it ends, so it is not replayed)
  const skipped = useRef(new Set<string>())
  const cueRef = useRef(cue)
  cueRef.current = cue
  const [playing, setPlaying] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [retry, setRetry] = useState(0)
  const resumed = useRef<string | null>(null) // the window the touch after a refusal resumes, late or not

  const audio = () => {
    if (!element.current) {
      const el = new Audio()
      el.preload = 'auto'
      el.onended = () => setPlaying(false)
      el.onerror = () => setPlaying(false)
      element.current = el
    }
    return element.current
  }
  const stop = () => {
    current.current = null
    const el = element.current
    if (el && el.getAttribute('src')) { el.pause(); el.removeAttribute('src'); el.load() }
    setPlaying(false)
  }

  useEffect(() => {
    if (!stopSignal) return
    if (cueRef.current) skipped.current.add(cueRef.current.windowKey)
    stop()
  }, [stopSignal])

  useEffect(() => {
    if (!cue || skipped.current.has(cue.windowKey)) { if (current.current) stop(); return }
    if (current.current === cue.itemKey) return
    const sameWindow = (current.current?.startsWith(`${cue.windowKey}#`) ?? false) || resumed.current === cue.windowKey
    if (!sameWindow && !cue.catchUp && cue.late > LATE_START_S) { skipped.current.add(cue.windowKey); stop(); return }
    current.current = cue.itemKey
    const el = audio()
    el.src = cue.offset >= 1 ? `${mediaUrl(cue.mediaId)}#t=${cue.offset.toFixed(1)}` : mediaUrl(cue.mediaId)
    el.play().then(() => { setPlaying(true); setBlocked(false) }).catch((error: unknown) => {
      setPlaying(false)
      if (error instanceof DOMException && error.name === 'NotAllowedError') setBlocked(true)
    })
  }, [cue?.itemKey, cue?.windowKey, retry]) // eslint-disable-line react-hooks/exhaustive-deps

  // Autoplay refused (a kiosk browser without the permission): one touch or key press on the TV allows it.
  useEffect(() => {
    if (!blocked) return
    const allow = () => { setBlocked(false); resumed.current = cueRef.current?.windowKey ?? null; current.current = null; setRetry(n => n + 1) }
    window.addEventListener('pointerdown', allow, { once: true })
    window.addEventListener('keydown', allow, { once: true })
    return () => { window.removeEventListener('pointerdown', allow); window.removeEventListener('keydown', allow) }
  }, [blocked])

  useEffect(() => () => stop(), []) // eslint-disable-line react-hooks/exhaustive-deps
  return { playing, blocked }
}

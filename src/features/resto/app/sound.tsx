/** @jsxImportSource react */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Volume2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'

// Beeps of the kitchen and waiter screens. A browser keeps audio silent until the page has been touched, so a screen that
// only shows orders (a kiosk after a restart) would never beep: the page keeps one audio context, any tap or key press
// starts it, and the screen asks for that tap while it is still waiting.

let context: AudioContext | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())
const unlock = () => { if (context && context.state !== 'running') void context.resume().then(changed, () => {}) }
// The events a browser counts as the user's own gesture, for mouse, touch, and keyboard.
const GESTURES = ['pointerup', 'keydown'] as const

function subscribe(listener: () => void) {
  if (!context && typeof AudioContext !== 'undefined') { context = new AudioContext(); context.onstatechange = changed }
  listeners.add(listener)
  for (const event of GESTURES) window.addEventListener(event, unlock)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) for (const event of GESTURES) window.removeEventListener(event, unlock)
  }
}

/** False while the browser still blocks sound. A device without audio has nothing to unlock. */
const useSoundReady = () => useSyncExternalStore(subscribe, () => !context || context.state === 'running')

function beep(frequency: number) {
  if (context?.state !== 'running') return
  const tone = context.createOscillator()
  const gain = context.createGain()
  tone.frequency.value = frequency
  gain.gain.setValueAtTime(0.2, context.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.4)
  tone.connect(gain).connect(context.destination)
  tone.start()
  tone.stop(context.currentTime + 0.4)
}

/** A short beep when a key not seen before shows up in `keys` (comma-joined), unless this device muted it. */
export function useArrivalSound(keys: string | undefined, muted: boolean, frequency: number) {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (keys === undefined) return
    const now = new Set(keys ? keys.split(',') : [])
    const fresh = seen.current !== null && [...now].some((k) => !seen.current!.has(k))
    seen.current = now
    if (fresh && !muted) beep(frequency)
  }, [keys, muted, frequency])
}

/** Shown while sound is on but the browser still waits for a tap. */
export function SoundHint({ muted }: { muted: boolean }) {
  const ready = useSoundReady()
  if (muted || ready) return null
  return <Alert role="status" className="flex flex-wrap items-center justify-between gap-2">
    <AlertDescription>Bunyi pesanan baru belum aktif di perangkat ini. Ketuk layar sekali untuk menyalakannya.</AlertDescription>
    <Button size="sm"><Volume2 />Nyalakan bunyi</Button>
  </Alert>
}

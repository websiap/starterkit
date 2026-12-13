// The phone's camera, microphone, speech recognition, and position.
import { useEffect, useRef, useState } from 'react'
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_PHOTO_BYTES, type Place } from '../contract'

/** The position, or nulls after a refusal or 8 seconds: it never blocks the officer. */
export const position = () => new Promise<Place>((resolve) => {
  const none = () => resolve({ lat: null, lng: null })
  if (!('geolocation' in navigator)) return none()
  const timer = setTimeout(none, 8000)
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    clearTimeout(timer)
    resolve({ lat: Number(coords.latitude.toFixed(5)), lng: Number(coords.longitude.toFixed(5)) })
  }, () => { clearTimeout(timer); none() }, { timeout: 8000 })
})

function jpeg(bitmap: ImageBitmap, side: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Foto gagal diproses.'))), 'image/jpeg', quality))
}
/** Shrinks a photo for upload and makes its thumbnail. Drawing it again also drops its EXIF data (the phone's position). */
export async function shrink(file: File): Promise<{ blob: Blob; thumb: Blob }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('Format foto tidak didukung. Ambil ulang dengan kamera.') })
  try {
    let blob = await jpeg(bitmap, 1600, 0.8)
    if (blob.size > MAX_PHOTO_BYTES) blob = await jpeg(bitmap, 1600, 0.6)
    return { blob, thumb: await jpeg(bitmap, 320, 0.7) }
  } finally { bitmap.close() }
}

// Speech to text ---------------------------------------------------------------------------------------------------

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null; onend: (() => void) | null
}
const recognizer = (): (new () => Recognition) | null => {
  const scope = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}
/**
 * Joins recognition results. Chrome on Android repeats partial results cumulatively ("nama", "nama saya"), so one that
 * extends the previous replaces it, and one the previous already covers is dropped.
 */
export function joinHeard(heard: string[]): string {
  const parts: string[] = []
  for (const raw of heard) {
    const part = raw.trim(), last = parts.at(-1)?.toLowerCase()
    if (!part) continue
    if (last === undefined) parts.push(part)
    else if (part.toLowerCase().startsWith(last)) parts[parts.length - 1] = part
    else if (!last.startsWith(part.toLowerCase())) parts.push(part)
  }
  return parts.join(' ')
}
let stopListening: (() => void) | null = null
/** Indonesian speech added to a field. One field listens at a time. Not supported without a connection. */
export function useSpeech(value: string, onChange: (value: string) => void) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const active = useRef<Recognition | null>(null)
  const change = useRef(onChange)
  change.current = onChange
  const stop = () => {
    const current = active.current
    active.current = null // first: its `onend` may run within stop()
    current?.stop()
    setListening(false)
  }
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); active.current?.stop() }
  }, [])
  const toggle = () => {
    if (listening) return stop()
    const Recognizer = recognizer()
    if (!Recognizer) return
    stopListening?.()
    stopListening = stop
    setError('')
    const recognition = new Recognizer()
    Object.assign(recognition, { lang: 'id-ID', continuous: true, interimResults: true })
    const before = value.trim()
    recognition.onresult = ({ results }) => change.current([before, joinHeard(Array.from(results, (result) => result[0]?.transcript ?? ''))].filter(Boolean).join(' '))
    recognition.onerror = ({ error: reason }) => { stop(); if (reason !== 'no-speech' && reason !== 'aborted') setError('Suara tidak tertangkap. Silakan ketik.') }
    recognition.onend = () => { if (active.current === recognition) stop() }
    try { recognition.start(); active.current = recognition; setListening(true) } catch { setError('Mikrofon tidak bisa dipakai. Silakan ketik.') }
  }
  return { supported: online && recognizer() !== null, listening, error, toggle, stop }
}

// Recording --------------------------------------------------------------------------------------------------------

/** One voice recording of at most 10 minutes and 10 MB, with a URL to listen to it before saving. */
export function useRecorder() {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const url = useRef<string | null>(null)
  const show = (blob: Blob | null) => {
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = blob && URL.createObjectURL(blob)
    setClip(blob && { blob, url: url.current! })
  }
  const stop = () => { if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop() }
  useEffect(() => () => {
    clearInterval(timer.current)
    const current = recorder.current
    if (current) { current.onstop = null; stop(); current.stream.getTracks().forEach((track) => track.stop()) }
    if (url.current) URL.revokeObjectURL(url.current)
  }, [])

  async function start() {
    setError('')
    stopListening?.()
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setError('Browser ini tidak bisa merekam suara.')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null)
    if (!stream) return setError('Mikrofon belum diizinkan atau tidak ada.')
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type))
    const current = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 })
    recorder.current = current
    const chunks: Blob[] = []
    let size = 0
    current.ondataavailable = ({ data }) => {
      // The chunk that would pass the limit is left out, so what is kept can be uploaded.
      if (size + data.size > MAX_AUDIO_BYTES) return stop()
      chunks.push(data)
      size += data.size
    }
    current.onstop = () => {
      clearInterval(timer.current)
      stream.getTracks().forEach((track) => track.stop())
      setRecording(false)
      if (size) show(new Blob(chunks, { type: current.mimeType }))
    }
    current.start(500)
    setRecording(true)
    const started = Date.now()
    setSeconds(0)
    timer.current = setInterval(() => {
      const passed = Math.floor((Date.now() - started) / 1000)
      setSeconds(passed)
      if (passed >= MAX_AUDIO_SECONDS) stop()
    }, 500)
  }
  return { recording, seconds, clip, error, start, stop, clear: () => show(null) }
}

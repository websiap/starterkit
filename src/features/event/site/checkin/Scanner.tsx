/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, Flashlight, Keyboard, Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'

type Detect = (video: HTMLVideoElement) => Promise<string | null>
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type BarcodeDetectorClass = { new (options: { formats: string[] }): BarcodeDetectorLike; getSupportedFormats(): Promise<string[]> }

/** The browser's own QR reader where it has one (Chrome, Android); otherwise jsQR, loaded only then (Safari). */
async function makeDetector(): Promise<Detect> {
  const Native = (window as unknown as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector
  if (Native) {
    try {
      if ((await Native.getSupportedFormats()).includes('qr_code')) {
        const detector = new Native({ formats: ['qr_code'] })
        return async (video) => (await detector.detect(video))[0]?.rawValue ?? null
      }
    } catch { /* fall back */ }
  }
  const { default: jsQR } = await import('jsqr')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  return async (video) => {
    if (!video.videoWidth) return null
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })?.data ?? null
  }
}

const stored = (key: string, fallback: string) => { try { return localStorage.getItem(key) ?? fallback } catch { return fallback } }
const store = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* private mode */ } }

/**
 * Pindai: the camera (choose camera, flash) or a USB scanner (a keyboard that types the code and Enter). `paused` stops
 * reading while a result shows. The same code is not sent twice within 3 seconds.
 */
export function Scanner({ paused, onCode, sound, onSound }: { paused: boolean; onCode: (code: string) => void; sound: boolean; onSound: (on: boolean) => void }) {
  const [mode, setMode] = useState<'camera' | 'usb'>(() => stored('checkin-mode', 'camera') === 'usb' ? 'usb' : 'camera')
  const choose = (next: 'camera' | 'usb') => { setMode(next); store('checkin-mode', next) }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border bg-background p-0.5" role="tablist" aria-label="Cara memindai">
        <Button role="tab" aria-selected={mode === 'camera'} size="sm" variant={mode === 'camera' ? 'default' : 'ghost'} onClick={() => choose('camera')}><Camera />Kamera</Button>
        <Button role="tab" aria-selected={mode === 'usb'} size="sm" variant={mode === 'usb' ? 'default' : 'ghost'} onClick={() => choose('usb')}><Keyboard />Pemindai USB</Button>
      </div>
      <Button size="sm" variant="outline" className="ml-auto" aria-pressed={sound} onClick={() => onSound(!sound)}>{sound ? <Volume2 /> : <VolumeX />}{sound ? 'Suara aktif' : 'Suara mati'}</Button>
    </div>
    {mode === 'camera' ? <CameraScanner paused={paused} onCode={onCode} /> : <UsbScanner paused={paused} onCode={onCode} />}
    <ManualEntry onCode={onCode} />
  </div>
}

function CameraScanner({ paused, onCode }: { paused: boolean; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState(() => stored('checkin-camera', ''))
  const [track, setTrack] = useState<MediaStreamTrack | null>(null)
  const [torch, setTorch] = useState(false)
  const [error, setError] = useState('')
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const last = useRef({ code: '', at: 0 })
  const send = useRef(onCode)
  send.current = onCode

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let stopped = false
    setError('')
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { exact: cameraId } } : { facingMode: { ideal: 'environment' } }, audio: false })
        if (stopped) return stream.getTracks().forEach((t) => t.stop())
        const [videoTrack] = stream.getVideoTracks()
        setTrack(videoTrack ?? null)
        setTorch(false)
        video.current!.srcObject = stream
        await video.current!.play().catch(() => {})
        setCameras((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'))
        const detect = await makeDetector()
        const tick = async () => {
          if (stopped) return
          if (!pausedRef.current && video.current) {
            const value = await detect(video.current).catch(() => null)
            const now = Date.now()
            if (value && !(value === last.current.code && now - last.current.at < 3000)) { last.current = { code: value, at: now }; send.current(value) }
          }
          timer = window.setTimeout(() => void tick(), 150)
        }
        void tick()
      } catch (failure) {
        const name = (failure as Error).name
        setError(name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera di pengaturan browser, atau pakai mode Pemindai USB atau ketik kode.'
          : name === 'NotFoundError' ? 'Kamera tidak ditemukan di perangkat ini.' : 'Kamera tidak bisa dibuka. Coba muat ulang halaman.')
      }
    })()
    return () => { stopped = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [cameraId])

  const canTorch = !!track && 'torch' in ((track.getCapabilities?.() ?? {}) as Record<string, unknown>)
  async function toggleTorch() {
    try { await track!.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch) } catch { /* not supported */ }
  }

  return <div className="space-y-2">
    <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black sm:aspect-video">
      <video ref={video} className="h-full w-full object-cover" muted playsInline aria-label="Pratinjau kamera" />
      {!error && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="size-56 rounded-2xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" /></div>}
      {error && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{error}</p>}
      {paused && !error && <div className="absolute inset-0 bg-black/40" />}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {cameras.length > 1 && <Select value={cameraId || (track?.getSettings().deviceId ?? '')} onValueChange={(id) => { setCameraId(id); store('checkin-camera', id) }}>
        <SelectTrigger className="min-w-0 flex-1" aria-label="Pilih kamera"><SelectValue placeholder="Pilih kamera" /></SelectTrigger>
        <SelectContent>{cameras.map((camera, i) => <SelectItem key={camera.deviceId || i} value={camera.deviceId || String(i)}>{camera.label || `Kamera ${i + 1}`}</SelectItem>)}</SelectContent>
      </Select>}
      {canTorch && <Button variant="outline" size="sm" aria-pressed={torch} onClick={() => void toggleTorch()}><Flashlight />{torch ? 'Matikan lampu' : 'Nyalakan lampu'}</Button>}
    </div>
  </div>
}

/** A USB or Bluetooth scanner types the code and Enter into this field; it keeps the focus between scans. */
function UsbScanner({ paused, onCode }: { paused: boolean; onCode: (code: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  useEffect(() => { if (!paused) input.current?.focus() }, [paused])
  function submit(e: FormEvent) {
    e.preventDefault()
    if (value.trim()) onCode(value.trim())
    setValue('')
  }
  return <form onSubmit={submit} className="space-y-2 rounded-xl border-2 border-dashed bg-background p-6 text-center">
    <Keyboard className="mx-auto size-8 text-muted-foreground" />
    <p className="text-sm text-muted-foreground">Arahkan pemindai ke QR tiket. Kotak di bawah harus aktif (berkedip) agar hasil pindaian masuk.</p>
    <Input ref={input} value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => { if (!paused) setTimeout(() => input.current?.focus(), 100) }}
      className="text-center font-mono text-lg" aria-label="Hasil pemindai USB" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
  </form>
}

function ManualEntry({ onCode }: { onCode: (code: string) => void }) {
  const [value, setValue] = useState('')
  return <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) { onCode(value.trim()); setValue('') } }}>
    <Input value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} placeholder="Ketik kode tiket" aria-label="Kode tiket" className="font-mono" autoComplete="off" spellCheck={false} />
    <Button type="submit" variant="outline">Cek</Button>
  </form>
}

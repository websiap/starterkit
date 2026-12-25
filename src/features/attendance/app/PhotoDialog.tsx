/** @jsxImportSource react */
import { useEffect, useState, type ReactNode } from 'react'
import { Camera, CheckCircle, ImageUp, Loader, MessageSquareWarning, RotateCcw, Send, TriangleAlert } from 'lucide-react'
import { describePhoto, loadFaceApi } from '@/features/face/app/faceapi'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { fileToJpegDataUrl, toJpegDataUrl, type ImageLimits } from './image'
import { useCamera } from './useCamera'

type FaceState = { kind: 'idle' } | { kind: 'checking' } | { kind: 'ok'; descriptor: number[] } | { kind: 'error'; message: string }

/**
 * Takes a photo with the live camera (selfie or work photo) and asks the caller to send it, with an optional note. When the admin
 * allows it (`allowUpload`), a "pick a photo" button sits next to the camera and works even if the camera cannot open (permission
 * denied, or a page that is not served over HTTPS). Otherwise the camera is the only way, and a failure offers a retry.
 * With `face`, the photo must hold exactly one clear face: its descriptor is computed here, from the very picture that is sent,
 * and handed to `onConfirm`. `onConfirm` may throw: the message is shown here and the photo stays, so a retry needs no new picture.
 */
export function PhotoDialog({ allowUpload, face = false, facing, limits, title, description, submit, note: noteField, warning, children, blocked = false, onReport, onCancel, onConfirm }: {
  allowUpload: boolean
  /** Require one recognizable face in the photo and send its descriptor along. */
  face?: boolean
  /** `user` is the front camera (selfie, mirrored preview); `environment` is the back camera. */
  facing: 'user' | 'environment'
  limits: ImageLimits
  title: string; description: string; submit: string
  /** Adds a note field under the picture; with `required`, sending waits until it is filled. */
  note?: { label: string; max: number; required?: boolean; placeholder?: string }
  /** A caution shown above the camera, for example a GPS fix outside the radius. It never blocks sending. */
  warning?: string
  /** More fields under the picture; sending waits while `blocked`. */
  children?: ReactNode
  blocked?: boolean
  /** Offered when the camera cannot open or the face is not recognized. */
  onReport?: (problem: 'camera' | 'face', message: string) => void
  onCancel: () => void
  onConfirm: (photo: string, note: string, face: number[] | null) => Promise<void>
}) {
  const camera = useCamera(facing)
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [faceState, setFaceState] = useState<FaceState>({ kind: 'idle' })

  // Fetch the face library and models while the camera warms up, so the check after the shutter is quick.
  useEffect(() => { if (face) void loadFaceApi().catch(() => undefined) }, [face])
  useEffect(() => {
    if (!face || !photo) { setFaceState({ kind: 'idle' }); return }
    let cancelled = false
    setFaceState({ kind: 'checking' })
    void describePhoto(photo).then((result) => { if (!cancelled) setFaceState(result.ok ? { kind: 'ok', descriptor: result.descriptor } : { kind: 'error', message: result.message }) })
    return () => { cancelled = true }
  }, [face, photo])

  const cameraMessage = camera.problem === 'unsupported'
    ? (allowUpload ? 'Kamera tidak tersedia di peramban ini. Gunakan tombol "Pilih foto" di bawah.' : 'Kamera tidak tersedia. Buka aplikasi lewat alamat HTTPS dan pakai peramban yang mendukung kamera.')
    : camera.problem === 'denied'
      ? (allowUpload ? 'Kamera tidak bisa dibuka. Izinkan akses kamera, atau gunakan tombol "Pilih foto" di bawah.' : 'Kamera tidak bisa dibuka. Izinkan akses kamera di pengaturan peramban, lalu coba lagi.')
      : ''
  const shown = error || (photo ? '' : cameraMessage)

  function capture() {
    const element = camera.video.current
    if (!camera.ready || !element) return
    const url = toJpegDataUrl(element, element.videoWidth, element.videoHeight, limits)
    if (url) { setPhoto(url); setError('') } else setError('Foto terlalu besar. Coba lagi.')
  }

  async function pick(file: File | undefined) {
    if (!file) return
    const url = await fileToJpegDataUrl(file, limits)
    if (url) { setPhoto(url); setError('') } else setError('File itu bukan gambar yang bisa dibaca, atau terlalu besar.')
  }

  const noteMissing = noteField?.required === true && !note.trim()
  const sendable = photo !== null && !busy && !blocked && !(face && faceState.kind !== 'ok') && !noteMissing

  const stuck = !photo && cameraMessage && !allowUpload ? { problem: 'camera', message: cameraMessage } as const : faceState.kind === 'error' ? { problem: 'face', message: faceState.message } as const : null

  async function send() {
    if (!photo || !sendable) return
    setBusy(true); setError('')
    try { await onConfirm(photo, note.trim(), faceState.kind === 'ok' ? faceState.descriptor : null) } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengirim.'); setBusy(false) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel() }}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-sm">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {warning && <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"><TriangleAlert /><AlertDescription className="text-inherit">{warning}</AlertDescription></Alert>}
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
        {photo
          ? <img src={photo} alt="Foto yang akan dikirim" className="size-full object-cover" />
          : <video ref={camera.attach} autoPlay playsInline muted aria-label="Pratinjau kamera" className={`size-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />}
        {!photo && !camera.stream && !shown && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Membuka kamera…</p>}
      </div>
      {face && photo && <p className={`flex items-center gap-2 text-sm ${faceState.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role="status" aria-live="polite">
        {faceState.kind === 'checking' && <><Loader className="size-4 animate-spin" />Memeriksa wajah…</>}
        {faceState.kind === 'ok' && <><CheckCircle className="size-4 text-green-600 dark:text-green-400" />Wajah terdeteksi.</>}
        {faceState.kind === 'error' && faceState.message}
      </p>}
      {noteField && <div className="space-y-2">
        <Label htmlFor="photo-note">{noteField.label}</Label>
        <Textarea id="photo-note" rows={2} maxLength={noteField.max} value={note} placeholder={noteField.placeholder} required={noteField.required} aria-describedby={noteMissing ? 'photo-note-help' : undefined} onChange={(event) => setNote(event.target.value)} disabled={busy} />
        {noteMissing && <p id="photo-note-help" className="text-xs text-muted-foreground">Wajib diisi sebelum dikirim.</p>}
      </div>}
      {children}
      {shown && <Alert variant="destructive" role="alert"><AlertDescription>{shown}</AlertDescription></Alert>}
      <DialogFooter className="gap-2 sm:flex-col">
        {photo ? <>
          <Button onClick={() => void send()} disabled={!sendable}><Send />{busy ? 'Mengirim…' : submit}</Button>
          <Button variant="outline" onClick={() => { setPhoto(null); setError('') }} disabled={busy}><RotateCcw />Ulangi foto</Button>
        </> : <>
          <Button onClick={capture} disabled={!camera.ready}><Camera />Ambil foto</Button>
          {!camera.stream && camera.problem && !allowUpload && <Button variant="outline" onClick={camera.retry}><RotateCcw />Coba buka kamera lagi</Button>}
          {allowUpload && <Button variant="outline" asChild><label className="cursor-pointer"><ImageUp />Pilih foto
            <input type="file" accept="image/*" capture={facing} className="sr-only" onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = '' }} />
          </label></Button>}
        </>}
        {stuck && onReport && <Button variant="outline" onClick={() => onReport(stuck.problem, stuck.message)} disabled={busy}><MessageSquareWarning />Lapor ke admin</Button>}
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Batal</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

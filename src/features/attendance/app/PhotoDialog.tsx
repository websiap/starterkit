/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, RotateCcw, Send } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { fileToJpegDataUrl, toJpegDataUrl, type ImageLimits } from './image'

/**
 * Takes a photo with the live camera (selfie or work photo) and asks the caller to send it, with an optional note. When the admin allows it (`allowUpload`), a "pick a
 * photo" button sits next to the camera and works even if the camera cannot open (permission denied, or a page that is not
 * served over HTTPS). Otherwise the camera is the only way, and a failure offers a retry.
 * `onConfirm` may throw: the message is shown here and the photo stays, so a retry needs no new picture.
 */
export function PhotoDialog({ allowUpload, facing, limits, title, description, submit, note: noteField, onCancel, onConfirm }: {
  allowUpload: boolean
  /** `user` is the front camera (selfie, mirrored preview); `environment` is the back camera. */
  facing: 'user' | 'environment'
  limits: ImageLimits
  title: string; description: string; submit: string
  /** Adds an optional note field under the picture. */
  note?: { label: string; max: number }
  onCancel: () => void
  onConfirm: (photo: string, note: string) => Promise<void>
}) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [note, setNote] = useState('')
  const video = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) { setError(allowUpload ? 'Kamera tidak tersedia di peramban ini. Gunakan tombol "Pilih foto" di bawah.' : 'Kamera tidak tersedia. Buka aplikasi lewat alamat HTTPS dan pakai peramban yang mendukung kamera.'); return }
    let cancelled = false
    let opened: MediaStream | null = null
    navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }).then(
      (media) => { if (cancelled) { media.getTracks().forEach((track) => track.stop()); return } opened = media; setStream(media) },
      () => { if (!cancelled) setError(allowUpload ? 'Kamera tidak bisa dibuka. Izinkan akses kamera, atau gunakan tombol "Pilih foto" di bawah.' : 'Kamera tidak bisa dibuka. Izinkan akses kamera di pengaturan peramban, lalu coba lagi.') },
    )
    return () => { cancelled = true; opened?.getTracks().forEach((track) => track.stop()) }
  }, [allowUpload, attempt, facing])

  // A callback ref, because the dialog content mounts in a portal after this component first renders.
  const attach = useCallback((element: HTMLVideoElement | null) => { video.current = element; if (element) element.srcObject = stream }, [stream])

  function capture() {
    const element = video.current
    if (!element?.videoWidth) return
    const url = toJpegDataUrl(element, element.videoWidth, element.videoHeight, limits)
    if (url) { setPhoto(url); setError('') } else setError('Foto terlalu besar. Coba lagi.')
  }

  async function pick(file: File | undefined) {
    if (!file) return
    const url = await fileToJpegDataUrl(file, limits)
    if (url) { setPhoto(url); setError('') } else setError('File itu bukan gambar yang bisa dibaca, atau terlalu besar.')
  }

  async function send() {
    if (!photo || busy) return
    setBusy(true); setError('')
    try { await onConfirm(photo, note.trim()) } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengirim.'); setBusy(false) }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onCancel() }}>
    <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-sm">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
        {photo
          ? <img src={photo} alt="Foto yang akan dikirim" className="size-full object-cover" />
          : <video ref={attach} autoPlay playsInline muted aria-label="Pratinjau kamera" className={`size-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />}
        {!photo && !stream && !error && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Membuka kamera…</p>}
      </div>
      {noteField && <div className="space-y-2"><Label htmlFor="photo-note">{noteField.label}</Label><Textarea id="photo-note" rows={2} maxLength={noteField.max} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} /></div>}
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <DialogFooter className="gap-2 sm:flex-col">
        {photo ? <>
          <Button onClick={() => void send()} disabled={busy}><Send />{busy ? 'Mengirim…' : submit}</Button>
          <Button variant="outline" onClick={() => { setPhoto(null); setError('') }} disabled={busy}><RotateCcw />Ulangi foto</Button>
        </> : <>
          <Button onClick={capture} disabled={!stream}><Camera />Ambil foto</Button>
          {!stream && error && !allowUpload && <Button variant="outline" onClick={() => setAttempt((count) => count + 1)}><RotateCcw />Coba buka kamera lagi</Button>}
          {allowUpload && <Button variant="outline" asChild><label className="cursor-pointer"><ImageUp />Pilih foto
            <input type="file" accept="image/*" capture={facing} className="sr-only" onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = '' }} />
          </label></Button>}
        </>}
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Batal</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

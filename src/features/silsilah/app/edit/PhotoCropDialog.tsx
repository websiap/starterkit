/** @jsxImportSource react */
// Ported from HERITG's PhotoCropDialog.tsx (MIT, see NOTICE.md): the crop logic is kept, the dialog is the starter's.
import { ImageIcon, RotateCcw, ZoomIn } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { processImage } from '../tree/images'

interface Point { x: number; y: number }
interface ImageSize { width: number; height: number }

const clampOffset = (offset: Point, image: ImageSize, viewport: number, zoom: number): Point => {
  if (!viewport || !image.width || !image.height) return { x: 0, y: 0 }
  const baseScale = Math.max(viewport / image.width, viewport / image.height)
  const displayedWidth = image.width * baseScale * zoom
  const displayedHeight = image.height * baseScale * zoom
  return {
    x: Math.max((viewport - displayedWidth) / 2, Math.min((displayedWidth - viewport) / 2, offset.x)),
    y: Math.max((viewport - displayedHeight) / 2, Math.min((displayedHeight - viewport) / 2, offset.y)),
  }
}

/** Crops a chosen file to a square; `onConfirm` gets the result as a data URL (JPEG, at most 400 px and 64 KB). */
export function PhotoCropDialog({ file, onCancel, onConfirm, onError }: { file: File; onCancel: () => void; onConfirm: (dataUrl: string) => void; onError: (message: string) => void }) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; start: Point; origin: Point } | undefined>(undefined)
  const [image, setImage] = useState<ImageSize>()
  const [viewport, setViewport] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const [saving, setSaving] = useState(false)
  const [objectUrl, setObjectUrl] = useState('')

  useEffect(() => {
    const url = URL.createObjectURL(file)
    setObjectUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  // The viewport is inside a dialog that mounts after this component: measure when the element exists.
  const attach = (element: HTMLDivElement | null) => {
    viewportRef.current = element
    if (element) setViewport(element.getBoundingClientRect().width)
  }
  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setViewport(element.getBoundingClientRect().width))
    observer.observe(element)
    return () => observer.disconnect()
  })
  useEffect(() => {
    if (image) setOffset((current) => clampOffset(current, image, viewport, zoom))
  }, [image, viewport, zoom])

  const confirm = async () => {
    if (!image || !viewport) return
    setSaving(true)
    try {
      const baseScale = Math.max(viewport / image.width, viewport / image.height)
      const scale = baseScale * zoom
      const side = viewport / scale
      const centerX = image.width / 2 - offset.x / scale
      const centerY = image.height / 2 - offset.y / scale
      const photo = await processImage(file, {
        crop: {
          x: Math.max(0, Math.min(image.width - side, centerX - side / 2)),
          y: Math.max(0, Math.min(image.height - side, centerY - side / 2)),
          width: side,
          height: side,
        },
      })
      onConfirm(photo)
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Foto tidak bisa diproses.')
    } finally {
      setSaving(false)
    }
  }

  const imageStyle = image && viewport ? (() => {
    const scale = Math.max(viewport / image.width, viewport / image.height) * zoom
    return { height: image.height * scale, width: image.width * scale, transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }
  })() : undefined

  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onCancel() }}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Potong foto</DialogTitle>
        <DialogDescription>Geser dan perbesar foto sampai wajahnya pas di lingkaran.</DialogDescription>
      </DialogHeader>
      <div
        aria-label="Potong foto"
        className="relative mx-auto aspect-square w-full max-w-72 cursor-grab touch-none select-none overflow-hidden rounded-xl bg-muted"
        onPointerDown={(event) => {
          if (!image) return
          event.currentTarget.setPointerCapture(event.pointerId)
          dragRef.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: offset }
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (!drag || drag.pointerId !== event.pointerId || !image) return
          setOffset(clampOffset({ x: drag.origin.x + event.clientX - drag.start.x, y: drag.origin.y + event.clientY - drag.start.y }, image, viewport, zoom))
        }}
        onPointerUp={(event) => { if (dragRef.current?.pointerId === event.pointerId) dragRef.current = undefined }}
        ref={attach}
        role="img"
      >
        {!image ? <ImageIcon aria-hidden="true" className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-muted-foreground" /> : null}
        <img
          alt=""
          className="absolute left-1/2 top-1/2 max-w-none"
          draggable={false}
          onError={() => onError('Berkas ini bukan foto yang bisa dibuka.')}
          onLoad={(event) => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          src={objectUrl || undefined}
          style={imageStyle}
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,0.45)]" />
      </div>
      <div className="flex items-center gap-3">
        <ZoomIn aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <input aria-label="Perbesar" className="w-full" max="4" min="1" onChange={(event) => setZoom(Number(event.target.value))} step="0.05" type="range" value={zoom} />
        <Button aria-label="Atur ulang" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }) }} size="icon" type="button" variant="ghost"><RotateCcw /></Button>
      </div>
      <DialogFooter>
        <Button disabled={saving} onClick={onCancel} type="button" variant="outline">Batal</Button>
        <Button disabled={!image || saving} onClick={() => void confirm()} type="button">{saving ? 'Memproses…' : 'Pakai foto'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImagePlus, Monitor, Plus, Smartphone, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { DESIGN_SECTIONS, MAX_GALLERY, mediaUrl, type EventDesign } from '../contract'
import { EventWorkspace, useEvent } from './EventWorkspace'
import { errorMessage, useCanManage } from './format'
import { uploadImage } from './image'
import { useUnsavedForm } from './Unsaved'

/** `/app/acara/:id/desain` (SPEC: "Desain halaman"): cover, accent, layout, sections, FAQ, gallery, with a live preview. */
export default function DesignPage() {
  return <EventWorkspace><Design /></EventWorkspace>
}

type Draft = Omit<EventDesign, 'gallery'>
const draftOf = ({ gallery: _gallery, ...rest }: EventDesign): Draft => rest

function Design() {
  const event = useEvent()
  const canManage = useCanManage()
  const saved = draftOf(event.design)
  const [draft, setDraft] = useState<Draft>(saved)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  useUnsavedForm(dirty, busy)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const gallery = event.design.gallery

  async function save() {
    setBusy(true)
    try { await request(`/api/admin/acara/${event.id}/desain`, 'PUT', { ...draft, gallery }); toast.success('Desain disimpan.') }
    catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }
  /** Gallery changes save at once, on top of the saved design (not the draft). */
  const saveGallery = (next: string[]) => request(`/api/admin/acara/${event.id}/desain`, 'PUT', { ...event.design, gallery: next }).catch((f) => toast.error(errorMessage(f)))
  const run = async (work: () => Promise<unknown>, done: string) => { try { await work(); toast.success(done) } catch (f) { toast.error(errorMessage(f)) } }
  const moveSection = (index: number, by: number) => { const list = [...draft.sections]; const [s] = list.splice(index, 1); list.splice(index + by, 0, s!); set('sections', list) }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Desain halaman</h2>
        <p className="text-sm text-muted-foreground">Tampilan halaman acara untuk pembeli. Pratinjau mengikuti perubahan sebelum disimpan.</p></div>
      {canManage && <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" asChild className="2xl:hidden"><a href="#pratinjau"><Monitor />Lihat pratinjau</a></Button>
        {dirty && <span className="text-sm text-warning">Perubahan belum disimpan</span>}
        {dirty && <Button variant="outline" disabled={busy} onClick={() => setDraft(saved)}>Batalkan</Button>}
        <Button disabled={!dirty || busy} onClick={() => void save()}>Simpan</Button>
      </div>}
    </div>

    <div className="grid gap-6 2xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <fieldset disabled={!canManage} className="min-w-0 space-y-6">
        <Panel title="Sampul" hint="Gambar lebar, mis. 1600 × 530 piksel. Juga dipakai saat tautan dibagikan.">
          <ImageBox imageKey={event.cover_key} className="aspect-[3/1]" label="sampul"
            onUpload={(file) => run(() => uploadImage(`/api/admin/acara/${event.id}/sampul`, file), 'Sampul diperbarui.')}
            onRemove={event.cover_key ? () => run(() => request(`/api/admin/acara/${event.id}/media/${event.cover_key}`, 'DELETE'), 'Sampul dihapus.') : undefined} />
        </Panel>

        <Panel title="Warna aksen" hint="Warna tombol dan sorotan di halaman acara.">
          <AccentPicker value={draft.accent} onChange={(v) => set('accent', v)} />
        </Panel>

        <Panel title="Tata letak">
          <div className="grid grid-cols-2 gap-2">{([['classic', 'Klasik', 'Tiket di samping isi pada layar lebar.'], ['focus', 'Fokus', 'Satu kolom di tengah, tiket di atas.']] as const).map(([value, label, hint]) =>
            <button key={value} type="button" aria-pressed={draft.layout === value} onClick={() => set('layout', value)}
              className={cn('rounded-lg border p-3 text-left', draft.layout === value ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
              <span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span>
            </button>)}</div>
        </Panel>

        <Panel title="Bagian" hint="Urutan dan bagian yang tampil. Bagian tanpa isi tidak tampil.">
          <ul className="divide-y rounded-lg border">{draft.sections.map((section, index) => <li key={section.id} className="flex items-center gap-2 px-3 py-2">
            <span className="flex-1 text-sm">{DESIGN_SECTIONS[section.id]}</span>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${DESIGN_SECTIONS[section.id]}`} disabled={index === 0} onClick={() => moveSection(index, -1)}><ArrowUp /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${DESIGN_SECTIONS[section.id]}`} disabled={index === draft.sections.length - 1} onClick={() => moveSection(index, 1)}><ArrowDown /></Button>
            <Switch aria-label={`Tampilkan ${DESIGN_SECTIONS[section.id]}`} checked={section.visible} onCheckedChange={(v) => set('sections', draft.sections.map((s) => s.id === section.id ? { ...s, visible: v } : s))} />
          </li>)}</ul>
        </Panel>

        <Panel title="FAQ" hint="Pertanyaan yang sering ditanyakan pembeli.">
          <div className="space-y-3">{draft.faq.map((item, index) => <div key={index} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <Input aria-label={`Pertanyaan ${index + 1}`} maxLength={200} placeholder="Pertanyaan" value={item.question} onChange={(e) => set('faq', draft.faq.map((f, i) => i === index ? { ...f, question: e.target.value } : f))} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Hapus FAQ ${index + 1}`} onClick={() => set('faq', draft.faq.filter((_, i) => i !== index))}><Trash2 /></Button>
            </div>
            <Textarea aria-label={`Jawaban ${index + 1}`} rows={2} maxLength={2000} placeholder="Jawaban" value={item.answer} onChange={(e) => set('faq', draft.faq.map((f, i) => i === index ? { ...f, answer: e.target.value } : f))} />
          </div>)}
            <Button type="button" variant="outline" size="sm" disabled={draft.faq.length >= 30} onClick={() => set('faq', [...draft.faq, { question: '', answer: '' }])}><Plus />Tambah FAQ</Button>
          </div>
        </Panel>

        <Panel title="Galeri" hint={`Sampai ${MAX_GALLERY} foto. Tersimpan langsung.`}>
          <div className="grid grid-cols-3 gap-2">
            {gallery.map((key, index) => <div key={key} className="group relative">
              <img src={mediaUrl(key)} alt={`Foto ${index + 1}`} className="aspect-square w-full rounded-lg object-cover" />
              {canManage && <div className="absolute inset-x-1 bottom-1 flex justify-between gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <Button type="button" size="icon" variant="secondary" className="size-7" aria-label={`Geser foto ${index + 1} ke kiri`} disabled={index === 0}
                  onClick={() => { const next = [...gallery]; next.splice(index - 1, 0, next.splice(index, 1)[0]!); void saveGallery(next) }}><ArrowLeft /></Button>
                <Button type="button" size="icon" variant="secondary" className="size-7" aria-label={`Hapus foto ${index + 1}`}
                  onClick={() => void run(() => request(`/api/admin/acara/${event.id}/media/${key}`, 'DELETE'), 'Foto dihapus.')}><Trash2 /></Button>
                <Button type="button" size="icon" variant="secondary" className="size-7" aria-label={`Geser foto ${index + 1} ke kanan`} disabled={index === gallery.length - 1}
                  onClick={() => { const next = [...gallery]; next.splice(index + 1, 0, next.splice(index, 1)[0]!); void saveGallery(next) }}><ArrowRight /></Button>
              </div>}
            </div>)}
            {gallery.length < MAX_GALLERY && canManage && <UploadTile multiple label="Tambah foto" className="aspect-square"
              onFiles={async (files) => { for (const file of files.slice(0, MAX_GALLERY - gallery.length)) await run(() => uploadImage(`/api/admin/acara/${event.id}/galeri`, file), `${file.name} ditambahkan.`) }} />}
          </div>
        </Panel>
      </fieldset>

      <Preview title="Pratinjau halaman acara" target={`/acara/${event.slug}?pratinjau&desain=${encodeURIComponent(JSON.stringify({ ...draft, gallery }))}&v=${event.cover_key ?? ''}`} />
    </div>
  </div>
}

export const Panel = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) =>
  <section className="space-y-3 rounded-xl border bg-card p-4"><div><h3 className="font-semibold">{title}</h3>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>{children}</section>

const SWATCHES = ['#296c4e', '#1d4ed8', '#7c3aed', '#c026d3', '#e11d48', '#ea580c', '#ca8a04', '#0f766e', '#334155']

export function AccentPicker({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" aria-pressed={value === null} onClick={() => onChange(null)}
      className={cn('h-8 rounded-full border px-3 text-sm', value === null ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-accent')}>Bawaan</button>
    {SWATCHES.map((color) => <button key={color} type="button" aria-label={`Warna ${color}`} aria-pressed={value === color} onClick={() => onChange(color)}
      className={cn('size-8 rounded-full border-2', value === color ? 'border-foreground' : 'border-transparent')} style={{ background: color }} />)}
    <label className="flex items-center gap-2 text-sm text-muted-foreground">Lainnya
      <input type="color" className="size-8 cursor-pointer rounded border bg-transparent" value={value ?? '#296c4e'} onChange={(e) => onChange(e.target.value.toLowerCase())} /></label>
  </div>
}

/** An image with Ganti and Hapus, or an upload tile when there is none. */
export function ImageBox({ imageKey, className, label, onUpload, onRemove, contain = false }: {
  imageKey: string | null; className?: string; label: string; onUpload: (file: File) => Promise<void>; onRemove?: () => Promise<void>; contain?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (file: File | undefined) => { if (!file) return; setBusy(true); try { await onUpload(file) } finally { setBusy(false) } }
  if (!imageKey) return <UploadTile label={busy ? 'Mengunggah…' : `Unggah ${label}`} className={className} onFiles={(files) => pick(files[0])} />
  return <div className="space-y-2">
    <img src={mediaUrl(imageKey)} alt="" className={cn('w-full rounded-lg border', contain ? 'bg-muted object-contain' : 'object-cover', className)} />
    <div className="flex gap-2">
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}><Upload />{busy ? 'Mengunggah…' : 'Ganti'}</Button>
      {onRemove && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void onRemove()}><Trash2 />Hapus</Button>}
    </div>
    <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
  </div>
}

function UploadTile({ label, className, multiple = false, onFiles }: { label: string; className?: string; multiple?: boolean; onFiles: (files: File[]) => Promise<void> | void }) {
  const [busy, setBusy] = useState(false)
  return <label className={cn('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-accent has-[:disabled]:cursor-default', className)}>
    <ImagePlus className="size-5" />{busy ? 'Mengunggah…' : label}
    <input type="file" accept="image/*" multiple={multiple} hidden disabled={busy}
      onChange={async (e) => { const files = [...e.target.files ?? []]; e.target.value = ''; if (!files.length) return; setBusy(true); try { await onFiles(files) } finally { setBusy(false) } }} />
  </label>
}

/**
 * The real public page in a frame; `target` carries the unsaved design (staff preview only). With `desktopWidth`, the
 * Desktop view is laid out at least that wide and scaled down to fit, so it shows the wide layout in a narrow column.
 */
export function Preview({ target, title, desktopWidth = 0 }: { target: string; title: string; desktopWidth?: number }) {
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop')
  const scale = device === 'desktop' && width > 0 && width < desktopWidth ? width / desktopWidth : 1
  const [src, setSrc] = useState(target)
  useEffect(() => { const timer = setTimeout(() => setSrc(target), 500); return () => clearTimeout(timer) }, [target])
  return <section id="pratinjau" className="min-w-0 scroll-mt-6 space-y-3 2xl:sticky 2xl:top-6 2xl:self-start" aria-label="Pratinjau">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">Pratinjau</h3>
      <div className="flex rounded-lg border p-0.5">{([['desktop', 'Desktop', Monitor], ['phone', 'Ponsel', Smartphone]] as const).map(([value, label, Icon]) =>
        <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)}
          className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm', device === value ? 'bg-accent font-medium' : 'text-muted-foreground')}><Icon className="size-4" />{label}</button>)}</div>
    </div>
    <div ref={frame} className={cn('h-[720px] overflow-hidden rounded-xl border bg-background', device === 'phone' && 'mx-auto w-[390px] max-w-full')}>
      <iframe title={title} src={src} className="origin-top-left" style={{ width: `${100 / scale}%`, height: `${100 / scale}%`, transform: scale < 1 ? `scale(${scale})` : undefined }} />
    </div>
  </section>
}

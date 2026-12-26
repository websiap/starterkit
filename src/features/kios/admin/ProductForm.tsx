/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Copy, FileUp, Link2, Loader2, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request, send, useUnsaved } from '@/ui/shared'
import {
  ASK_MODES, DEFAULT_BUTTON, PRODUCT_LAYOUTS, PRODUCT_LIMITS, PRODUCT_MESSAGES, parseProduct,
  type AskMode, type Product, type ProductFile, type ProductLayout, type Question,
} from '../product'
import type { Editor } from '../contract'
import { FLASH_STATES, flashState, type FlashSale } from '../flash'
import { formatTime, fromLocalTime, toLocalTime } from '../time'
import { fromLocal, toLocal } from './BlockForm'
import { ImageField } from './ImageField'

const API = '/api/admin/kios/produk'
type Saved = Product & { blockId: number | null; pageId: number | null }

/** A flash sale as typed; `sale` is the saved one, for its state and units sold. Times are epoch milliseconds. */
type FlashForm = { price: string; startsAt: number | null; endsAt: number | null; quota: string; sale: FlashSale | null }
/** The form's values: numbers as typed, so an empty field stays empty. */
type Form = {
  title: string; description: string; imageKey: string; files: ProductFile[]
  priceType: 'fixed' | 'pwyw'; price: string; comparePrice: string; minPrice: string; suggestedPrice: string
  stock: string; maxPerOrder: string; buttonLabel: string; showFrom: number | null; showUntil: number | null
  successMessage: string; layout: ProductLayout; askName: AskMode; askPhone: AskMode; questions: Question[]
  flash: FlashForm | null
}
const EMPTY: Form = {
  title: '', description: '', imageKey: '', files: [], priceType: 'fixed', price: '0', comparePrice: '', minPrice: '0', suggestedPrice: '',
  stock: '', maxPerOrder: '', buttonLabel: DEFAULT_BUTTON, showFrom: null, showUntil: null, successMessage: '', layout: 'default',
  askName: 'required', askPhone: 'off', questions: [], flash: null,
}
const str = (n: number | null) => (n === null ? '' : String(n))
const formOf = (p: Product): Form => ({
  ...p, price: str(p.price), comparePrice: str(p.comparePrice), minPrice: str(p.minPrice), suggestedPrice: str(p.suggestedPrice),
  stock: str(p.stock), maxPerOrder: str(p.maxPerOrder),
  flash: p.flash && { price: str(p.flash.price), startsAt: p.flash.startsAt, endsAt: p.flash.endsAt, quota: str(p.flash.quota), sale: p.flash },
})
/** Digits only: "49.000" and "Rp49000" both read 49000. */
const digits = (v: string) => v.replace(/\D/g, '')
const bodyOf = (f: Form) => ({
  ...f, price: digits(f.price) || 0, comparePrice: digits(f.comparePrice) || null, minPrice: digits(f.minPrice) || 0,
  suggestedPrice: digits(f.suggestedPrice) || null, stock: digits(f.stock) || null, maxPerOrder: digits(f.maxPerOrder) || null,
  flash: f.flash && f.priceType === 'fixed' ? { price: digits(f.flash.price) || null, startsAt: f.flash.startsAt, endsAt: f.flash.endsAt, quota: digits(f.flash.quota) || null } : null,
})
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</CardHeader><CardContent className="space-y-4">{children}</CardContent></Card>
}
function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}
const SELECT = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30'

async function uploadFile(file: File): Promise<ProductFile> {
  if (file.size > PRODUCT_LIMITS.fileBytes) throw new Error(PRODUCT_MESSAGES.fileTooLarge)
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await send('/api/admin/kios/file', { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { key?: string; name?: string; size?: number; error?: string }
  if (!response.ok || !data.key) throw new Error(response.status === 413 ? PRODUCT_MESSAGES.fileTooLarge : data.error ?? 'Gagal mengunggah file.')
  return { kind: 'upload', key: data.key, name: data.name ?? file.name, size: data.size ?? file.size }
}

/** Add or change a digital product (SPEC 7): `/admin/halaman/produk/baru?halaman=<id>` and `/admin/halaman/produk/:id`. */
export default function ProductForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const editing = id !== undefined
  const { data, error } = useQuery<Saved>({ queryKey: [`${API}/${id}`], enabled: editing })
  const zone = useQuery<Editor>({ queryKey: ['/api/admin/kios/halaman'] }).data?.zone
  const [stopping, setStopping] = useState(false)
  const [form, setForm] = useState<Form | null>(editing ? null : EMPTY)
  const [saved, setSaved] = useState(JSON.stringify(EMPTY))
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [failure, setFailure] = useState('')
  const [links, setLinks] = useState<{ code: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => { if (data && !form) { setForm(formOf(data)); setSaved(JSON.stringify(formOf(data))) } }, [data, form])
  const dirty = form !== null && JSON.stringify(form) !== saved
  const bypass = useUnsaved(dirty, busy)
  // After saving, leaving goes back to the editor without asking.
  const leave = () => { bypass.current = true; setLinks(null); navigate(back) }

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!form || !zone) return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>

  const set = (changes: Partial<Form>) => setForm((f) => f && { ...f, ...changes })
  const setFile = (i: number, changes: Partial<ProductFile>) => set({ files: form.files.map((f, j) => (j === i ? { ...f, ...changes } as ProductFile : f)) })
  const setQuestion = (i: number, changes: Partial<Question>) => set({ questions: form.questions.map((q, j) => (j === i ? { ...q, ...changes } : q)) })
  const setFlash = (changes: Partial<FlashForm>) => set({ flash: form.flash && { ...form.flash, ...changes } })
  const pageId = Number(params.get('halaman')) || null
  const back = `/admin/halaman${(data?.pageId ?? pageId) ? `?halaman=${data?.pageId ?? pageId}` : ''}`

  async function upload(files: FileList | null) {
    if (!files?.length) return
    setUploading(true)
    setFailure('')
    try {
      for (const file of [...files]) {
        if (form!.files.length >= PRODUCT_LIMITS.files) throw new Error(PRODUCT_MESSAGES.tooManyFiles)
        const added = await uploadFile(file)
        setForm((f) => f && { ...f, files: [...f.files, added] })
      }
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal mengunggah file.') } finally {
      setUploading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function save() {
    if (!form) return
    const body = bodyOf(form)
    // The same rules as the server, so most mistakes show before sending.
    const checked = parseProduct(body)
    if (!checked.ok) { setFailure(checked.error); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
    setBusy(true)
    setFailure('')
    try {
      if (editing) {
        const product = await request<Product>(`${API}/${id}`, 'PUT', body)
        setForm(formOf(product)); setSaved(JSON.stringify(formOf(product)))
        setLinks({ code: product.code })
      } else {
        const { product } = await request<{ product: Product }>(API, 'POST', { ...body, pageId })
        setSaved(JSON.stringify(form))
        setLinks({ code: product.code })
      }
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal menyimpan.'); window.scrollTo({ top: 0, behavior: 'smooth' }) } finally { setBusy(false) }
  }

  /** "Hentikan flash sale": at once, keeping the form's other unsaved changes. */
  async function stopFlash() {
    const product = await request<Product>(`${API}/${id}/flash-sale`, 'DELETE')
    set({ flash: null })
    setSaved(JSON.stringify(formOf(product)))
    toast.success('Flash sale dihentikan. Harga kembali normal.')
  }

  const origin = window.location.origin
  const copy = (text: string) => { void navigator.clipboard?.writeText(text); toast.success('Link disalin.') }
  const f = form
  return <div className="space-y-6 pb-20">
    <PageHeader title={editing ? 'Ubah Produk Digital' : 'Tambah Produk Digital'} description="Produk tampil sebagai blok di halaman toko." />
    <div className="max-w-2xl space-y-4">
      {failure && <Alert variant="destructive" role="alert"><AlertDescription>{failure}</AlertDescription></Alert>}
      <Section title="Rincian">
        <Field id="p-image" label="Gambar" hint="JPG, PNG, WebP, atau GIF, maksimal 2 MB."><ImageField id="p-image" value={f.imageKey} onChange={(imageKey) => set({ imageKey })} onError={setFailure} /></Field>
        <Field id="p-title" label="Judul"><Input id="p-title" maxLength={PRODUCT_LIMITS.title} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field id="p-description" label="Deskripsi"><Textarea id="p-description" className="min-h-28" value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      </Section>
      <Section title="File atau link" description="Dikirim ke pembeli setelah membayar. Maksimal 10, ukuran file unggahan maksimal 25 MB.">
        {f.files.length === 0 && <p className="text-sm text-muted-foreground">Belum ada file atau link.</p>}
        <ul className="space-y-2">
          {f.files.map((file, i) => <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
            <Badge variant="secondary">{file.kind === 'upload' ? `File · ${size(file.size)}` : 'Link'}</Badge>
            <Input aria-label="Nama" placeholder="Nama" className="min-w-0 flex-1 basis-40" maxLength={PRODUCT_LIMITS.fileName} value={file.name} onChange={(e) => setFile(i, { name: e.target.value })} />
            {file.kind === 'link' && <Input aria-label="Alamat link" placeholder="https://" inputMode="url" className="min-w-0 flex-[2] basis-52" value={file.url} onChange={(e) => setFile(i, { url: e.target.value })} />}
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Hapus file" onClick={() => set({ files: f.files.filter((_, j) => j !== i) })}><Trash2 /></Button>
          </li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <input ref={fileInput} id="p-file" type="file" multiple className="sr-only" onChange={(e) => void upload(e.target.files)} />
          <Button type="button" variant="outline" disabled={uploading || f.files.length >= PRODUCT_LIMITS.files} onClick={() => fileInput.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <FileUp />}Unggah file</Button>
          <Button type="button" variant="outline" disabled={f.files.length >= PRODUCT_LIMITS.files} onClick={() => set({ files: [...f.files, { kind: 'link', name: '', url: '' }] })}><Link2 />Tambah link</Button>
        </div>
      </Section>
      <Section title="Harga">
        <Tabs value={f.priceType} onValueChange={(v) => set({ priceType: v as Form['priceType'] })}>
          <TabsList><TabsTrigger value="fixed">Harga tetap</TabsTrigger><TabsTrigger value="pwyw">Bayar sesukamu</TabsTrigger></TabsList>
        </Tabs>
        {f.priceType === 'fixed'
          ? <div className="grid gap-4 sm:grid-cols-2">
            <Field id="p-price" label="Harga (Rp)" hint="0 untuk gratis."><Input id="p-price" inputMode="numeric" value={f.price} onChange={(e) => set({ price: e.target.value })} /></Field>
            <Field id="p-compare" label="Harga coret (opsional)" hint="Tampil dicoret di atas harga."><Input id="p-compare" inputMode="numeric" value={f.comparePrice} onChange={(e) => set({ comparePrice: e.target.value })} /></Field>
          </div>
          : <div className="grid gap-4 sm:grid-cols-2">
            <Field id="p-min" label="Minimal (Rp)" hint="0 berarti boleh gratis."><Input id="p-min" inputMode="numeric" value={f.minPrice} onChange={(e) => set({ minPrice: e.target.value })} /></Field>
            <Field id="p-suggested" label="Saran (Rp)"><Input id="p-suggested" inputMode="numeric" value={f.suggestedPrice} onChange={(e) => set({ suggestedPrice: e.target.value })} /></Field>
          </div>}
      </Section>
      {f.priceType === 'fixed' && <Section title="Flash sale" description={`Harga lebih rendah untuk waktu terbatas, menurut zona waktu toko (${zone}).`}>
        {!f.flash
          ? <Button type="button" variant="outline" onClick={() => set({ flash: { price: '', startsAt: null, endsAt: null, quota: '', sale: null } })}><Plus />Tambah flash sale</Button>
          : <>
            {f.flash.sale && <p className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant="secondary">{FLASH_STATES[flashState(f.flash.sale, Date.now())]}</Badge>
              <span className="text-muted-foreground">{formatTime(f.flash.sale.startsAt, zone)} sampai {formatTime(f.flash.sale.endsAt, zone)} · terjual {f.flash.sale.sold}{f.flash.sale.quota !== null && ` dari ${f.flash.sale.quota}`}</span>
            </p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-flash-price" label="Harga flash sale (Rp)"><Input id="p-flash-price" inputMode="numeric" value={f.flash.price} onChange={(e) => setFlash({ price: e.target.value })} /></Field>
              <Field id="p-flash-quota" label="Kuota (opsional)" hint="Kosong berarti tanpa batas."><Input id="p-flash-quota" inputMode="numeric" value={f.flash.quota} onChange={(e) => setFlash({ quota: e.target.value })} /></Field>
              <Field id="p-flash-start" label="Mulai"><Input id="p-flash-start" type="datetime-local" value={f.flash.startsAt === null ? '' : toLocalTime(f.flash.startsAt, zone)} onChange={(e) => setFlash({ startsAt: fromLocalTime(e.target.value, zone) })} /></Field>
              <Field id="p-flash-end" label="Berakhir"><Input id="p-flash-end" type="datetime-local" value={f.flash.endsAt === null ? '' : toLocalTime(f.flash.endsAt, zone)} onChange={(e) => setFlash({ endsAt: fromLocalTime(e.target.value, zone) })} /></Field>
            </div>
            <p className="text-xs text-muted-foreground">Voucher tidak berlaku untuk produk ini selama flash sale berjalan.</p>
            {f.flash.sale
              ? <Button type="button" variant="outline" onClick={() => setStopping(true)}>Hentikan flash sale</Button>
              : <Button type="button" variant="outline" onClick={() => set({ flash: null })}>Batalkan flash sale</Button>}
          </>}
      </Section>}
      <Section title="Jumlah dan tombol">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="p-stock" label="Stok" hint="Kosong berarti tanpa batas."><Input id="p-stock" inputMode="numeric" value={f.stock} onChange={(e) => set({ stock: e.target.value })} /></Field>
          <Field id="p-max" label="Maksimal per pesanan" hint="Kosong berarti tanpa batas."><Input id="p-max" inputMode="numeric" value={f.maxPerOrder} onChange={(e) => set({ maxPerOrder: e.target.value })} /></Field>
          <Field id="p-button" label="Teks tombol"><Input id="p-button" maxLength={PRODUCT_LIMITS.button} value={f.buttonLabel} onChange={(e) => set({ buttonLabel: e.target.value })} /></Field>
        </div>
      </Section>
      <Section title="Lanjutan">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="p-from" label="Tayang mulai"><Input id="p-from" type="datetime-local" value={toLocal(f.showFrom)} onChange={(e) => set({ showFrom: fromLocal(e.target.value) })} /></Field>
          <Field id="p-until" label="Sampai"><Input id="p-until" type="datetime-local" value={toLocal(f.showUntil)} onChange={(e) => set({ showUntil: fromLocal(e.target.value) })} /></Field>
        </div>
        <Field id="p-success" label="Pesan setelah membeli" hint="Tampil di halaman terima kasih dan email pembeli."><Textarea id="p-success" maxLength={PRODUCT_LIMITS.success} value={f.successMessage} onChange={(e) => set({ successMessage: e.target.value })} /></Field>
        <Field id="p-layout" label="Tata letak blok">
          <select id="p-layout" className={SELECT} value={f.layout} onChange={(e) => set({ layout: e.target.value as ProductLayout })}>
            {Object.entries(PRODUCT_LAYOUTS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Field>
      </Section>
      <Section title="Pertanyaan untuk pembeli" description="Email selalu ditanyakan. Maksimal 5 pertanyaan tambahan.">
        <div className="grid gap-4 sm:grid-cols-2">
          {(['askName', 'askPhone'] as const).map((k) => <Field key={k} id={`p-${k}`} label={k === 'askName' ? 'Nama' : 'Nomor telepon'}>
            <select id={`p-${k}`} className={SELECT} value={f[k]} onChange={(e) => set({ [k]: e.target.value as AskMode })}>
              {Object.entries(ASK_MODES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </Field>)}
        </div>
        {f.questions.map((q, i) => <div key={i} className="flex flex-wrap items-center gap-3">
          <Input aria-label={`Pertanyaan ${i + 1}`} placeholder="Pertanyaan" className="min-w-0 flex-1 basis-48" maxLength={PRODUCT_LIMITS.question} value={q.label} onChange={(e) => setQuestion(i, { label: e.target.value })} />
          <Label className="font-normal"><Checkbox checked={q.required} onCheckedChange={(v) => setQuestion(i, { required: v === true })} />Wajib</Label>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Hapus pertanyaan" onClick={() => set({ questions: f.questions.filter((_, j) => j !== i) })}><Trash2 /></Button>
        </div>)}
        {f.questions.length < PRODUCT_LIMITS.questions && <Button type="button" variant="outline" size="sm" onClick={() => set({ questions: [...f.questions, { label: '', required: false }] })}><Plus />Tambah pertanyaan</Button>}
      </Section>
    </div>
    <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-4 py-3 backdrop-blur md:left-[var(--sidebar-width,0px)]">
      <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
        <Button asChild variant="outline"><Link to={back}>Batal</Link></Button>
        <Button type="button" disabled={busy || uploading || (editing && !dirty)} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}{editing ? 'Simpan' : 'Tambah Produk'}</Button>
      </div>
    </div>
    <ConfirmDialog open={stopping} onOpenChange={setStopping} title="Hentikan flash sale?" destructive confirmLabel="Hentikan"
      description="Harga jual kembali berlaku sekarang. Pesanan yang sudah dibuat tetap memakai harga flash sale." onConfirm={stopFlash} />
    <Dialog open={links !== null} onOpenChange={(open) => { if (!open) leave() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Produk disimpan</DialogTitle><DialogDescription>Bagikan link ini ke calon pembeli.</DialogDescription></DialogHeader>
        {links && [['Link Produk', `${origin}/p/${links.code}`], ['Link Checkout', `${origin}/p/${links.code}/checkout`]].map(([label, url]) => <div key={label} className="space-y-2">
          <Label htmlFor={`link-${label}`}>{label}</Label>
          <div className="flex gap-2"><Input id={`link-${label}`} readOnly value={url} onFocus={(e) => e.target.select()} /><Button type="button" variant="outline" size="icon" aria-label={`Salin ${label}`} onClick={() => copy(url)}><Copy /></Button></div>
        </div>)}
        <DialogFooter><Button type="button" onClick={leave}>Selesai</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}

/** @jsxImportSource react */
import { useEffect, useState, type DragEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChartColumn, ChevronDown, ChevronUp, CornerDownRight, Copy, CopyPlus, Download, Eye, EyeOff, GripVertical, LayoutList, MoreVertical, Pencil, Plus, Star, Trash2, Vibrate } from 'lucide-react'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { BASIC_BLOCK_TYPES, blockName, LIMITS, type BasicBlockType, type Block, type BlockAction, type Editor, type Page } from '../contract'
import { BlockForm, draftOf, type Draft } from './BlockForm'
import { BLOCK_LABELS } from './labels'

const API = '/api/admin/kios'
const pathOf = (page: Page) => (page.home ? '/' : `/h/${page.slug}`)
const message = (e: unknown) => (e instanceof Error ? e.message : 'Permintaan gagal. Coba lagi.')

/** A short name for a block in the list. */
const nameOf = (block: Block, products: Editor['products']) =>
  blockName(block.type, block.data, block.productId === null ? null : products[block.productId]?.title ?? null) || BLOCK_LABELS[block.type].label

/** Whether a block's show window has ended or not begun. */
const outsideWindow = (b: Block, now: number) => (b.showFrom !== null && now < b.showFrom) || (b.showUntil !== null && now >= b.showUntil)

export default function Halaman() {
  const { data, error } = useQuery<Editor>({ queryKey: [`${API}/halaman`] })
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const products = data?.products ?? {}
  const name = (b: Block) => nameOf(b, products)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [adding, setAdding] = useState(false)
  const [pageDialog, setPageDialog] = useState<{ id?: number; title: string } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; text: string; run: () => Promise<void> } | null>(null)
  const [order, setOrder] = useState<number[] | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [version, setVersion] = useState(0)

  const pages = data?.pages ?? []
  const page = pages.find((p) => String(p.id) === params.get('halaman')) ?? pages.find((p) => p.home)
  const blocks = (data?.blocks ?? []).filter((b) => b.pageId === page?.id)
  const shown = order ? order.map((id) => blocks.find((b) => b.id === id)).filter((b): b is Block => !!b) : blocks
  useEffect(() => { setOrder(null) }, [data])

  const choose = (p: Page) => setParams(p.home ? {} : { halaman: String(p.id) }, { replace: true })
  /** Runs a write, shows its outcome, and reloads the preview. */
  async function run(write: () => Promise<unknown>, done?: string) {
    try { await write(); if (done) toast.success(done); setVersion((v) => v + 1); return true } catch (e) { toast.error(message(e)); return false }
  }
  const act = (block: Block, action: BlockAction, done?: string) => run(() => request(`${API}/blok/${block.id}/aksi`, 'POST', action), done)

  async function save(d: Draft): Promise<string | null> {
    const body = { type: d.type, data: d.data, showFrom: d.showFrom, showUntil: d.showUntil }
    try {
      if (d.id) await request(`${API}/blok/${d.id}`, 'PUT', body)
      else await request(`${API}/blok`, 'POST', { ...body, pageId: d.pageId })
    } catch (e) { return message(e) }
    toast.success('Blok disimpan.')
    setDraft(null)
    setVersion((v) => v + 1)
    return null
  }

  function add(type: BasicBlockType | 'product') {
    setAdding(false)
    if (!page) return
    if (type === 'product') { navigate(`/admin/halaman/produk/baru?halaman=${page.id}`); return }
    if (type === 'social') {
      void run(() => request(`${API}/blok`, 'POST', { pageId: page.id, type, data: {} }), 'Blok sosial ditambahkan. Akun media sosial diatur di Tampilan.')
      return
    }
    setDraft({ pageId: page.id, type, data: type === 'link' ? { layout: 'default' } : {}, showFrom: null, showUntil: null })
  }

  async function move(ids: number[]) {
    if (!page) return
    setOrder(ids)
    if (!await run(() => request(`${API}/halaman/${page.id}/urutan`, 'PUT', { ids }))) setOrder(null)
  }
  const shift = (index: number, by: number) => {
    const ids = shown.map((b) => b.id)
    const [id] = ids.splice(index, 1)
    ids.splice(index + by, 0, id)
    void move(ids)
  }
  function drop(event: DragEvent, overId: number) {
    event.preventDefault()
    if (dragging === null || dragging === overId) return
    const ids = shown.map((b) => b.id).filter((id) => id !== dragging)
    ids.splice(shown.findIndex((b) => b.id === overId), 0, dragging)
    setDragging(null)
    void move(ids)
  }

  async function savePage() {
    if (!pageDialog) return
    const { id, title } = pageDialog
    await run(async () => {
      const saved = await request<Page>(id ? `${API}/halaman/${id}` : `${API}/halaman`, id ? 'PATCH' : 'POST', { title })
      setPageDialog(null)
      if (!id) choose(saved)
    }, id ? 'Nama halaman disimpan.' : 'Halaman ditambahkan.')
  }

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data || !page) return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-10 w-full" /><Skeleton className="h-40 w-full" /></div>

  const origin = window.location.origin
  const now = Date.now()
  return <div className="space-y-6">
    <PageHeader title="Halaman Saya" description={<>Alamat toko: <a className="text-primary underline underline-offset-4" href={pathOf(page)} target="_blank" rel="noopener">{origin}{pathOf(page)}</a></>}
      actions={<Button variant="outline" onClick={() => navigate(`/admin/halaman/impor?halaman=${page.id}`)}><Download />Impor produk</Button>} />
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-4">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Halaman">
          {pages.map((p) => <Button key={p.id} role="tab" aria-selected={p.id === page.id} size="sm" variant={p.id === page.id ? 'default' : 'outline'} onClick={() => choose(p)} className={cn(!p.visible && 'opacity-60')}>
            {!p.visible && <EyeOff />}{p.title}
          </Button>)}
          <Button size="sm" variant="ghost" disabled={pages.length >= LIMITS.pages} title={pages.length >= LIMITS.pages ? 'Maksimal 10 halaman.' : undefined} onClick={() => setPageDialog({ title: '' })}><Plus />Halaman</Button>
          {!page.home && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={`Opsi halaman ${page.title}`}><MoreVertical /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setPageDialog({ id: page.id, title: page.title })}><Pencil />Ganti nama</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void run(() => request(`${API}/halaman/${page.id}`, 'PATCH', { visible: !page.visible }), page.visible ? 'Halaman disembunyikan.' : 'Halaman ditampilkan.')}>
                {page.visible ? <><EyeOff />Sembunyikan</> : <><Eye />Tampilkan</>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ title: 'Hapus halaman?', text: `Halaman "${page.title}" dan semua bloknya akan dihapus.`,
                run: async () => { if (await run(() => request(`${API}/halaman/${page.id}`, 'DELETE'), 'Halaman dihapus.')) choose(pages.find((p) => p.home)!) } })}><Trash2 />Hapus halaman</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        <Button size="lg" className="w-full" onClick={() => setAdding(true)}><Plus />Tambah blok</Button>
        {shown.length === 0
          ? <EmptyState icon={LayoutList} title="Belum ada blok di halaman ini" description="Tambahkan link, gambar, teks, video, atau produk digital." />
          : <ul className="space-y-2" aria-label="Blok">
            {shown.map((b, i) => {
              const { icon: Icon, label } = BLOCK_LABELS[b.type]
              const notes = [b.productId !== null ? products[b.productId]?.price ?? label : label, !b.visible && 'tersembunyi', b.visible && outsideWindow(b, now) && 'di luar jadwal', b.highlight && 'disorot', b.wiggle && 'goyang'].filter(Boolean).join(' · ')
              return <li key={b.id} draggable onDragStart={(e) => { setDragging(b.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDragging(null)}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, b.id)}
                className={cn('flex items-center gap-2 rounded-xl border bg-card p-2 sm:p-3', !b.visible && 'opacity-60', dragging === b.id && 'ring-2 ring-ring')}>
                <GripVertical className="hidden size-4 shrink-0 cursor-grab text-muted-foreground sm:block" aria-hidden="true" />
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => b.productId !== null ? navigate(`/admin/halaman/produk/${b.productId}`) : b.type !== 'social' ? setDraft(draftOf(b)) : toast.info('Akun media sosial diatur di Tampilan.')}>
                  <span className="block truncate text-sm font-medium">{name(b)}</span>
                  {b.productId !== null && products[b.productId]?.unfinished && <Badge variant="outline" className="my-0.5 border-amber-500/60 text-amber-700 dark:text-amber-300">Perlu dilengkapi</Badge>}
                  <span className="block truncate text-xs text-muted-foreground">{notes}</span>
                </button>
                <Button size="icon-sm" variant="ghost" aria-label="Naikkan" disabled={i === 0} onClick={() => shift(i, -1)}><ChevronUp /></Button>
                <Button size="icon-sm" variant="ghost" aria-label="Turunkan" disabled={i === shown.length - 1} onClick={() => shift(i, 1)}><ChevronDown /></Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" aria-label={`Opsi blok ${name(b)}`}><MoreVertical /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem onSelect={() => void act(b, { kind: 'toggle', field: 'visible' }, b.visible ? 'Blok disembunyikan.' : 'Blok ditampilkan.')}>{b.visible ? <><EyeOff />Sembunyikan</> : <><Eye />Tampilkan</>}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void act(b, { kind: 'toggle', field: 'highlight' })}><Star />{b.highlight ? 'Hapus sorotan' : 'Sorot'}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void act(b, { kind: 'toggle', field: 'wiggle' })}><Vibrate />{b.wiggle ? 'Matikan efek goyang' : 'Efek goyang'}</DropdownMenuItem>
                    {b.type !== 'video' && <DropdownMenuItem onSelect={() => navigate(`/admin/statistik?blok=${b.id}`)}><ChartColumn />Statistik</DropdownMenuItem>}
                    {b.productId !== null && products[b.productId] && <DropdownMenuItem onSelect={() => { void navigator.clipboard?.writeText(`${window.location.origin}/p/${products[b.productId!].code}/checkout`); toast.success('Link checkout disalin.') }}><Copy />Salin link checkout</DropdownMenuItem>}
                    {b.type === 'link' && <DropdownMenuItem onSelect={() => { void navigator.clipboard?.writeText(String(b.data.url ?? '')); toast.success('Link disalin.') }}><Copy />Salin link</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => void act(b, { kind: 'duplicate' }, 'Blok diduplikat.')}><CopyPlus />Duplikat</DropdownMenuItem>
                    {pages.filter((p) => p.id !== page.id).map((p) => <DropdownMenuItem key={p.id} onSelect={() => void act(b, { kind: 'move', pageId: p.id }, `Blok dipindahkan ke ${p.title}.`)}><CornerDownRight />Pindahkan ke {p.title}</DropdownMenuItem>)}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirm({ title: b.productId !== null ? 'Hapus produk?' : 'Hapus blok?', text: b.productId !== null ? 'Produk hilang dari toko dan tidak bisa dibeli lagi. Pesanan dan akses pembeli yang sudah ada tetap tersimpan.' : 'Blok ini akan dihapus.', run: async () => { await run(() => request(`${API}/blok/${b.id}`, 'DELETE'), 'Blok dihapus.') } })}><Trash2 />Hapus</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            })}
          </ul>}
      </div>
      <aside className="mx-auto w-[320px] max-w-full shrink-0 lg:sticky lg:top-20" aria-label="Pratinjau">
        <p className="mb-2 text-center text-xs text-muted-foreground">Pratinjau</p>
        <div className="overflow-hidden rounded-[2rem] border-8 border-foreground/80 bg-card">
          {page.visible
            ? <iframe key={`${page.id}-${version}`} title="Pratinjau halaman" className="h-[580px] w-full" src={`${pathOf(page)}?pratinjau=${version}`} />
            : <p className="flex h-[580px] items-center justify-center p-6 text-center text-sm text-muted-foreground">Halaman ini disembunyikan. Tampilkan halaman untuk melihat pratinjaunya.</p>}
        </div>
      </aside>
    </div>

    <Dialog open={adding} onOpenChange={setAdding}>
      <DialogContent>
        <DialogHeader><DialogTitle>Tambah blok</DialogTitle><DialogDescription>Pilih jenis blok untuk halaman {page.title}.</DialogDescription></DialogHeader>
        {[['Dasar', BASIC_BLOCK_TYPES], ['Jualan', ['product'] as const]].map(([group, types]) => <div key={group as string} className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{group as string}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(types as readonly (BasicBlockType | 'product')[]).map((t) => {
              const { icon: Icon, label, hint } = BLOCK_LABELS[t]
              return <button key={t} type="button" onClick={() => add(t)} className="flex items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-50">
                <Icon className="size-5 shrink-0 text-primary" /><span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
              </button>
            })}
          </div>
        </div>)}
      </DialogContent>
    </Dialog>

    <Dialog open={pageDialog !== null} onOpenChange={(open) => { if (!open) setPageDialog(null) }}>
      <DialogContent>
        <form onSubmit={(e) => { e.preventDefault(); void savePage() }} className="space-y-4">
          <DialogHeader><DialogTitle>{pageDialog?.id ? 'Ganti nama halaman' : 'Tambah halaman'}</DialogTitle><DialogDescription>Halaman tampil sebagai tab di toko. Maksimal 10 halaman.</DialogDescription></DialogHeader>
          <div className="space-y-2"><Label htmlFor="page-title">Judul halaman</Label><Input id="page-title" autoFocus maxLength={LIMITS.pageTitle} value={pageDialog?.title ?? ''} onChange={(e) => setPageDialog((d) => d && { ...d, title: e.target.value })} /></div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setPageDialog(null)}>Batal</Button><Button type="submit">Simpan</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <AlertDialog open={confirm !== null} onOpenChange={(open) => { if (!open) setConfirm(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{confirm?.title}</AlertDialogTitle><AlertDialogDescription>{confirm?.text}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => { const c = confirm; setConfirm(null); void c?.run() }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <BlockForm draft={draft} onClose={() => setDraft(null)} onSave={save} />
  </div>
}

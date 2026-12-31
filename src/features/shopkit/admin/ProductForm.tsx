/** @jsxImportSource react */
// Tambah / Edit Produk, with Berdu's tabs: General, Variasi, Harga, Stok, Berat. The combination panel on the right
// shows what every variation resolves to while the staff edits the rules.
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArchiveRestore, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { PRODUCT_LIMITS, slugify, VISIBILITY, VISIBILITY_LABELS, type Category, type Product, type Visibility } from '@/features/shopkit/contract'
import { draftOf, emptyDraft, type Draft } from '@/features/shopkit/product-form'
import type { ResellerGroup } from '@/features/shopkit/customer'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState } from '@/ui/page'
import { FormPage } from '@/ui/FormPage'
import { request, RequestError } from '@/ui/shared'
import { CombinationsPanel } from './CombinationsPanel'
import { Field, Select } from './fields'
import { ImagesField } from './ImagesField'
import { TagsInput } from './TagsInput'
import { NumberInput } from './NumberInput'
import { PriceTab, ResellerTab, StockTab, WeightTab } from './RulesTab'
import { VariationsTab } from './VariationsTab'
import { useSpecTables } from './SpecTables'
import { DigitalFields } from './DigitalFields'
import { usePublicSettings } from '@/ui/site'

const API = '/api/admin/shopkit/products'
const TABS = [
  { value: 'general', label: 'General', fields: ['name', 'description', 'visibility', 'categoryId', 'tags', 'images', 'minQty', 'maxQty', 'length', 'width', 'height', 'slug', 'seoTitle', 'seoDescription', 'specTableId', 'digitalFiles', 'digitalNote', 'preorder'] },
  { value: 'variasi', label: 'Variasi', fields: ['groups'] },
  { value: 'harga', label: 'Harga', fields: ['priceRules'] },
  { value: 'stok', label: 'Stok', fields: ['stockRules'] },
  { value: 'berat', label: 'Berat', fields: ['weightRules'] },
  { value: 'reseller', label: 'Reseller', fields: ['resellerRules'] },
] as const

/** `/admin/product/new` and `/admin/product/edit/:code`. */
export default function ProductRoute() {
  const { code } = useParams()
  if (!code) return <ProductForm key="new" />
  return <ExistingProduct key={code} code={code} />
}

function ExistingProduct({ code }: { code: string }) {
  // The form reads `data` once, so never show a cached copy a refetch could not update.
  const { data, error } = useQuery<Product>({ queryKey: [`${API}/${code}`], gcTime: 0, refetchOnWindowFocus: false, retry: false })
  if (error) return error.message === 'Produk tidak ditemukan.'
    ? <EmptyState title="Produk tidak ditemukan" description="Mungkin sudah dihapus." action={<Link className="text-primary underline" to="/admin/product/list">Kembali ke daftar produk</Link>} />
    : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <ProductForm product={data} /> : <p role="status">Memuat produk…</p>
}


function ProductForm({ product }: { product?: Product }) {
  const initial = product ? draftOf(product) : emptyDraft()
  const [draft, setDraft] = useState<Draft>(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(product)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('general')
  const navigate = useNavigate()
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: ['/api/admin/shopkit/categories'] })
  const { data: specTables = [] } = useSpecTables()
  // The Reseller tab appears once a reseller group exists (or the product still has reseller prices).
  const { data: resellerGroups = [] } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  // With the feature off the fields are hidden; the product keeps its estimate for when it is turned on again.
  const publicSettings = usePublicSettings()
  const preorderOn = publicSettings['shopkit.preorder'] === true
  const variationsOn = publicSettings['shopkit.variations'] !== false
  // Keep the Variasi tab reachable while a product still has variations or a vary flag/error to clear.
  const showVariations = variationsOn || draft.groups.length > 0 || draft.varyPrice || draft.varyStock || draft.varyWeight || !!errors.groups
  const tabs = TABS.filter((t) => (t.value !== 'reseller' || resellerGroups.length > 0) && (t.value !== 'berat' || !draft.digital) && (t.value !== 'variasi' || showVariations))
  const activeTab = tabs.some((t) => t.value === tab) ? tab : 'general'
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft({ ...draft, [key]: value })
  const simplePrice = !draft.varyPrice && !draft.wholesale
  const price = draft.priceRules[0]!, stock = draft.stockRules[0]!, weight = draft.weightRules[0]!

  async function save(action: string, leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<Product>(saved ? `${API}/${saved.code}` : API, saved ? 'PUT' : 'POST', draft)
      toast.success(saved ? 'Produk tersimpan.' : 'Produk ditambahkan.')
      if (action === 'new') {
        if (saved) leave(() => void navigate('/admin/product/new'))
        else { setDraft(emptyDraft()); setBaseline(emptyDraft()); setTab('general') }
        return
      }
      const next = draftOf(result)
      setDraft(next); setBaseline(next); setSaved(result)
      if (!saved) leave(() => void navigate(`/admin/product/edit/${result.code}`, { replace: true }))
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) {
        setErrors(fields)
        const first = TABS.find((t) => t.fields.some((f) => fields[f]) || (t.value === 'general' && simplePrice && fields.priceRules))
        if (first && !TABS.find((t) => t.value === tab)!.fields.some((f) => fields[f])) setTab(first.value)
        toast.error('Periksa isian yang ditandai.')
      } else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan produk.')
    } finally { setBusy(false) }
  }

  async function restore() {
    if (!saved) return
    try {
      setSaved(await request<Product>(`${API}/${saved.code}/restore`, 'POST'))
      toast.success('Produk dipulihkan. Statusnya Tersembunyi sampai Anda mengaktifkannya.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memulihkan produk.') }
  }

  const tabError = (value: string) => TABS.find((t) => t.value === value)!.fields.some((f) => errors[f])
  const generalPrice = (patch: Partial<typeof price>) => set('priceRules', [{ ...price, ...patch }, ...draft.priceRules.slice(1)])

  return <FormPage title={saved ? saved.name || 'Edit Produk' : 'Tambah Produk'} description={saved ? <>{saved.code}{allowed('report.sales') && <> · <AdminLink className="text-primary hover:underline" to={`/admin/product/detail/${saved.code}`}>Laporan produk</AdminLink></>}{saved.visibility !== 'hidden' && !saved.archivedAt && <> · <a className="inline-flex items-center gap-1 text-primary hover:underline" href={`/produk/${saved.slug}`} target="_blank" rel="noopener noreferrer">Lihat di toko<ExternalLink className="size-3.5" /></a></>}</> : variationsOn ? 'Isi detail produk, lalu atur variasi bila ada.' : 'Isi detail produk.'}
    back={{ to: '/admin/product/list', label: 'Produk' }} dirty={dirty} busy={busy}
    status={saved && <Badge variant={saved.visibility === 'public' ? 'default' : 'secondary'}>{VISIBILITY_LABELS[saved.visibility]}</Badge>}
    actions={!allowed(saved ? 'product.edit' : 'product.create') ? [] : [{ id: 'save', label: 'Simpan', primary: true }, ...(allowed('product.create') ? [{ id: 'new', label: 'Simpan & tambah baru' }] : [])]} onAction={(id, leave) => void save(id, leave)}>
    {saved?.archivedAt && <Alert className="mb-6"><AlertDescription className="flex flex-wrap items-center justify-between gap-3">
      <span>Produk ini diarsipkan karena sudah pernah dipesan: tersembunyi dari toko dan daftar produk. Pulihkan untuk menjualnya lagi.</span>
      {allowed('product.edit') && <Button size="sm" variant="outline" disabled={busy} onClick={() => void restore()}><ArchiveRestore />Pulihkan</Button>}
    </AlertDescription></Alert>}
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Tabs value={activeTab} onValueChange={setTab} className="min-w-0">
        <TabsList className="w-full justify-start overflow-x-auto">
          {tabs.map((t) => <TabsTrigger key={t.value} value={t.value} className="flex-none">
            {t.label}{(tabError(t.value) || (t.value === 'general' && simplePrice && errors.priceRules)) && <span aria-label="ada kesalahan" className="ml-1 size-1.5 rounded-full bg-destructive" />}
          </TabsTrigger>)}
        </TabsList>

        <TabsContent value="general" className="mt-4 space-y-4">
          <Card><CardContent className="space-y-4">
            <Field id="name" label="Nama produk" error={errors.name}>
              <Input id="name" autoFocus={!saved} maxLength={PRODUCT_LIMITS.name} value={draft.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name || undefined} />
            </Field>
            <Field id="images" label="Gambar" error={undefined}><ImagesField value={draft.images} onChange={(images) => set('images', images)} disabled={busy} error={errors.images} /></Field>
            <Field id="description" label="Deskripsi" error={errors.description} hint="Baris kosong memisahkan paragraf.">
              <Textarea id="description" className="min-h-40" maxLength={PRODUCT_LIMITS.description} value={draft.description} onChange={(e) => set('description', e.target.value)} />
            </Field>
          </CardContent></Card>

          <Card><CardHeader><CardTitle>Harga</CardTitle></CardHeader><CardContent>
            {simplePrice
              ? <div className="grid gap-4 sm:grid-cols-3">
                <Field id="price" label="Harga (Rp)" error={errors.priceRules}><NumberInput id="price" value={price.price} onChange={(v) => generalPrice({ price: v })} /></Field>
                <Field id="compareAt" label="Harga coret (Rp)" hint="Harga sebelum diskon."><NumberInput id="compareAt" value={price.compareAt} onChange={(v) => generalPrice({ compareAt: v })} /></Field>
                {allowed('product.cost') && <Field id="cost" label="Harga modal (Rp)" hint="Untuk laporan laba."><NumberInput id="cost" value={price.cost} onChange={(v) => generalPrice({ cost: v })} /></Field>}
              </div>
              : <p className="text-sm text-muted-foreground">Harga {draft.varyPrice ? 'bervariasi' : 'grosir'}: atur di tab <button type="button" className="text-primary underline" onClick={() => setTab('harga')}>Harga</button>.</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field id="minQty" label="Jumlah minimal" error={errors.minQty}><NumberInput id="minQty" value={draft.minQty} onChange={(v) => set('minQty', v)} /></Field>
              <Field id="maxQty" label="Jumlah maksimal" error={errors.maxQty} hint="Kosongkan bila tidak dibatasi."><NumberInput id="maxQty" value={draft.maxQty} onChange={(v) => set('maxQty', v)} /></Field>
            </div>
          </CardContent></Card>

          <Card><CardHeader><CardTitle>Stok</CardTitle></CardHeader><CardContent className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={draft.trackStock} onCheckedChange={(on) => set('trackStock', on === true)} />Lacak stok</label>
            {!draft.varyStock
              ? <div className="grid gap-4 sm:grid-cols-3">
                <Field id="sku" label="Kode stok (SKU)"><Input id="sku" maxLength={PRODUCT_LIMITS.sku} value={stock.sku} onChange={(e) => set('stockRules', [{ ...stock, sku: e.target.value }])} /></Field>
                {draft.trackStock && <Field id="stock" label="Stok saat ini" error={errors.stockRules}><NumberInput id="stock" negative value={stock.stock} onChange={(v) => set('stockRules', [{ ...stock, stock: v }])} /></Field>}
              </div>
              : <p className="text-sm text-muted-foreground">Stok bervariasi: atur di tab <button type="button" className="text-primary underline" onClick={() => setTab('stok')}>Stok</button>.</p>}
            {draft.trackStock && <label className="flex items-center gap-2 text-sm"><Checkbox checked={draft.allowBackorder} onCheckedChange={(on) => set('allowBackorder', on === true)} />Tetap bisa dibeli walau stok habis</label>}
          </CardContent></Card>

          {draft.digital && <DigitalFields files={draft.digitalFiles ?? []} note={draft.digitalNote ?? ''} errors={errors} disabled={busy}
            onFiles={(digitalFiles) => set('digitalFiles', digitalFiles)} onNote={(digitalNote) => set('digitalNote', digitalNote)} />}
          {!draft.digital && <Card><CardHeader><CardTitle>Pengiriman</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-4">
            {!draft.varyWeight
              ? <Field id="grams" label="Berat (gram)" error={errors.weightRules}><NumberInput id="grams" value={weight.grams} onChange={(v) => set('weightRules', [{ ...weight, grams: v }])} /></Field>
              : <p className="text-sm text-muted-foreground sm:col-span-4">Berat bervariasi: atur di tab <button type="button" className="text-primary underline" onClick={() => setTab('berat')}>Berat</button>.</p>}
            {(['length', 'width', 'height'] as const).map((key) => <Field key={key} id={key} label={{ length: 'Panjang (cm)', width: 'Lebar (cm)', height: 'Tinggi (cm)' }[key]} error={errors[key]}>
              <NumberInput id={key} value={draft[key]} onChange={(v) => set(key, v)} />
            </Field>)}
          </CardContent></Card>}

          <Card><CardHeader><CardTitle>SEO</CardTitle></CardHeader><CardContent className="space-y-4">
            <Field id="slug" label="Slug" error={errors.slug} hint={`Alamat produk: /produk/${draft.slug || slugify(draft.name) || '…'}${draft.slug ? '' : ' (dibuat dari nama)'}`}>
              <Input id="slug" placeholder={slugify(draft.name)} maxLength={PRODUCT_LIMITS.slug} value={draft.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} />
            </Field>
            <Field id="seoTitle" label="Judul" error={errors.seoTitle}><Input id="seoTitle" placeholder={draft.name} maxLength={PRODUCT_LIMITS.seoTitle} value={draft.seoTitle} onChange={(e) => set('seoTitle', e.target.value)} /></Field>
            <Field id="seoDescription" label="Meta deskripsi" error={errors.seoDescription}><Textarea id="seoDescription" maxLength={PRODUCT_LIMITS.seoDescription} value={draft.seoDescription} onChange={(e) => set('seoDescription', e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={draft.seoHidden} onCheckedChange={(on) => set('seoHidden', on === true)} />Sembunyikan dari mesin pencari</label>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="variasi" className="mt-4"><VariationsTab draft={draft} setDraft={setDraft} error={errors.groups} /></TabsContent>
        <TabsContent value="harga" className="mt-4"><PriceTab draft={draft} setDraft={setDraft} error={errors.priceRules} /></TabsContent>
        <TabsContent value="stok" className="mt-4"><StockTab draft={draft} setDraft={setDraft} error={errors.stockRules} /></TabsContent>
        <TabsContent value="berat" className="mt-4"><WeightTab draft={draft} setDraft={setDraft} error={errors.weightRules} /></TabsContent>
        <TabsContent value="reseller" className="mt-4"><ResellerTab draft={draft} setDraft={setDraft} groups={resellerGroups} error={errors.resellerRules} /></TabsContent>
      </Tabs>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Card className="gap-3 py-4"><CardContent className="space-y-3 px-4">
          <Field id="kind" label="Tipe Produk" hint={draft.digital ? 'Dikirim lewat email dan halaman invoice, tanpa ongkir.' : undefined}>
            <Select id="kind" value={draft.digital ? 'digital' : 'physical'} options={[{ value: 'physical', label: 'Fisik' }, { value: 'digital', label: 'Digital' }]}
              onChange={(v) => setDraft(v === 'digital'
                // A digital product weighs nothing and usually has no stock to count.
                ? { ...draft, digital: true, preorder: null, trackStock: false, varyWeight: false, weightRules: [{ opts: draft.groups.map(() => null), grams: 0 }] }
                : { ...draft, digital: false })} />
          </Field>
          {preorderOn && !draft.digital && <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!draft.preorder} onCheckedChange={(on) => set('preorder', on === true ? { days: 7 } : null)} />Pre Order</label>
            {draft.preorder && <>
              <Field id="preorderKind" label="Estimasi">
                <Select id="preorderKind" value={draft.preorder.date === undefined ? 'days' : 'date'}
                  options={[{ value: 'days', label: 'Waktu proses (hari)' }, { value: 'date', label: 'Tanggal perkiraan siap' }]}
                  onChange={(v) => set('preorder', v === 'date' ? { date: '' } : { days: 7 })} />
              </Field>
              <Field id="preorder" label={draft.preorder.date === undefined ? 'Waktu proses (hari)' : 'Perkiraan siap'} error={errors.preorder}
                hint={draft.preorder.date === undefined ? 'Dihitung sejak order dibayar.' : undefined}>
                {draft.preorder.date === undefined
                  ? <NumberInput id="preorder" value={draft.preorder.days} onChange={(days) => set('preorder', { days })} />
                  : <Input id="preorder" type="date" value={draft.preorder.date} onChange={(e) => set('preorder', { date: e.target.value })} aria-invalid={!!errors.preorder || undefined} />}
              </Field>
            </>}
          </div>}
          <Field id="visibility" label="Visibilitas" error={errors.visibility}>
            <Select id="visibility" disabled={!!saved?.archivedAt} value={draft.visibility} onChange={(v) => set('visibility', v as Visibility)} options={VISIBILITY.map((v) => ({ value: v, label: VISIBILITY_LABELS[v] }))} />
          </Field>
          <Field id="categoryId" label="Kategori" error={errors.categoryId}>
            <Select id="categoryId" value={draft.categoryId === null ? '' : String(draft.categoryId)} onChange={(v) => set('categoryId', v ? Number(v) : null)}
              options={[{ value: '', label: 'Tanpa kategori' }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]} />
          </Field>
          <Field id="specTableId" label="Spesifikasi" error={errors.specTableId} hint={<AdminLink hide className="hover:underline" to="/admin/product/specs">Kelola tabel spesifikasi</AdminLink>}>
            <Select id="specTableId" value={draft.specTableId ? String(draft.specTableId) : ''} onChange={(v) => set('specTableId', v ? Number(v) : null)}
              options={[{ value: '', label: 'Tanpa spesifikasi' }, ...specTables.map((t) => ({ value: String(t.id), label: t.name }))]} />
          </Field>
          <Field id="tags" label="Tags" error={errors.tags} hint="Pisahkan dengan koma."><TagsInput id="tags" value={draft.tags} onChange={(tags) => set('tags', tags)} /></Field>
        </CardContent></Card>
        <CombinationsPanel draft={draft} />
      </aside>
    </div>
  </FormPage>
}

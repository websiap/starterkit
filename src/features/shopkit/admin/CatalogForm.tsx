/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ImageOff, Plus, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  CATALOG_LIMITS, CATEGORY_OPS, CONDITION_FIELDS, PRICE_OPS, TEXT_OPS, type Catalog, type CatalogCondition, type CatalogInput,
} from '@/features/shopkit/catalog'
import { slugify, type Category, type ProductSummary } from '@/features/shopkit/contract'
import { priceRange } from '@/features/shopkit/format'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { EmptyState } from '@/ui/page'
import { FormPage } from '@/ui/FormPage'
import { request, RequestError } from '@/ui/shared'
import { Field } from './fields'
import { NumberInput } from './NumberInput'

const API = '/api/admin/shopkit/catalogs'
const SELECT = 'h-9 rounded-md border border-input bg-background px-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
type Detail = Catalog & { items: ProductSummary[] }
type Form = CatalogInput & { picked: ProductSummary[] }

const empty: Form = { name: '', slug: '', kind: 'manual', match: 'all', conditions: [], productIds: [], picked: [] }
const formOf = (catalog: Detail): Form => ({
  name: catalog.name, slug: catalog.slug, kind: catalog.kind, match: catalog.match, conditions: catalog.conditions, productIds: catalog.productIds,
  picked: catalog.kind === 'manual' ? catalog.items : [],
})
const inputOf = ({ picked: _picked, ...input }: Form): CatalogInput => input

/** `/admin/product/catalog/new` and `/admin/product/catalog/edit/:id`. */
export default function CatalogRoute() {
  const { id } = useParams()
  if (!id) return <CatalogForm key="new" />
  return <ExistingCatalog key={id} id={id} />
}

function ExistingCatalog({ id }: { id: string }) {
  const { data, error } = useQuery<Detail>({ queryKey: [`${API}/${id}`], gcTime: 0, refetchOnWindowFocus: false, retry: false })
  if (error) return error.message === 'Katalog tidak ditemukan.'
    ? <EmptyState title="Katalog tidak ditemukan" action={<Link className="text-primary underline" to="/admin/product/catalog/list">Kembali ke katalog</Link>} />
    : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <CatalogForm catalog={data} /> : <p role="status">Memuat katalog…</p>
}

function blankCondition(field: CatalogCondition['field']): CatalogCondition {
  if (field === 'price') return { field, op: 'lte', value: 0 }
  if (field === 'category') return { field, op: 'is', value: 0 }
  return { field, op: 'contains', value: '' }
}

function CatalogForm({ catalog }: { catalog?: Detail }) {
  const initial = catalog ? formOf(catalog) : empty
  const [form, setForm] = useState<Form>(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(catalog)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const dirty = JSON.stringify(inputOf(form)) !== JSON.stringify(inputOf(baseline))

  async function save(_action: string, leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<Catalog>(saved ? `${API}/${saved.id}` : API, saved ? 'PUT' : 'POST', inputOf(form))
      toast.success(saved ? 'Katalog tersimpan.' : 'Katalog ditambahkan.')
      const next = { ...form, slug: result.slug }
      setForm(next); setBaseline(next); setSaved({ ...result, items: form.picked })
      if (!saved) leave(() => void navigate(`/admin/product/catalog/edit/${result.id}`, { replace: true }))
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> })?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan katalog.')
    } finally { setBusy(false) }
  }

  return <FormPage title={saved ? saved.name : 'Tambah Katalog'} back={{ to: '/admin/product/catalog/list', label: 'Katalog' }} dirty={dirty} busy={busy}
    actions={[{ id: 'save', label: 'Simpan', primary: true }]} onAction={(id, leave) => void save(id, leave)}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <Card><CardContent className="space-y-4">
          <Field id="name" label="Nama katalog" error={errors.name}>
            <Input id="name" autoFocus={!saved} maxLength={CATALOG_LIMITS.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field id="slug" label="Slug" error={errors.slug} hint={`Alamat: /katalog/${form.slug || slugify(form.name) || '…'}`}>
            <Input id="slug" placeholder={slugify(form.name)} maxLength={80} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Tipe</legend>
            {([['manual', 'Manual', 'Pilih dan urutkan produknya sendiri.'], ['auto', 'Berdasarkan kondisi', 'Produk masuk dan keluar sendiri sesuai kondisi.']] as const).map(([kind, label, hint]) =>
              <label key={kind} className="flex items-start gap-2 text-sm">
                <input type="radio" name="kind" className="mt-1" checked={form.kind === kind} onChange={() => setForm({ ...form, kind })} />
                <span><span className="font-medium">{label}</span><span className="block text-muted-foreground">{hint}</span></span>
              </label>)}
          </fieldset>
        </CardContent></Card>
        {form.kind === 'manual' ? <ManualProducts form={form} setForm={setForm} error={errors.productIds} /> : <Conditions form={form} setForm={setForm} error={errors.conditions} />}
      </div>
      <aside className="lg:sticky lg:top-20 lg:self-start"><Preview form={form} /></aside>
    </div>
  </FormPage>
}

function ManualProducts({ form, setForm, error }: { form: Form; setForm: (form: Form) => void; error?: string }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data } = useQuery<ListPage<ProductSummary>>({ queryKey: [`/api/admin/shopkit/products?size=8${term ? `&q=${encodeURIComponent(term)}` : ''}`], enabled: term !== '' })
  const set = (picked: ProductSummary[]) => setForm({ ...form, picked, productIds: picked.map((p) => p.id) })
  const move = (from: number, to: number) => { const next = [...form.picked]; const [p] = next.splice(from, 1); next.splice(to, 0, p!); set(next) }
  return <Card>
    <CardHeader><CardTitle>Produk</CardTitle><CardDescription>Urutan di sini dipakai di halaman katalog.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input aria-label="Cari produk untuk ditambahkan" placeholder="Cari produk untuk ditambahkan…" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {term && data && <ul className="divide-y rounded-md border">
        {data.items.length === 0 && <li className="p-3 text-sm text-muted-foreground">Tidak ada produk yang cocok.</li>}
        {data.items.map((p) => { const added = form.productIds.includes(p.id); return <li key={p.id} className="flex items-center gap-3 px-3 py-2">
          <ProductLine product={p} />
          <Button type="button" size="sm" variant="outline" disabled={added || form.picked.length >= CATALOG_LIMITS.products} onClick={() => set([...form.picked, p])}>{added ? 'Sudah ada' : <><Plus />Tambah</>}</Button>
        </li> })}
      </ul>}
      <ol className="divide-y rounded-md border">
        {form.picked.length === 0 && <li className="p-3 text-sm text-muted-foreground">Belum ada produk. Cari di atas untuk menambahkan.</li>}
        {form.picked.map((p, i) => <li key={p.id} className="flex items-center gap-2 px-3 py-2">
          <ProductLine product={p} />
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Naikkan ${p.name}`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Turunkan ${p.name}`} disabled={i === form.picked.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Keluarkan ${p.name}`} onClick={() => set(form.picked.filter((x) => x.id !== p.id))}><X /></Button>
        </li>)}
      </ol>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </CardContent>
  </Card>
}

function Conditions({ form, setForm, error }: { form: Form; setForm: (form: Form) => void; error?: string }) {
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: ['/api/admin/shopkit/categories'] })
  const update = (i: number, condition: CatalogCondition) => setForm({ ...form, conditions: form.conditions.map((c, j) => (j === i ? condition : c)) })
  return <Card>
    <CardHeader><CardTitle>Kondisi</CardTitle><CardDescription>Harga dibandingkan dengan harga terendah produk.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <label className="flex flex-wrap items-center gap-2 text-sm">Produk harus cocok dengan
        <select aria-label="Cara mencocokkan kondisi" className={SELECT} value={form.match} onChange={(e) => setForm({ ...form, match: e.target.value as Form['match'] })}>
          <option value="all">semua kondisi</option><option value="any">salah satu kondisi</option>
        </select>
      </label>
      <ol className="space-y-2">{form.conditions.map((condition, i) => {
        const ops: Record<string, string> = condition.field === 'price' ? PRICE_OPS : condition.field === 'category' ? CATEGORY_OPS : TEXT_OPS
        return <li key={i} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
          <select aria-label={`Kolom kondisi ${i + 1}`} className={SELECT} value={condition.field} onChange={(e) => update(i, blankCondition(e.target.value as CatalogCondition['field']))}>
            {Object.entries(CONDITION_FIELDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label={`Operator kondisi ${i + 1}`} className={SELECT} value={condition.op} onChange={(e) => update(i, { ...condition, op: e.target.value } as CatalogCondition)}>
            {Object.entries(ops).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {condition.field === 'price'
            ? <NumberInput aria-label={`Nilai kondisi ${i + 1} (Rp)`} className="w-40" value={condition.value} onChange={(v) => update(i, { ...condition, value: v ?? 0 })} />
            : condition.field === 'category'
              ? <select aria-label={`Nilai kondisi ${i + 1}`} className={SELECT} value={condition.value || ''} onChange={(e) => update(i, { ...condition, value: Number(e.target.value) })}>
                <option value="">Pilih kategori</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              : <Input aria-label={`Nilai kondisi ${i + 1}`} className="w-48" maxLength={CATALOG_LIMITS.value} value={condition.value} onChange={(e) => update(i, { ...condition, value: e.target.value })} />}
          <Button type="button" variant="ghost" size="icon" className="ml-auto size-8" aria-label={`Hapus kondisi ${i + 1}`} onClick={() => setForm({ ...form, conditions: form.conditions.filter((_, j) => j !== i) })}><Trash2 /></Button>
        </li>
      })}</ol>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="button" variant="outline" disabled={form.conditions.length >= CATALOG_LIMITS.conditions} onClick={() => setForm({ ...form, conditions: [...form.conditions, blankCondition('name')] })}><Plus />Tambah kondisi</Button>
    </CardContent>
  </Card>
}

function ProductLine({ product }: { product: ProductSummary }) {
  return <div className="flex min-w-0 flex-1 items-center gap-2">
    {product.image ? <img src={`/media/${product.image}`} alt="" className="size-8 shrink-0 rounded border object-cover" />
      : <span className="grid size-8 shrink-0 place-items-center rounded border bg-muted text-muted-foreground"><ImageOff className="size-3.5" /></span>}
    <div className="min-w-0"><p className="truncate text-sm font-medium">{product.name}</p><p className="text-xs tabular-nums text-muted-foreground">{priceRange(product.price_min, product.price_max)}</p></div>
  </div>
}

/** Plain fetch, not `request`: the preview only reads, and a `request` POST refetches every query (this one too). */
async function preview(input: CatalogInput): Promise<{ items: ProductSummary[] }> {
  const response = await fetch(`${API}/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
  if (!response.ok) throw new Error('Kondisi belum lengkap.')
  return response.json()
}

/** What the form holds now. Conditions are checked by the server, with the same rules as the saved catalog. */
function Preview({ form }: { form: Form }) {
  const input = inputOf(form)
  const [body, setBody] = useState(JSON.stringify(input))
  useEffect(() => { const t = setTimeout(() => setBody(JSON.stringify(input)), 400); return () => clearTimeout(t) })
  const ready = form.kind === 'auto' && form.conditions.length > 0
  const { data, error } = useQuery<{ items: ProductSummary[] }>({
    queryKey: ['catalog-preview', body], enabled: ready, placeholderData: (previous) => previous,
    queryFn: () => preview({ ...JSON.parse(body) as CatalogInput, name: form.name || 'Pratinjau' }),
  })
  const items = form.kind === 'manual' ? form.picked : ready ? data?.items ?? [] : []
  return <Card className="gap-3 py-4">
    <CardHeader className="px-4"><CardTitle className="text-sm">Isi katalog ({items.length})</CardTitle></CardHeader>
    <CardContent className="space-y-2 px-4">
      {form.kind === 'auto' && error && <p className="text-xs text-muted-foreground">Lengkapi kondisi untuk melihat produknya.</p>}
      {items.length === 0 && !error && <p className="text-sm text-muted-foreground">{form.kind === 'auto' && !ready ? 'Tambahkan kondisi.' : 'Belum ada produk.'}</p>}
      <ul className="max-h-[28rem] space-y-2 overflow-auto">{items.map((p) => <li key={p.id}><ProductLine product={p} /></li>)}</ul>
    </CardContent>
  </Card>
}

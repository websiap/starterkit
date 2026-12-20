/** @jsxImportSource react */
// Produk > Bundle > Tambah / Edit: the groups a buyer picks from, and how the bundle is priced.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { BUNDLE_LIMITS, BUNDLE_OPTIONAL_LABELS, BUNDLE_PRICE_LABELS, type Bundle, type BundleInput, type BundleOptional, type BundlePriceType } from '@/features/shopkit/bundle'
import type { ProductSummary } from '@/features/shopkit/contract'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { FormPage } from '@/ui/FormPage'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { Chooser, Section, type Chip } from './DiscountForm'
import { Field, Select, Side } from './fields'
import { ImagesField } from './ImagesField'
import { NumberInput } from './NumberInput'

const API = '/api/admin/shopkit/bundles'
const BACK = { to: '/admin/product/bundle/list', label: 'Bundle' }
type GroupForm = { key: string; name: string; optional: BundleOptional; products: Chip[] }
type Form = Omit<BundleInput, 'groups'> & { groups: GroupForm[] }

const newGroup = (): GroupForm => ({ key: crypto.randomUUID(), name: '', optional: 'no', products: [] })
const empty = (): Form => ({ name: '', slug: '', description: '', image: null, visibility: 'public', groups: [newGroup()], priceType: 'total', priceValue: 0 })
const formOf = (b: Bundle): Form => ({ name: b.name, slug: b.slug, description: b.description, image: b.image, visibility: b.visibility, priceType: b.priceType, priceValue: b.priceValue,
  groups: b.groups.map((g) => ({ key: crypto.randomUUID(), name: g.name, optional: g.optional, products: g.products })) })
const inputOf = (f: Form): BundleInput => ({ ...f, groups: f.groups.map((g) => ({ name: g.name, optional: g.optional, products: g.products.map((p) => p.code!) })) })
const PRICE_HINTS: Record<BundlePriceType, string> = {
  total: 'Harga paket adalah jumlah harga produk yang dipilih.', flat: 'Satu harga tetap, apa pun yang dipilih pembeli.',
  cut: 'Jumlah harga produk yang dipilih, dikurangi nilai ini.', percent: 'Jumlah harga produk yang dipilih, dikurangi persen ini.',
}

export default function BundleFormPage() {
  const { code } = useParams()
  const { data, error } = useQuery<Bundle>({ queryKey: [`${API}/${code}`], enabled: !!code, gcTime: 0, refetchOnWindowFocus: false })
  if (!code) return <BundleForm />
  if (error) return <div className="space-y-6"><PageHeader title="Edit Bundle" back={BACK} /><EmptyState title="Bundle tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <BundleForm bundle={data} />
}

function BundleForm({ bundle }: { bundle?: Bundle }) {
  const [form, setForm] = useState<Form>(() => (bundle ? formOf(bundle) : empty()))
  const [baseline, setBaseline] = useState(form)
  const [saved, setSaved] = useState(bundle)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  const dirty = JSON.stringify(inputOf(form)) !== JSON.stringify(inputOf(baseline))
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  const setGroup = (key: string, change: Partial<GroupForm>) => set('groups', form.groups.map((g) => (g.key === key ? { ...g, ...change } : g)))
  const move = (from: number, to: number) => { const next = [...form.groups]; const [g] = next.splice(from, 1); next.splice(to, 0, g!); set('groups', next) }

  async function save(leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<Bundle>(saved ? `${API}/${saved.code}` : API, saved ? 'PUT' : 'POST', inputOf(form))
      toast.success(saved ? 'Bundle tersimpan.' : 'Bundle ditambahkan.')
      const next = formOf(result)
      setForm(next); setBaseline(next); setSaved(result)
      if (!saved) leave(() => void navigate(`/admin/product/bundle/edit/${result.code}`, { replace: true }))
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan bundle.')
    } finally { setBusy(false) }
  }

  return <FormPage title={saved ? saved.name : 'Tambah Bundle'} back={BACK} dirty={dirty} busy={busy}
    status={saved?.visibility === 'public' && <a className="text-xs text-primary hover:underline" href={`/paket/${saved.slug}`} target="_blank" rel="noreferrer">Lihat di toko</a>}
    actions={[{ id: 'save', label: 'Simpan', primary: true }]} onAction={(_action, leave) => void save(leave)}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Section title="Informasi">
          <Field id="name" label="Nama bundle" error={errors.name}><Input id="name" maxLength={BUNDLE_LIMITS.name} value={form.name} aria-invalid={!!errors.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field id="description" label="Deskripsi" error={errors.description}><Textarea id="description" rows={4} maxLength={BUNDLE_LIMITS.description} value={form.description} onChange={(e) => set('description', e.target.value)} /></Field>
        </Section>

        <Section title="Isi Bundle" description={variationsOn ? 'Di setiap grup, pembeli memilih satu produk dan variasinya. Stok dan berat mengikuti produk yang dipilih.' : 'Di setiap grup, pembeli memilih satu produk. Stok dan berat mengikuti produk yang dipilih.'}>
          {errors.groups && <p role="alert" className="text-sm text-destructive">{errors.groups}</p>}
          {form.groups.map((g, i) => <div key={g.key} className="space-y-3 rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Grup {i + 1}</p>
              <div className="flex">
                <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Naikkan grup ${i + 1}`} disabled={i === 0} onClick={() => move(i, i - 1)}><ChevronUp /></Button>
                <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Turunkan grup ${i + 1}`} disabled={i === form.groups.length - 1} onClick={() => move(i, i + 1)}><ChevronDown /></Button>
                <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus grup ${i + 1}`} disabled={form.groups.length === 1} onClick={() => set('groups', form.groups.filter((x) => x.key !== g.key))}><Trash2 /></Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id={`g-name-${i}`} label="Nama grup"><Input id={`g-name-${i}`} maxLength={BUNDLE_LIMITS.groupName} placeholder="Misal: Atasan" value={g.name} onChange={(e) => setGroup(g.key, { name: e.target.value })} /></Field>
              <Field id={`g-optional-${i}`} label="Opsional"><Select id={`g-optional-${i}`} value={g.optional} onChange={(v) => setGroup(g.key, { optional: v as BundleOptional })}
                options={(Object.keys(BUNDLE_OPTIONAL_LABELS) as BundleOptional[]).map((value) => ({ value, label: BUNDLE_OPTIONAL_LABELS[value] }))} /></Field>
            </div>
            <Chooser label="produk" picked={g.products} onChange={(products) => setGroup(g.key, { products })}
              search={async (q) => (await request<ListPage<ProductSummary>>(`/api/admin/shopkit/products?size=8&q=${encodeURIComponent(q)}`)).items.map((p) => ({ id: p.id, name: p.name, code: p.code }))} />
          </div>)}
          <Button type="button" variant="outline" size="sm" disabled={form.groups.length >= BUNDLE_LIMITS.groups} onClick={() => set('groups', [...form.groups, newGroup()])}><Plus />Tambah Grup</Button>
        </Section>

        <Section title="Harga">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="priceType" label="Tipe harga" hint={PRICE_HINTS[form.priceType]}><Select id="priceType" value={form.priceType} onChange={(v) => set('priceType', v as BundlePriceType)}
              options={(Object.keys(BUNDLE_PRICE_LABELS) as BundlePriceType[]).map((value) => ({ value, label: BUNDLE_PRICE_LABELS[value] }))} /></Field>
            {form.priceType !== 'total' && <Field id="priceValue" label={form.priceType === 'flat' ? 'Harga bundle (Rp)' : BUNDLE_PRICE_LABELS[form.priceType]} error={errors.priceValue}>
              <NumberInput id="priceValue" value={form.priceValue || null} aria-invalid={!!errors.priceValue} onChange={(v) => set('priceValue', v ?? 0)} /></Field>}
          </div>
        </Section>
      </div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Visibilitas"><label className="flex items-center gap-2 text-sm"><Switch checked={form.visibility === 'public'} onCheckedChange={(v) => set('visibility', v ? 'public' : 'hidden')} />{form.visibility === 'public' ? 'Tampil di toko' : 'Disembunyikan'}</label></Side>
        <Side title="Gambar"><ImagesField max={1} value={form.image ? [form.image] : []} onChange={(keys) => set('image', keys[0] ?? null)} /></Side>
        <Side title="Alamat halaman"><Field id="slug" label="Slug" error={errors.slug} hint="Kosongkan agar mengikuti nama."><Input id="slug" maxLength={80} value={form.slug} aria-invalid={!!errors.slug} onChange={(e) => set('slug', e.target.value)} /></Field></Side>
      </div>
    </div>
  </FormPage>
}

/** @jsxImportSource react */
// PO List > Buat / Edit (`/admin/po/new`, `/admin/po/edit/PO-xxxxx`): schedule, products with quotas, groups, and who
// sees it. Simpan keeps a draft; Terbitkan shows it to the groups. What an open or closed list may still change is
// the server's rule (poLocked); the same fields are disabled here.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import type { ProductSummary } from '@/features/shopkit/contract'
import type { ResellerGroup } from '@/features/shopkit/customer'
import {
  PO_DEFAULTS, PO_LIMITS, PO_VISIBILITY_LABELS, poCancellable, poEditable, poPhase, type PoInput, type PoItemInput, type PoPeriod, type PoVisibility,
} from '@/features/shopkit/po'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormPage } from '@/ui/FormPage'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'
import { Chooser, fromLocal, Section, toLocal } from './DiscountForm'
import { Field, Select, SendEmailTick, Side } from './fields'
import { NumberInput } from './NumberInput'
import { PoBadge } from './PoList'

const API = '/api/admin/shopkit/po'
const BACK = { to: '/admin/po/list', label: 'PO List' }
type FormItem = PoItemInput & { name: string }
type Form = Omit<PoInput, 'items'> & { items: FormItem[] }

const empty: Form = {
  name: '', visibility: 'groups', groupIds: [], opensAt: null, closesAt: null, payFrom: null, payUntil: null, readyOn: null, ...PO_DEFAULTS, items: [],
}
const formOf = (p: PoPeriod): Form => ({
  name: p.name, visibility: p.visibility, groupIds: p.groupIds, opensAt: p.opensAt, closesAt: p.closesAt, payFrom: p.payFrom, payUntil: p.payUntil, readyOn: p.readyOn,
  reducePercent: p.reducePercent, graceDays: p.graceDays, items: p.items.map(({ productId, quota, maxPerPartner, name }) => ({ productId, quota, maxPerPartner, name })),
})
const fieldsOf = (error: unknown) => (error instanceof RequestError ? (error.data as { errors?: Record<string, string> } | null)?.errors : undefined)

export default function PoFormPage() {
  const { code } = useParams()
  const { data, error } = useQuery<PoPeriod>({ queryKey: [`${API}/${code}`], enabled: !!code, gcTime: 0, refetchOnWindowFocus: false })
  if (!code) return <PoForm />
  if (error) return <div className="space-y-6"><PageHeader title="Edit Periode PO" back={BACK} /><EmptyState title="Periode tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <PoForm period={data} />
}

function PoForm({ period }: { period?: PoPeriod }) {
  const initial = period ? formOf(period) : empty
  const [form, setForm] = useState<Form>(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(period)
  const [errors, setErrors] = useState<Record<string, string>>((useLocation().state as { errors?: Record<string, string> } | null)?.errors ?? {})
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [sendEmail, setSendEmail] = useState(true)
  const navigate = useNavigate()
  const signupOpen = usePublicSettings()['shopkit.resellerSignup'] === true
  const { data: groups } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const phase = saved ? poPhase(saved, Date.now()) : 'draft'
  const canSave = allowed('po.manage') && poEditable(phase)
  const opened = phase === 'open' || phase === 'closed', closed = phase === 'closed'
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  const setItem = (id: number, patch: Partial<PoItemInput>) => {
    setForm((f) => ({ ...f, items: f.items.map((i) => (i.productId === id ? { ...i, ...patch } : i)) }))
    setErrors(({ [`quota:${id}`]: _q, [`max:${id}`]: _m, ...rest }) => rest)
  }
  const show = (p: PoPeriod) => { const next = formOf(p); setForm(next); setBaseline(next); setSaved(p) }

  async function run(action: string, leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    let current = saved
    let missing: Record<string, string> | undefined
    try {
      if (dirty || !current) {
        const input: PoInput = { ...form, items: form.items.map(({ name: _, ...item }) => item) }
        current = await request<PoPeriod>(saved ? `${API}/${saved.code}` : API, saved ? 'PUT' : 'POST', input)
        show(current)
      }
      if (action === 'publish') { current = await request<PoPeriod>(`${API}/${current.code}/action`, 'POST', { action: 'publish' }); show(current) }
      toast.success(action === 'publish' ? 'Periode diterbitkan.' : 'Periode tersimpan.')
    } catch (failure) {
      const fields = fieldsOf(failure)
      missing = fields
      if (fields) { setErrors(fields); toast.error(action === 'publish' && current ? 'Draft tersimpan. Lengkapi isian yang ditandai sebelum diterbitkan.' : 'Periksa isian yang ditandai.') }
      else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan periode.')
    } finally { setBusy(false) }
    // The edit page is a new form: what publishing still needs goes along.
    const added = current
    if (!saved && added) leave(() => void navigate(`/admin/po/edit/${added.code}`, { replace: true, state: { errors: missing } }))
  }

  const when = (id: 'opensAt' | 'closesAt', label: string, locked: boolean) => <Field id={id} label={label} error={errors[id]}>
    <Input id={id} type="datetime-local" disabled={locked} value={toLocal(form[id])} aria-invalid={!!errors[id]} onChange={(e) => set(id, fromLocal(e.target.value))} /></Field>
  const day = (id: 'payFrom' | 'payUntil' | 'readyOn', label: string, hint?: string) => <Field id={id} label={label} error={errors[id]} hint={hint}>
    <Input id={id} type="date" value={form[id] ?? ''} aria-invalid={!!errors[id]} onChange={(e) => set(id, e.target.value || null)} /></Field>

  return <FormPage title={saved ? saved.name : 'Buat Periode PO'} back={BACK} dirty={dirty && canSave} busy={busy} status={saved && <PoBadge phase={phase} />}
    actions={!canSave ? [] : phase === 'draft' ? [{ id: 'publish', label: 'Terbitkan', primary: true }, { id: 'save', label: 'Simpan draft', secondary: true }] : [{ id: 'save', label: 'Simpan', primary: true }]}
    onAction={(action, leave) => void run(action, leave)}>
    {saved?.status === 'cancelled' && <Alert variant="destructive"><AlertDescription>Dibatalkan: {saved.cancelReason}</AlertDescription></Alert>}
    {opened && canSave && <Alert><AlertDescription>{closed ? 'Pengisian sudah ditutup. Yang masih bisa diubah: nama, rencana bayar, perkiraan siap, dan tenggang.'
      : 'Pengisian sedang dibuka. Produk dan grup hanya bisa ditambah; waktu buka dan batas pengurangan tidak berubah lagi.'}</AlertDescription></Alert>}
    <fieldset disabled={!canSave || busy} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Section title="Informasi">
          <Field id="name" label="Nama periode" error={errors.name}>
            <Input id="name" maxLength={PO_LIMITS.name} value={form.name} aria-invalid={!!errors.name} placeholder="Contoh: Seri Kisah Nabi, cetakan 3" onChange={(e) => set('name', e.target.value)} />
          </Field>
        </Section>
        <Section title="Jadwal" description="Pengisian ditutup otomatis di waktunya. Masa bayar dibuka oleh staf, jadi tanggalnya masih rencana.">
          <div className="grid gap-4 sm:grid-cols-2">
            {when('opensAt', 'Pengisian dibuka', opened)}{when('closesAt', 'Pengisian ditutup', closed)}
            {day('payFrom', 'Rencana mulai bayar')}{day('payUntil', 'Rencana batas bayar')}
            {day('readyOn', 'Perkiraan barang siap', 'Boleh dikosongkan.')}
          </div>
        </Section>
        <Section title="Produk" description="Kuota adalah jumlah untuk semua reseller. Kosongkan bila tidak dibatasi.">
          {form.items.length > 0 && <ul className="divide-y rounded-md border">{form.items.map((item) => <li key={item.productId} className="grid grid-cols-2 items-start gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_2.25rem]">
            <p className="col-span-2 self-center text-sm font-medium sm:col-span-1">{item.name}</p>
            <Field id={`quota-${item.productId}`} label="Kuota" error={errors[`quota:${item.productId}`]}>
              <NumberInput id={`quota-${item.productId}`} disabled={closed} placeholder="Bebas" value={item.quota} onChange={(v) => setItem(item.productId, { quota: v })} /></Field>
            <Field id={`max-${item.productId}`} label="Maks./reseller" error={errors[`max:${item.productId}`]}>
              <NumberInput id={`max-${item.productId}`} disabled={closed} placeholder="Bebas" value={item.maxPerPartner} onChange={(v) => setItem(item.productId, { maxPerPartner: v })} /></Field>
            {!(opened && saved?.items.some((i) => i.productId === item.productId)) && <Button type="button" variant="ghost" size="icon" className="self-end" aria-label={`Keluarkan ${item.name}`}
              onClick={() => set('items', form.items.filter((i) => i.productId !== item.productId))}><X /></Button>}
          </li>)}</ul>}
          {!closed && canSave && <Chooser label="produk" picked={[]} onChange={([chip]) => {
            if (chip && !form.items.some((i) => i.productId === chip.id)) set('items', [...form.items, { productId: chip.id, name: chip.name, quota: null, maxPerPartner: null }])
          }} search={async (q) => (await request<ListPage<ProductSummary>>(`/api/admin/shopkit/products?size=8&q=${encodeURIComponent(q)}`)).items.map((p) => ({ id: p.id, name: p.name }))} />}
          {errors.items && <p className="text-xs text-destructive" role="alert">{errors.items}</p>}
        </Section>
      </div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Grup yang boleh ikut">
          {groups?.map((g) => <label key={g.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={form.groupIds.includes(g.id)} disabled={closed || (opened && saved?.groupIds.includes(g.id))}
              onCheckedChange={(v) => set('groupIds', v === true ? [...form.groupIds, g.id] : form.groupIds.filter((id) => id !== g.id))} />{g.name}</label>)}
          {groups?.length === 0 && <p className="text-sm text-muted-foreground">Belum ada grup reseller.<AdminLink hide className="ml-1 underline" to="/admin/reseller/list">Buat grup</AdminLink></p>}
          {errors.groupIds && <p className="text-xs text-destructive" role="alert">{errors.groupIds}</p>}
        </Side>
        <Side title="Tampil untuk">
          <Select id="visibility" value={form.visibility} onChange={(v) => set('visibility', v as PoVisibility)}
            options={(Object.keys(PO_VISIBILITY_LABELS) as PoVisibility[]).map((value) => ({ value, label: PO_VISIBILITY_LABELS[value] }))} />
          <p className="text-xs text-muted-foreground">{form.visibility === 'store' ? 'Pengunjung melihat produk dan jadwalnya, lalu diajak mendaftar reseller. Yang bisa mengisi komitmen tetap hanya grup terpilih.' : 'Pengunjung lain tidak tahu periode ini ada.'}</p>
          {form.visibility === 'store' && !signupOpen && <p className="text-xs text-amber-700 dark:text-amber-400">Pendaftaran Reseller sedang ditutup, jadi tombol daftarnya tidak akan tampil. Buka di Reseller › Formulir.</p>}
        </Side>
        <Side title="Aturan">
          <Field id="reducePercent" label="Batas pengurangan (%)" error={errors.reducePercent} hint="Dari total list tertinggi tiap reseller.">
            <NumberInput id="reducePercent" disabled={opened} value={form.reducePercent} onChange={(v) => set('reducePercent', v ?? 0)} /></Field>
          <Field id="graceDays" label="Tenggang sebelum ditindak (hari)" error={errors.graceDays} hint="Setelah batas bayar.">
            <NumberInput id="graceDays" value={form.graceDays} onChange={(v) => set('graceDays', v ?? 0)} /></Field>
        </Side>
        {allowed('po.manage') && poCancellable(phase) && phase !== 'payment' && <Button type="button" variant="outline" className="w-full text-destructive" onClick={() => { setReason(''); setCancelling(true) }}>Batalkan periode</Button>}
      </div>
    </fieldset>
    <ConfirmDialog open={cancelling} onOpenChange={setCancelling} destructive confirmLabel="Batalkan periode" cancelLabel="Kembali" title={`Batalkan ${saved?.name ?? ''}?`}
      description="Periode yang dibatalkan tidak bisa dibuka lagi. Perubahan yang belum disimpan akan hilang."
      onConfirm={async () => {
        try { show(await request<PoPeriod>(`${API}/${saved!.code}/action`, 'POST', { action: 'cancel', reason, sendEmail })) }
        catch (failure) { throw new Error(fieldsOf(failure)?.reason ?? (failure as Error).message) }
        toast.success('Periode dibatalkan.')
      }}>
      <Field id="cancel-reason" label="Alasan"><Textarea id="cancel-reason" className="field-sizing-fixed" rows={3} maxLength={PO_LIMITS.reason} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <SendEmailTick checked={sendEmail} onChange={setSendEmail} label="Kirim email ke reseller yang sudah mengisi" />
    </ConfirmDialog>
  </FormPage>
}

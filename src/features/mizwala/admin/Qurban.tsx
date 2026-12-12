/** @jsxImportSource react */
// Qurban: cattle shared by seven, single cattle, and goats, with each participant and whether they have paid. An empty
// name is an open seat: the TV shows it as "slot tersedia" with the committee's contact.
import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { QurbanList } from '../contract'
import { OFFICER_NAME_MAX } from '../lib/officers-csv'
import { openSeats, QURBAN_KINDS, QURBAN_LABEL_MAX, type QurbanAnimal, type QurbanKind } from '../lib/seasonal'

const QURBAN = '/api/admin/mizwala/qurban'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
const nextLabel = (animals: QurbanAnimal[], kind: QurbanKind) => `${QURBAN_KINDS[kind].short} ${animals.filter(a => a.kind === kind).length + 1}`

function AddCard({ animals }: { animals: QurbanAnimal[] }) {
  const [kind, setKind] = useState<QurbanKind>('group')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request(QURBAN, 'POST', { kind, label: label || nextLabel(animals, kind), shares: [] }); toast.success('Hewan ditambahkan.'); setLabel('') } catch (error) { failed(error) } finally { setBusy(false) }
  }

  return <Card><CardHeader><CardTitle>Tambah hewan</CardTitle>
    <CardDescription>Peserta diisi setelah hewan ditambahkan. Kontak panitia diatur di bawah halaman ini.</CardDescription></CardHeader>
    <CardContent><form onSubmit={submit}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
      <div className="space-y-1"><Label htmlFor="qurban-kind">Jenis</Label>
        <select id="qurban-kind" className={selectClass} value={kind} onChange={e => setKind(e.target.value as QurbanKind)}>
          {Object.entries(QURBAN_KINDS).map(([value, k]) => <option key={value} value={value}>{k.label}</option>)}</select></div>
      <div className="space-y-1"><Label htmlFor="qurban-label">Nama hewan</Label>
        <Input id="qurban-label" maxLength={QURBAN_LABEL_MAX} value={label} placeholder={nextLabel(animals, kind)} onChange={e => setLabel(e.target.value)} /></div>
      <Button type="submit">Tambah</Button>
    </fieldset></form></CardContent></Card>
}

function AnimalCard({ animal }: { animal: QurbanAnimal }) {
  const [form, setForm] = useState(animal)
  const [busy, setBusy] = useState(false)
  useEffect(() => setForm(animal), [animal])
  const dirty = JSON.stringify(form) !== JSON.stringify(animal)
  const setShare = (i: number, change: Partial<QurbanAnimal['shares'][number]>) => setForm(f => ({ ...f, shares: f.shares.map((share, j) => j === i ? { ...share, ...change } : share) }))

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try { await action(); toast.success(done) } catch (error) { failed(error) } finally { setBusy(false) }
  }
  function save(event: FormEvent) {
    event.preventDefault()
    void run(() => request(`${QURBAN}/${animal.id}`, 'PUT', form), `${form.label} disimpan.`)
  }

  const free = openSeats(animal)
  return <Card><form onSubmit={save}><fieldset disabled={busy}>
    <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
      <Input aria-label="Nama hewan" className="max-w-56 font-semibold" maxLength={QURBAN_LABEL_MAX} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} />
      <span className="text-sm text-muted-foreground">{QURBAN_KINDS[animal.kind].short} · {free ? `${free} slot tersedia` : 'penuh'}</span>
    </CardHeader>
    <CardContent className="space-y-3">
      <ol className="grid gap-2 sm:grid-cols-2">{form.shares.map((share, i) => <li key={i} className="flex items-center gap-2">
        <span className="w-5 text-right text-sm text-muted-foreground">{i + 1}.</span>
        <Input aria-label={`Peserta ${i + 1} ${form.label}`} maxLength={OFFICER_NAME_MAX} placeholder="Slot tersedia" value={share.name} onChange={e => setShare(i, { name: e.target.value, paid: e.target.value ? share.paid : false })} />
        <label className="flex items-center gap-1 whitespace-nowrap text-sm"><input type="checkbox" disabled={!share.name} checked={share.paid} onChange={e => setShare(i, { paid: e.target.checked })} /> Lunas</label>
      </li>)}</ol>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!dirty}>Simpan</Button>
        <Button type="button" variant="ghost" onClick={() => { if (window.confirm(`Hapus ${animal.label} beserta pesertanya?`)) void run(() => request(`${QURBAN}/${animal.id}`, 'DELETE'), 'Hewan dihapus.') }}>Hapus</Button>
      </div>
    </CardContent>
  </fieldset></form></Card>
}

export default function QurbanTab() {
  const { data, error } = useQuery<QurbanList>({ queryKey: [QURBAN] })
  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
  const open = data.animals.reduce((sum, animal) => sum + openSeats(animal), 0)
  return <div className="space-y-6">
    <AddCard animals={data.animals} />
    {data.animals.length > 0 && <p className="text-sm text-muted-foreground">{data.animals.length} hewan · {open} slot tersedia. Tampil di slide "Qurban" (buat di menu Slide).</p>}
    {data.animals.map(animal => <AnimalCard key={animal.id} animal={animal} />)}
  </div>
}

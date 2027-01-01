/** @jsxImportSource react */
import { useState } from 'react'
import { Archive, CalendarPlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { longDate, monthName, rupiah, type DuesKind, type DuesType } from '../contract'
import { Field, Line, Lines, Load, Section } from './bits'
import { useMe } from './me'

const URL_TYPES = '/api/bukuwarga/dues/types'
type Asking = { kind: 'add' } | { kind: 'edit' | 'rate' | 'delete'; type: DuesType } | { kind: 'unrate'; type: DuesType; from: string }

export default function DuesTypes() {
  const { can, today } = useMe()
  const [asking, setAsking] = useState<Asking | null>(null)
  const close = () => setAsking(null), edit = can('dues'), current = today.slice(0, 7)
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/iuran', label: 'Papan iuran' }} title="Jenis iuran" description="Tarif baru berlaku mulai bulan yang dipilih. Bulan yang sudah lunas tidak berubah."
      actions={edit && <Button onClick={() => setAsking({ kind: 'add' })}><Plus />Tambah iuran</Button>} />
    <Load<{ items: DuesType[] }> url={URL_TYPES}>{({ items }) => !items.length
      ? <EmptyState title="Belum ada jenis iuran" description="Iuran bulanan ditagih setiap bulan. Iuran sekali punya satu tanggal jatuh tempo." />
      : <div className="grid gap-6 lg:grid-cols-2">{items.map(type => <Section key={type.id} title={<span className="flex flex-wrap items-center gap-2">{type.name}{type.archived && <Badge variant="secondary">Diarsipkan</Badge>}</span>}
        description={type.kind === 'once' ? `Sekali, jatuh tempo ${longDate(type.dueDate!)}` : `Setiap bulan, mulai ${monthName(type.startMonth)}${type.endMonth ? ` sampai ${monthName(type.endMonth)}` : ''}`}
        actions={edit && <><Button size="sm" variant="outline" onClick={() => setAsking({ kind: 'rate', type })}><CalendarPlus />{type.kind === 'once' ? 'Ubah tarif' : 'Tarif baru'}</Button>
          <RowActions label={`Aksi untuk ${type.name}`} actions={[{ label: 'Ubah', icon: type.archived ? Archive : Pencil, onSelect: () => setAsking({ kind: 'edit', type }) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setAsking({ kind: 'delete', type }) }]} /></>}>
        <Lines count={type.rates.length} empty="Belum ada tarif.">{type.rates.toReversed().map(rate => <Line key={rate.from} title={rupiah(rate.amount)} note={`Rumah kosong ${rupiah(rate.vacantAmount)}`}>
          <span className="text-muted-foreground">{type.kind === 'once' ? 'Sekali' : `Mulai ${monthName(rate.from)}`}</span>
          {edit && rate.from > current && rate !== type.rates[0] && <Button size="icon" variant="ghost" aria-label={`Hapus tarif mulai ${monthName(rate.from)}`} onClick={() => setAsking({ kind: 'unrate', type, from: rate.from })}><X /></Button>}
        </Line>)}</Lines>
      </Section>)}</div>}</Load>
    {asking?.kind === 'add' && <AddType today={today} onClose={close} />}
    {asking?.kind === 'edit' && <EditType type={asking.type} onClose={close} />}
    {asking?.kind === 'rate' && <NewRate type={asking.type} current={current} onClose={close} />}
    <ConfirmDialog open={asking?.kind === 'delete' || asking?.kind === 'unrate'} onOpenChange={open => { if (!open) close() }} destructive confirmLabel="Hapus"
      title={asking?.kind === 'delete' ? `Hapus ${asking.type.name}?` : asking?.kind === 'unrate' ? `Hapus tarif mulai ${monthName(asking.from)}?` : ''}
      description={asking?.kind === 'delete' ? 'Hanya untuk iuran yang salah dibuat dan belum pernah dibayar.' : 'Tarif sebelumnya tetap berlaku.'}
      onConfirm={() => asking?.kind === 'delete' ? request(`${URL_TYPES}/${asking.type.id}`, 'DELETE') : asking?.kind === 'unrate' && request(`${URL_TYPES}/${asking.type.id}/rates/${asking.from}`, 'DELETE')} />
  </div>
}

function Rates({ amount, vacant, onAmount, onVacant }: { amount: number | null; vacant: number | null; onAmount: (value: number | null) => void; onVacant: (value: number | null) => void }) {
  return <div className="grid grid-cols-2 items-start gap-4">
    <Field label="Tarif" htmlFor="amount"><NumberInput id="amount" prefix="Rp" required value={amount} onChange={onAmount} /></Field>
    <Field label="Rumah kosong" htmlFor="vacant" hint="Isi 0 bila bebas."><NumberInput id="vacant" prefix="Rp" required value={vacant} onChange={onVacant} /></Field>
  </div>
}

export function AddType({ today, onClose }: { today: string; onClose: () => void }) {
  const [kind, setKind] = useState<DuesKind>('monthly')
  const [amount, setAmount] = useState<number | null>(null)
  const [vacant, setVacant] = useState<number | null>(0)
  return <FormDialog title="Tambah iuran" description="Satu jenis iuran dengan tarif pertamanya." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => {
      await request(URL_TYPES, 'POST', { name: data.get('name'), kind, amount, vacantAmount: vacant, ...(kind === 'once' ? { dueDate: data.get('due') } : { startMonth: data.get('start'), endMonth: data.get('end') || null }) })
      toast.success('Iuran disimpan.'); onClose()
    }}>
    <Field label="Nama" htmlFor="name"><Input id="name" name="name" required maxLength={60} autoComplete="off" placeholder="Iuran bulanan" /></Field>
    <Field label="Ditagih" htmlFor="kind"><NativeSelect id="kind" value={kind} onChange={e => setKind(e.target.value as DuesKind)}><option value="monthly">Setiap bulan</option><option value="once">Sekali</option></NativeSelect></Field>
    {kind === 'once'
      ? <Field label="Jatuh tempo" htmlFor="due"><Input id="due" name="due" type="date" required min={today} /></Field>
      : <div className="grid grid-cols-2 items-start gap-4"><Field label="Mulai bulan" htmlFor="start"><Input id="start" name="start" type="month" required min={today.slice(0, 7)} defaultValue={today.slice(0, 7)} /></Field>
        <Field label="Sampai bulan" htmlFor="end" hint="Kosongkan bila seterusnya."><Input id="end" name="end" type="month" min={today.slice(0, 7)} /></Field></div>}
    <Rates amount={amount} vacant={vacant} onAmount={setAmount} onVacant={setVacant} />
  </FormDialog>
}

function EditType({ type, onClose }: { type: DuesType; onClose: () => void }) {
  const [archived, setArchived] = useState(type.archived)
  return <FormDialog title={`Ubah ${type.name}`} description="Tunggakan yang sudah ada tetap tercatat." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request(`${URL_TYPES}/${type.id}`, 'PUT', { name: data.get('name'), endMonth: data.get('end') || null, dueDate: data.get('due') || null, archived }); toast.success('Iuran disimpan.'); onClose() }}>
    <Field label="Nama" htmlFor="name"><Input id="name" name="name" required maxLength={60} defaultValue={type.name} /></Field>
    {type.kind === 'once'
      ? <Field label="Jatuh tempo" htmlFor="due"><Input id="due" name="due" type="date" required defaultValue={type.dueDate!} /></Field>
      : <Field label="Sampai bulan" htmlFor="end" hint="Bulan terakhir yang ditagih. Kosongkan bila seterusnya."><Input id="end" name="end" type="month" defaultValue={type.endMonth ?? ''} /></Field>}
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={archived} onCheckedChange={value => setArchived(value === true)} />Sembunyikan dari pilihan (arsip)</label>
  </FormDialog>
}

function NewRate({ type, current, onClose }: { type: DuesType; current: string; onClose: () => void }) {
  const last = type.rates.at(-1), once = type.kind === 'once'
  const [amount, setAmount] = useState<number | null>(last?.amount ?? null)
  const [vacant, setVacant] = useState<number | null>(last?.vacantAmount ?? 0)
  return <FormDialog title={`${once ? 'Ubah tarif' : 'Tarif baru'} ${type.name}`} description="Tagihan yang sudah lunas tetap lunas." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request(`${URL_TYPES}/${type.id}/rates`, 'POST', { from: data.get('from'), amount, vacantAmount: vacant }); toast.success('Tarif disimpan.'); onClose() }}>
    {!once && <Field label="Berlaku mulai" htmlFor="from"><Input id="from" name="from" type="month" required min={current} defaultValue={current > type.startMonth ? current : type.startMonth} /></Field>}
    <Rates amount={amount} vacant={vacant} onAmount={setAmount} onVacant={setVacant} />
  </FormDialog>
}

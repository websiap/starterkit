/** @jsxImportSource react */
import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { NumberInput } from '@/ui/NumberInput'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { STATE_LABEL, monthName, rupiah, shortMonth, type DuesType, type HouseDues } from '../contract'
import { Field, Line, Lines, Load, Money, Section } from './bits'
import { STATE_CLASS } from './Dues'
import { useMe } from './me'
import { PaymentForm, PaymentLines } from './pay'

type Exemption = HouseDues['exemptions'][number]
type Asking = { kind: 'pay' | 'billing' | 'exempt' } | { kind: 'edit' | 'delete'; row: Exemption }

/** What a house owes and has paid, on its page. */
export const HouseMoney = ({ house }: { house: number }) => <Load<HouseDues> url={`/api/bukuwarga/houses/${house}/dues`}>{dues => <View dues={dues} />}</Load>

function View({ dues }: { dues: HouseDues }) {
  const { can, today } = useMe()
  const [asking, setAsking] = useState<Asking | null>(null)
  const edit = can('dues'), close = () => setAsking(null), url = `/api/bukuwarga/houses/${dues.id}`
  return <>
    <Section title="Iuran" description={dues.arrears ? <>Tunggakan <Money value={dues.arrears} className="font-semibold text-destructive" /></> : 'Tidak ada tunggakan.'}
      actions={edit && <><Button size="sm" variant="outline" onClick={() => setAsking({ kind: 'billing' })}><Pencil />Atur tagihan</Button><Button size="sm" onClick={() => setAsking({ kind: 'pay' })}><Plus />Catat pembayaran</Button></>}>
      <div className="space-y-5">
        {dues.opening.amount > 0 && <p className="text-sm">Tunggakan awal <Money value={dues.opening.amount} />, sudah dibayar <Money value={dues.opening.paid} />.{dues.opening.note && ` ${dues.opening.note}`}</p>}
        {!dues.types.length && <p className="text-sm text-muted-foreground">Belum ada iuran untuk rumah ini.</p>}
        {dues.types.map(type => <div key={type.id} className="space-y-2">
          <h3 className="text-sm font-medium">{type.name}</h3>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">{type.cells.map(({ month, label, cell }) => <li key={month ?? ''} title={`${label}: ${STATE_LABEL[cell.state]}`} className={cn('rounded-md border px-2 py-1.5 text-center text-xs', STATE_CLASS[cell.state], !month && 'col-span-3')}>
            <div className="font-medium">{month ? shortMonth(month) : label}</div><div>{cell.state === 'sebagian' ? `Sisa ${rupiah(cell.left)}` : STATE_LABEL[cell.state]}</div>
          </li>)}</ul>
        </div>)}
      </div>
    </Section>
    <div className="grid gap-6 lg:grid-cols-2">
      <Section title="Pembayaran"><PaymentLines house={dues.id} /></Section>
      <Section title="Keringanan" description="Tarif khusus untuk rumah ini." actions={edit && <Button size="sm" variant="outline" onClick={() => setAsking({ kind: 'exempt' })}><Plus />Tambah</Button>}>
        <Lines count={dues.exemptions.length} empty="Tidak ada keringanan.">{dues.exemptions.map(row => <Line key={row.id} title={`${row.typeName}: ${row.amount ? rupiah(row.amount) : 'Bebas'}`} note={`${row.from === row.to ? monthName(row.from) : `${monthName(row.from)} ${row.to ? `sampai ${monthName(row.to)}` : 'seterusnya'}`} · ${row.reason}`}>
          {edit && <RowActions label={`Aksi untuk keringanan ${row.typeName}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setAsking({ kind: 'edit', row }) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setAsking({ kind: 'delete', row }) }]} />}
        </Line>)}</Lines>
      </Section>
    </div>
    {asking?.kind === 'pay' && <PaymentForm house={dues} onClose={close} />}
    {asking?.kind === 'billing' && <Billing dues={dues} url={`${url}/dues`} onClose={close} />}
    {(asking?.kind === 'exempt' || asking?.kind === 'edit') && <ExemptionForm row={asking.kind === 'edit' ? asking.row : undefined} url={`${url}/exemptions`} current={today.slice(0, 7)} onClose={close} />}
    <ConfirmDialog open={asking?.kind === 'delete'} onOpenChange={open => { if (!open) close() }} title="Hapus keringanan?" description="Bulan yang belum lunas kembali ke tarif biasa." confirmLabel="Hapus" destructive
      onConfirm={() => asking?.kind === 'delete' && request(`${url}/exemptions/${asking.row.id}`, 'DELETE')} />
  </>
}

function Billing({ dues, url, onClose }: { dues: HouseDues; url: string; onClose: () => void }) {
  const [opening, setOpening] = useState<number | null>(dues.opening.amount)
  return <FormDialog title={`Atur tagihan rumah ${dues.number}`} description="Tunggakan awal adalah utang sebelum memakai aplikasi ini." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request(url, 'PUT', { billedFrom: data.get('from'), opening: opening ?? 0, note: data.get('note') }); toast.success('Tagihan disimpan.'); onClose() }}>
    <Field label="Mulai ditagih" htmlFor="from" hint="Bulan sebelum ini tidak ditagih."><Input id="from" name="from" type="month" required defaultValue={dues.billedFrom} /></Field>
    <Field label="Tunggakan awal" htmlFor="opening"><NumberInput id="opening" prefix="Rp" value={opening} onChange={setOpening} /></Field>
    <Field label="Catatan" htmlFor="note"><Input id="note" name="note" maxLength={200} defaultValue={dues.opening.note} placeholder="Misalnya: Januari sampai Maret 2026" /></Field>
  </FormDialog>
}

function ExemptionForm({ row, url, current, onClose }: { row?: Exemption; url: string; current: string; onClose: () => void }) {
  const { data } = useQuery<{ items: DuesType[] }>({ queryKey: ['/api/bukuwarga/dues/types'] })
  const types = data?.items.filter(type => !type.archived || type.id === row?.typeId) ?? []
  const [chosen, setChosen] = useState(row?.typeId ?? 0)
  const [amount, setAmount] = useState<number | null>(row?.amount ?? 0)
  const type = types.find(item => item.id === chosen) ?? types[0]
  return <FormDialog title={row ? 'Ubah keringanan' : 'Tambah keringanan'} description="Bulan yang sudah lunas tidak berubah." submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!type} onClose={onClose}
    onSubmit={async form => { await request(row ? `${url}/${row.id}` : url, row ? 'PUT' : 'POST', { typeId: type!.id, from: form.get('from'), to: form.get('to') || null, amount, reason: form.get('reason') }); toast.success('Keringanan disimpan.'); onClose() }}>
    <Field label="Iuran" htmlFor="type"><NativeSelect id="type" value={type?.id ?? ''} onChange={e => setChosen(Number(e.target.value))}>{types.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</NativeSelect></Field>
    {type?.kind !== 'once' && <div className="grid grid-cols-2 items-start gap-4">
      <Field label="Mulai bulan" htmlFor="from"><Input id="from" name="from" type="month" required defaultValue={row?.from ?? current} /></Field>
      <Field label="Sampai bulan" htmlFor="to" hint="Kosongkan bila seterusnya."><Input id="to" name="to" type="month" defaultValue={row?.to ?? ''} /></Field>
    </div>}
    <Field label="Tarif khusus" htmlFor="special" hint="Isi 0 bila bebas iuran."><NumberInput id="special" prefix="Rp" required value={amount} onChange={setAmount} /></Field>
    <Field label="Alasan" htmlFor="why"><Input id="why" name="reason" required maxLength={200} defaultValue={row?.reason} /></Field>
  </FormDialog>
}

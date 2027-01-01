/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Ban, House, Printer, Send } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { ListPage } from '@/features/list/contract'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { METHOD_LABEL, fill, longDate, receiptMessage, rupiah, type HouseDues, type HouseRow, type Item, type LineInput, type Method, type PaymentRow } from '../contract'
import { ErrorBox, Field, Line, Lines, Load, Money, openWa } from './bits'
import { useMe } from './me'

// What the dues pages share: recording a payment, and what can be done with one.

export const receiptUrl = (token: string) => `${location.origin}/kuitansi/${token}`
const sendReceipt = (phone: string, row: Pick<PaymentRow, 'number' | 'houseNumber' | 'total' | 'token'>, community: string) => openWa(phone, receiptMessage(row, receiptUrl(row.token), community))

/** Asks for the reason a payment or a cash entry is voided. */
export function VoidDialog({ title, description, url, onClose }: { title: string; description: string; url: string; onClose: () => void }) {
  return <FormDialog title={title} description={description} submit="Batalkan" busyLabel="Membatalkan…" destructive onClose={onClose}
    onSubmit={async data => { await request(url, 'POST', { reason: String(data.get('reason')) }); toast.success('Sudah dibatalkan.'); onClose() }}>
    <Field label="Alasan" htmlFor="reason"><Input id="reason" name="reason" required maxLength={200} autoComplete="off" placeholder="Misalnya: salah rumah" /></Field>
  </FormDialog>
}

/** The ⋯ menu of a payment. */
export function PaymentActions({ row }: { row: PaymentRow }) {
  const { can, me } = useMe()
  const [voiding, setVoiding] = useState(false)
  return <>
    <RowActions label={`Aksi untuk ${row.number}`}
      actions={[
        { label: 'Buka kuitansi', icon: Printer, to: `/kuitansi/${row.token}`, external: true },
        { label: row.phone ? 'Kirim via WA' : 'Nomor WA belum diisi', icon: Send, hidden: row.phone === undefined, disabled: !row.phone, onSelect: () => sendReceipt(row.phone!, row, me!.community.name) },
        { label: 'Buka rumah', icon: House, hidden: row.phone === undefined, to: `/app/rumah/${row.houseId}` },
      ]}
      danger={[{ label: 'Batalkan pembayaran', icon: Ban, hidden: row.voided || !can('dues'), onSelect: () => setVoiding(true) }]} />
    {voiding && <VoidDialog title={`Batalkan ${row.number}?`} description={`${rupiah(row.total)} untuk rumah ${row.houseNumber}. Catatan kas ikut dibatalkan dan tagihannya terbuka lagi.`} url={`/api/bukuwarga/payments/${row.id}/void`} onClose={() => setVoiding(false)} />}
  </>
}

export const VoidedBadge = () => <Badge variant="destructive">Dibatalkan</Badge>

/** The newest payments of a house, or of one cell with `type` and `month`. */
export function PaymentLines({ house, cell }: { house: number; cell?: { typeId: number; month: string | null } }) {
  const url = `/api/bukuwarga/payments?house=${house}&size=100${cell ? `&type=${cell.typeId}&month=${cell.month ?? ''}` : ''}`
  return <Load<ListPage<PaymentRow>> url={url}>{({ items }) => <Lines count={items.length} empty="Belum ada pembayaran.">
    {items.map(row => <Line key={row.id} title={<span className="flex flex-wrap items-center gap-2">{longDate(row.date)}{row.voided && <VoidedBadge />}</span>} note={`${row.number} · ${METHOD_LABEL[row.method]} · ${row.summary}`}>
      <Money value={row.total} className={row.voided ? 'text-muted-foreground line-through' : ''} /><PaymentActions row={row} />
    </Line>)}
  </Lines>}</Load>
}

export const houseOption = (house: { id: number; number: string; headName: string }): ComboboxOption => ({ value: String(house.id), label: `${house.number} · ${house.headName}` })
/** Picks a house by typing its number or a name. */
export function HousePicker({ id, value, onChange }: { id: string; value: ComboboxOption | null; onChange: (option: ComboboxOption | null) => void }) {
  async function search(q: string) {
    // Inside a sheet or a dialog the starter's Combobox opens without focus in its search box: the sheet's focus trap takes it back.
    const list = document.getElementById(id)?.getAttribute('aria-controls')
    document.querySelector<HTMLInputElement>(`input[aria-controls="${list}"]`)?.focus()
    return (await request<ListPage<HouseRow>>(`/api/bukuwarga/houses?q=${encodeURIComponent(q)}`)).items.map(houseOption)
  }
  return <Combobox id={id} value={value} onChange={onChange} search={search} placeholder="Cari nomor atau nama…" />
}

export const keyOf = (item: Pick<Item, 'typeId' | 'month'>) => `${item.typeId}:${item.month}`

export type Split = Record<string, number | null>
export const splitLines = (items: Item[], split: Split): LineInput[] => items.flatMap(item => split[keyOf(item)] ? [{ typeId: item.typeId, month: item.month, amount: split[keyOf(item)]! }] : [])
/** What each open item gets, typed by hand. */
export const SplitList = ({ items, split, onChange }: { items: Item[]; split: Split; onChange: (split: Split) => void }) =>
  <ul className="divide-y rounded-md border">{items.map(item => <li key={keyOf(item)} className="grid grid-cols-[1fr_9rem] items-center gap-3 px-3 py-2 text-sm">
    <div className="min-w-0"><div className="break-words">{item.label}</div><div className="text-xs text-muted-foreground">Sisa {rupiah(item.left)}</div></div>
    <NumberInput aria-label={item.label} prefix="Rp" value={split[keyOf(item)] ?? null} onChange={value => onChange({ ...split, [keyOf(item)]: value })} />
  </li>)}</ul>

/** Records a payment. Mount it only while open. */
export function PaymentForm({ house, onClose }: { house?: { id: number; number: string; headName: string }; onClose: () => void }) {
  const { today, me } = useMe()
  const navigate = useNavigate()
  const [chosen, setChosen] = useState<ComboboxOption | null>(house ? houseOption(house) : null)
  const [amount, setAmount] = useState<number | null>(null)
  const [date, setDate] = useState(today)
  const [method, setMethod] = useState<Method>('tunai')
  const [note, setNote] = useState('')
  const [aheadType, setAheadType] = useState('')
  /** The split as typed, or null while the app makes it. */
  const [split, setSplit] = useState<Split | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: dues, error: loadError } = useQuery<HouseDues>({ queryKey: [`/api/bukuwarga/houses/${chosen?.value}/dues`], enabled: chosen !== null })

  const ahead = dues?.ahead.find(type => String(type.typeId) === aheadType) ?? dues?.ahead[0]
  const items = useMemo(() => [...dues?.payable ?? [], ...ahead?.items ?? [], ...dues?.later ?? []], [dues, ahead])
  const automatic = fill(amount ?? 0, items)
  const lines: LineInput[] = split ? splitLines(items, split) : automatic.lines
  const rest = (amount ?? 0) - lines.reduce((sum, line) => sum + line.amount, 0)
  const labels = new Map(items.map(item => [keyOf(item), item.label]))

  async function save() {
    if (!chosen || !dues) return setError('Pilih rumah.')
    setBusy(true); setError('')
    try {
      const saved = await request<{ id: number; number: string; token: string }>('/api/bukuwarga/payments', 'POST', { houseId: Number(chosen.value), date, method, total: amount ?? 0, note, lines })
      const { phone, number } = dues, total = amount ?? 0
      toast.success(`Pembayaran rumah ${number} tercatat.`, {
        description: `${saved.number}, ${rupiah(total)}`, duration: 10_000,
        action: phone ? { label: 'Kirim via WA', onClick: () => sendReceipt(phone, { number: saved.number, houseNumber: number, total, token: saved.token }, me!.community.name) } : { label: 'Lihat', onClick: () => void navigate('/app/iuran/pembayaran') },
      })
      onClose()
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title="Catat pembayaran" dirty={amount !== null || note !== '' || (!house && chosen !== null)} busy={busy} submitLabel="Simpan pembayaran" onSubmit={() => void save()}>
    <ErrorBox message={error || loadError?.message} />
    <Field label="Rumah" htmlFor="pay-house"><HousePicker id="pay-house" value={chosen} onChange={option => { setChosen(option); setSplit(null) }} /></Field>
    {dues && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span>{dues.arrears ? <>Tunggakan <Money value={dues.arrears} className="font-semibold" /></> : 'Tidak ada tunggakan.'}</span>
      {dues.arrears > 0 && <Button type="button" size="sm" variant="outline" onClick={() => { setAmount(dues.arrears); setSplit(null) }}>Bayar semua</Button>}
    </div>}
    <Field label="Jumlah diterima" htmlFor="pay-amount"><NumberInput id="pay-amount" prefix="Rp" required value={amount} onChange={setAmount} /></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label="Tanggal" htmlFor="pay-date"><Input id="pay-date" type="date" required max={today} value={date} onChange={e => setDate(e.target.value)} /></Field>
      <Field label="Cara bayar" htmlFor="pay-method"><NativeSelect id="pay-method" value={method} onChange={e => setMethod(e.target.value as Method)}><option value="tunai">Tunai</option><option value="transfer">Transfer</option></NativeSelect></Field>
    </div>
    {dues && dues.ahead.length > 1 && <Field label="Kelebihan masuk ke" htmlFor="pay-ahead" hint="Untuk uang yang lebih dari tunggakan (bayar di muka)."><NativeSelect id="pay-ahead" value={String(ahead?.typeId ?? '')} onChange={e => { setAheadType(e.target.value); setSplit(null) }}>{dues.ahead.map(type => <option key={type.typeId} value={type.typeId}>{type.name}</option>)}</NativeSelect></Field>}
    {dues && <fieldset className="space-y-2">
      <div className="flex items-center justify-between gap-2"><legend className="text-sm font-medium">Dipakai untuk</legend>
        <Button type="button" size="sm" variant="ghost" onClick={() => setSplit(split ? null : Object.fromEntries(automatic.lines.map(line => [keyOf(line), line.amount])))}>{split ? 'Bagi otomatis' : 'Ubah rincian'}</Button></div>
      {split
        ? <SplitList items={items} split={split} onChange={setSplit} />
        : lines.length ? <ul className="divide-y rounded-md border">{lines.map(line => <li key={keyOf(line)} className="flex justify-between gap-3 px-3 py-2 text-sm"><span>{labels.get(keyOf(line))}</span><Money value={line.amount} /></li>)}</ul>
        : <p className="text-sm text-muted-foreground">Isi jumlah. Uang dibagi ke tunggakan paling lama lebih dulu.</p>}
      {rest !== 0 && <p className="text-sm text-destructive" role="alert">{rest < 0 ? `Rincian lebih ${rupiah(-rest)} dari jumlah diterima.` : split ? `Masih ada ${rupiah(rest)} yang belum dibagi.` : `${rupiah(rest)} tidak punya tagihan. Bayar di muka paling jauh 12 bulan ke depan.`}</p>}
    </fieldset>}
    <Field label="Catatan" htmlFor="pay-note" hint="Boleh kosong. Tampil di kuitansi."><Input id="pay-note" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></Field>
  </FormSheet>
}

export const HouseLink = ({ id, number }: { id: number; number: string }) => {
  const { sees } = useMe()
  return sees('houses') ? <Link className="font-medium hover:text-primary hover:underline" to={`/app/rumah/${id}`}>{number}</Link> : <span className="font-medium">{number}</span>
}

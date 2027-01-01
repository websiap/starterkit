/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, PenLine, Plus, Printer, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { Textarea } from '@/ui/components/textarea'
import type { ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { FormSheet } from '@/ui/FormSheet'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { LETTER_LABEL, longDate, type HouseDetail, type LetterRow } from '../contract'
import { ErrorBox, Field, Line, Lines, Load, Section } from './bits'
import { useMe } from './me'
import { HouseLink, HousePicker } from './pay'
import { PHOTO_TYPES, photoUrl, sendPhoto } from './photo'

const URL_LETTERS = '/api/bukuwarga/letters', URL_SIGNATURE = '/api/bukuwarga/signature'
const FACETS = ['status']
const facets: Facet[] = [{ id: 'status', title: 'Status', options: Object.entries(LETTER_LABEL).map(([value, label]) => ({ value, label })) }]
const Status = ({ row }: { row: LetterRow }) => <Badge variant={row.status === 'ditolak' ? 'destructive' : row.status === 'diajukan' ? 'default' : 'secondary'}>{LETTER_LABEL[row.status]}</Badge>
const columns: Column<LetterRow>[] = [
  { id: 'at', header: 'Diajukan', sortable: true, cell: row => <span className="whitespace-nowrap">{longDate(row.at)}</span> },
  { id: 'name', header: 'Untuk', cell: row => <><span className="font-medium">{row.residentName}</span><div className="text-xs text-muted-foreground">Rumah <HouseLink id={row.houseId} number={row.houseNumber} /></div></> },
  { id: 'purpose', header: 'Keperluan', className: 'min-w-48 max-w-80 whitespace-normal', cell: row => <>{row.purpose}{row.details && <div className="text-xs text-muted-foreground sm:line-clamp-2">{row.details}</div>}</> },
  { id: 'status', header: 'Status', className: 'min-w-40 whitespace-normal', cell: row => <><Status row={row} />{(row.number || row.reason) && <div className="mt-1 text-xs text-muted-foreground">{row.number ?? row.reason}</div>}</> },
]

/** The ⋯ menu of a letter, with the questions it asks. */
function Actions({ row }: { row: LetterRow }) {
  const { can } = useMe()
  const [asking, setAsking] = useState<'approve' | 'reject' | null>(null)
  const open = row.status === 'diajukan' && can('decideLetters'), url = `${URL_LETTERS}/${row.id}`
  return <>
    <RowActions label={`Aksi untuk surat ${row.residentName}`} actions={[
      { label: 'Buka dan cetak', icon: Printer, hidden: row.status !== 'disetujui', to: `/cetak/surat/${row.id}`, external: true },
      { label: 'Setujui', icon: Check, hidden: !open, onSelect: () => setAsking('approve') },
    ]} danger={[{ label: 'Tolak', icon: X, hidden: !open, onSelect: () => setAsking('reject') }]} />
    <ConfirmDialog open={asking === 'approve'} onOpenChange={next => { if (!next) setAsking(null) }} title={`Setujui surat untuk ${row.residentName}?`} confirmLabel="Setujui"
      description={<>{`Keperluan: ${row.purpose}. `}{row.details && `Keterangan: ${row.details}. `}Surat mendapat nomor dan tidak bisa diubah lagi.</>}
      onConfirm={async () => { const { number } = await request<{ number: string }>(`${url}/approve`, 'POST', {}); toast.success(`Surat disetujui dengan nomor ${number}.`) }} />
    {asking === 'reject' && <FormDialog title={`Tolak surat untuk ${row.residentName}?`} description="Alasannya terlihat di halaman rumah warga." submit="Tolak" busyLabel="Menolak…" destructive onClose={() => setAsking(null)}
      onSubmit={async data => { await request(`${url}/reject`, 'POST', { reason: data.get('reason') }); toast.success('Surat ditolak.'); setAsking(null) }}>
      <Field label="Alasan" htmlFor="reason"><Input id="reason" name="reason" required maxLength={200} autoComplete="off" /></Field></FormDialog>}
  </>
}

export default function Letters() {
  const { can } = useMe()
  const table = useDataTable<LetterRow>({ endpoint: URL_LETTERS, facets: FACETS, defaultSort: '-at' })
  const [adding, setAdding] = useState(false)
  const [signing, setSigning] = useState(false)
  return <div className="space-y-6">
    <PageHeader title="Surat pengantar" description="Diajukan warga dari halaman rumahnya atau dibuat pengurus. Ketua atau admin yang menyetujui." actions={<>
      {can('decideLetters') && <Button variant="outline" onClick={() => setSigning(true)}><PenLine />Tanda tangan</Button>}
      {can('letters') && <Button onClick={() => setAdding(true)}><Plus />Buat surat</Button>}</>} />
    <DataTable mobileCards table={table} columns={columns} facets={facets} rowKey={row => row.id} searchPlaceholder="Cari nama, rumah, atau nomor surat…" empty="Belum ada surat." actions={row => <Actions row={row} />} />
    {adding && <LetterForm onClose={() => setAdding(false)} />}
    {signing && <Signature onClose={() => setSigning(false)} />}
  </div>
}

/** The letters of one house, on its page. */
export const HouseLetters = ({ house }: { house: number }) => <Load<ListPage<LetterRow>> url={`${URL_LETTERS}?house=${house}`}>{({ items }) => items.length === 0 ? null : <Section title="Surat pengantar">
  <Lines count={items.length} empty="">{items.map(row => <Line key={row.id} title={<span className="flex flex-wrap items-center gap-2">{row.purpose}<Status row={row} /></span>} note={[row.residentName, longDate(row.at), row.number ?? row.reason].filter(Boolean).join(' · ')}><Actions row={row} /></Line>)}</Lines></Section>}</Load>

function LetterForm({ onClose }: { onClose: () => void }) {
  const [house, setHouse] = useState<ComboboxOption | null>(null)
  const [other, setOther] = useState<string | null>(null)
  const [person, setPerson] = useState('')
  const [purpose, setPurpose] = useState('')
  const [details, setDetails] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data } = useQuery<HouseDetail>({ queryKey: [`/api/bukuwarga/houses/${house?.value}`], enabled: house !== null })
  const names = data ? [...new Set([data.headName, ...data.residents.map(row => row.name)])] : [], name = other ?? (person || names[0] || '')
  async function save() {
    if (!house) return setError('Pilih rumah.')
    setBusy(true); setError('')
    try { await request(URL_LETTERS, 'POST', { houseId: Number(house.value), residentName: name, purpose, details }); toast.success('Surat diajukan. Menunggu persetujuan ketua atau admin.'); onClose() }
    catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title="Buat surat pengantar" dirty={house !== null || purpose !== ''} busy={busy} submitLabel="Ajukan" onSubmit={() => void save()}>
    <ErrorBox message={error} />
    <Field label="Rumah" htmlFor="letter-house"><HousePicker id="letter-house" value={house} onChange={option => { setHouse(option); setPerson(''); setOther(null) }} /></Field>
    {data && <Field label="Untuk siapa" htmlFor="letter-person"><NativeSelect id="letter-person" value={other === null ? name : '*'} onChange={e => { if (e.target.value === '*') setOther(''); else { setOther(null); setPerson(e.target.value) } }}>{names.map(item => <option key={item} value={item}>{item}</option>)}<option value="*">Nama lain</option></NativeSelect></Field>}
    {other !== null && <Field label="Nama" htmlFor="letter-name"><Input id="letter-name" required maxLength={100} value={other} onChange={e => setOther(e.target.value)} /></Field>}
    <Field label="Keperluan" htmlFor="letter-purpose"><Input id="letter-purpose" required maxLength={200} value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="Misalnya: membuat KTP baru" /></Field>
    <Field label="Keterangan" htmlFor="letter-details" hint="Boleh kosong. NIK tidak perlu ditulis: surat menyediakan baris kosong untuknya."><Textarea id="letter-details" rows={4} maxLength={1000} value={details} onChange={e => setDetails(e.target.value)} /></Field>
  </FormSheet>
}

function Signature({ onClose }: { onClose: () => void }) {
  const { data } = useQuery<{ photo: number | null }>({ queryKey: [URL_SIGNATURE] })
  return <FormDialog title="Tanda tangan ketua" description="Dipakai pada surat yang disetujui mulai sekarang. Surat lama tidak berubah." submit="Simpan" busyLabel="Mengunggah…" onClose={onClose}
    onSubmit={async form => { await sendPhoto(URL_SIGNATURE, form.get('photo') as File); toast.success('Tanda tangan tersimpan.'); onClose() }}>
    {data?.photo
      ? <div className="space-y-2"><img src={photoUrl(data.photo)} alt="Tanda tangan sekarang" className="h-28 w-full rounded-md border bg-white object-contain" />
        <Button type="button" size="sm" variant="outline" onClick={() => void request(`${URL_SIGNATURE}/remove`, 'POST', {}).then(() => { toast.success('Tanda tangan dihapus.'); onClose() }, (error: Error) => toast.error(error.message))}>Hapus tanda tangan</Button></div>
      : <Alert><AlertDescription>Belum ada tanda tangan. Surat dicetak dengan ruang kosong untuk tanda tangan basah.</AlertDescription></Alert>}
    <Field label="Gambar tanda tangan" htmlFor="photo" hint="Foto tanda tangan di kertas putih, atau PNG dengan latar tembus."><Input id="photo" name="photo" type="file" accept={PHOTO_TYPES} required /></Field>
  </FormDialog>
}

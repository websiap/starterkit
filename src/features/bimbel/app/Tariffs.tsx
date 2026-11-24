/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { GRADES, LEVELS, MONTH_NAMES, gradeLabel, rupiah, type Level, type Tariff } from '../contract'
import { Field } from './fields'

const URL = '/api/bimbel/tariffs'
const monthLabel = (date: string) => `${MONTH_NAMES[Number(date.slice(5, 7))]} ${date.slice(0, 4)}`

function TariffDialog({ tariff, onClose }: { tariff?: Tariff; onClose: () => void }) {
  const [level, setLevel] = useState<Level>(tariff?.level ?? 'SD')
  const [min, setMin] = useState(String(tariff?.gradeMin ?? GRADES[tariff?.level ?? 'SD'][0]))
  const [max, setMax] = useState(String(tariff?.gradeMax ?? GRADES[tariff?.level ?? 'SD'][1]))
  const [amount, setAmount] = useState<number | null>(tariff?.amount ?? null)
  const [from, setFrom] = useState(tariff?.validFrom.slice(0, 7) ?? new Date().toISOString().slice(0, 7))
  const grades = (l: Level) => Array.from({ length: GRADES[l][1] - GRADES[l][0] + 1 }, (_, i) => GRADES[l][0] + i)
  const change = (next: Level) => { setLevel(next); setMin(String(GRADES[next][0])); setMax(String(GRADES[next][1])) }
  return (
    <FormDialog title={tariff ? 'Ubah tarif' : 'Tarif baru'} description="Tarif yang sudah dipakai tagihan tidak bisa diubah. Untuk mengganti harga, tambahkan tarif baru dengan bulan berlaku yang lebih baru."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!amount} onClose={onClose}
      onSubmit={async () => {
        const body = { level, gradeMin: Number(min), gradeMax: Number(max), amount, validFrom: `${from}-01` }
        if (tariff) await request(`${URL}/${tariff.id}`, 'PUT', body); else await request(URL, 'POST', body)
        toast.success('Tarif disimpan.'); onClose()
      }}>
      <Field label="Jenjang" htmlFor="tf-level">
        <Select value={level} onValueChange={(v) => change(v as Level)}>
          <SelectTrigger id="tf-level" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{LEVELS.map(l => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Dari kelas" htmlFor="tf-min"><Select value={min} onValueChange={setMin}><SelectTrigger id="tf-min" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{grades(level).map(g => <SelectItem key={g} value={String(g)}>{gradeLabel(g)}</SelectItem>)}</SelectContent></Select></Field>
        <Field label="Sampai kelas" htmlFor="tf-max"><Select value={max} onValueChange={setMax}><SelectTrigger id="tf-max" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{grades(level).map(g => <SelectItem key={g} value={String(g)}>{gradeLabel(g)}</SelectItem>)}</SelectContent></Select></Field>
      </div>
      <Field label="SPP per bulan" htmlFor="tf-amount"><NumberInput id="tf-amount" prefix="Rp" value={amount} onChange={setAmount} min={1} /></Field>
      <Field label="Berlaku mulai" htmlFor="tf-from"><Input id="tf-from" type="month" value={from} onChange={e => setFrom(e.target.value)} required /></Field>
    </FormDialog>
  )
}

/** The tariff matrix: rows per level, newest first. Central admin only. */
export function Tariffs() {
  const query = useQuery<{ items: Tariff[]; missingLevels: Level[] }>({ queryKey: [URL] })
  const [dialog, setDialog] = useState<{ tariff?: Tariff } | null>(null)
  const [removing, setRemoving] = useState<Tariff | null>(null)
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const items = query.data?.items ?? []
  return (
    <div className="space-y-4">
      {(query.data?.missingLevels.length ?? 0) > 0 && (
        <Alert><AlertTriangle className="size-4" /><AlertDescription>Belum ada tarif untuk jenjang {query.data!.missingLevels.join(', ')}. Siswa jenjang itu belum akan mendapat tagihan.</AlertDescription></Alert>
      )}
      <div className="flex justify-end"><Button onClick={() => setDialog({})}><Plus />Tarif baru</Button></div>
      {items.length === 0 ? <EmptyState title="Belum ada tarif" description="Isi tarif SPP per jenjang dan rentang kelas supaya tagihan bisa dibuat." action={<Button onClick={() => setDialog({})}><Plus />Tarif baru</Button>} /> : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Jenjang</TableHead><TableHead>Kelas</TableHead><TableHead className="text-right">SPP / bulan</TableHead><TableHead>Berlaku mulai</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
            <TableBody>
              {items.map(item => (
                <TableRow key={item.id}>
                  <TableCell><Badge variant="outline">{item.level}</Badge></TableCell>
                  <TableCell>{item.gradeMin === item.gradeMax ? gradeLabel(item.gradeMin) : `${gradeLabel(item.gradeMin)}–${item.gradeMax}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupiah(item.amount)}</TableCell>
                  <TableCell>{monthLabel(item.validFrom)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" aria-label="Ubah tarif" onClick={() => setDialog({ tariff: item })} disabled={item.used} title={item.used ? 'Sudah dipakai tagihan' : undefined}><Pencil /></Button>
                    <Button variant="ghost" size="icon" aria-label="Hapus tarif" onClick={() => setRemoving(item)} disabled={item.used}><Trash2 /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {dialog && <TariffDialog tariff={dialog.tariff} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title="Hapus tarif ini?" description="Tarif yang belum dipakai tagihan bisa dihapus."
        onConfirm={async () => { await request(`${URL}/${removing!.id}`, 'DELETE'); toast.success('Tarif dihapus.') }} />
    </div>
  )
}

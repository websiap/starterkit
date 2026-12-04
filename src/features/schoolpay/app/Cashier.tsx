/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Loader2, PiggyBank, ShoppingCart, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { isStaff, METHOD_KIND_LABEL, rupiah, type CashierStudent, type OpenLine, type PaymentMethod, type Receipt, type Student } from '../contract'
import { Field } from './fields'
import { LineBadge, Money } from './labels'
import { MissingInvoices } from './MissingInvoices'
import { useMe } from './me'
import { SavingsPanel } from './Savings'

export async function searchStudents(query: string): Promise<ComboboxOption[]> {
  const page = await request<ListPage<Student>>(`/api/schoolpay/students?size=10&q=${encodeURIComponent(query)}`)
  return page.items.map(student => ({ value: String(student.id), label: student.name, hint: student.nis, description: student.className ?? 'tanpa kelas' }))
}

/** The search string with some keys set (a string) or removed (null), the others kept. */
function withParams(current: URLSearchParams, changes: Record<string, string | null>): URLSearchParams {
  const next = new URLSearchParams(current)
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key)
    else next.set(key, value)
  }
  return next
}

/** The amount in the cart for a line; an overpaid line holds the credit as a positive number and is sent negative. */
type Cart = Record<number, number | null>

function LineRow({ line, amount, canCredit, onToggle, onAmount }: { line: OpenLine; amount: number | null | undefined; canCredit: boolean; onToggle: (on: boolean) => void; onAmount: (value: number | null) => void }) {
  const credit = line.remaining < 0
  const limit = Math.abs(line.remaining)
  const inCart = amount !== undefined
  const disabled = credit && !canCredit
  return (
    <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 py-2 sm:grid-cols-[auto_1fr_11rem]">
      <Checkbox className="mt-1" checked={inCart} disabled={disabled} onCheckedChange={(checked) => onToggle(checked === true)} aria-label={`${line.typeName} ${line.label}`} />
      <div className="min-w-0">
        <div className="text-sm font-medium">{line.label}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {credit ? <LineBadge state="lebih" remaining={line.remaining} /> : <>sisa <Money value={line.remaining} /><LineBadge state={line.state} /></>}
        </div>
        {disabled && <div className="text-xs text-muted-foreground">Lebih bayar hanya dipakai oleh bendahara.</div>}
      </div>
      {inCart && (
        <div className="col-start-2 sm:col-start-3">
          <NumberInput prefix={credit ? '−Rp' : 'Rp'} value={amount} min={1} max={limit} onChange={onAmount} aria-label={`Jumlah ${line.typeName} ${line.label}`} />
        </div>
      )}
    </div>
  )
}

/**
 * The cashier (SPEC 6.1, 6.2, 6.4, 8): pick a student, then either pay open lines (the cart, the method, save, the receipt)
 * or, in the Tabungan mode (`?mode=tabungan`), deposit and withdraw savings. The student stays picked across the two.
 */
export default function Cashier() {
  const { me } = useMe()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const studentId = params.get('siswa')
  const mode = params.get('mode') === 'tabungan' ? 'tabungan' : 'pembayaran'
  const [picked, setPicked] = useState<ComboboxOption | null>(null)
  const [cart, setCart] = useState<Cart>({})
  const [methodId, setMethodId] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const data = useQuery<CashierStudent>({ queryKey: [`/api/schoolpay/cashier/${studentId}`], enabled: !!studentId && isStaff(me?.role) })
  const methods = useQuery<{ items: PaymentMethod[] }>({ queryKey: ['/api/schoolpay/methods'], enabled: isStaff(me?.role) })
  const admin = me?.role === 'bendahara'

  const lines = data.data?.lines ?? []
  const byId = useMemo(() => new Map(lines.map(line => [line.id, line])), [lines])
  const items = Object.entries(cart).map(([id, amount]) => {
    const line = byId.get(Number(id))
    return { lineId: Number(id), amount: amount === null || !line ? null : line.remaining < 0 ? -amount : amount }
  })
  const valid = items.length > 0 && items.every(item => item.amount !== null)
  const total = items.reduce((sum, item) => sum + (item.amount ?? 0), 0)
  const savings = data.data?.savings ?? 0

  // The methods that fit the cart's net total (SPEC 6.4); the server checks the same.
  const usable = items.length === 0 ? [] : (methods.data?.items ?? []).filter(method => method.active && (
    total === 0 ? method.kind === 'offset'
      : method.kind === 'offset' ? false
        : method.kind === 'savings' ? total < 0 || savings >= total
          : true))
  const method = usable.find(m => String(m.id) === methodId) ?? (usable.length === 1 ? usable[0] : undefined)

  function pick(option: ComboboxOption | null) {
    setPicked(option)
    setCart({}); setMethodId(''); setNote('')
    setParams(current => withParams(current, { siswa: option?.value ?? null }), { replace: true })
  }

  function switchMode(next: string) {
    setCart({}); setMethodId(''); setNote('')
    setParams(current => withParams(current, { mode: next === 'tabungan' ? 'tabungan' : null }))
  }

  async function save() {
    if (!data.data || !method || !valid) return
    setBusy(true)
    try {
      const receipt = await request<Receipt>('/api/schoolpay/payments', 'POST', { studentId: data.data.student.id, methodId: method.id, date: admin && date ? date : null, note, lines: items })
      toast.success(`Tersimpan: ${receipt.number}`)
      navigate(`/app/kuitansi/${receipt.id}`)
    } catch (error) {
      toast.error((error as Error).message)
    } finally { setBusy(false) }
  }

  const student = data.data?.student
  const value = picked ?? (student ? { value: String(student.id), label: student.name, hint: student.nis } : null)
  const groups = new Map<number, OpenLine[]>()
  for (const line of lines) groups.set(line.invoiceId, [...(groups.get(line.invoiceId) ?? []), line])
  const meaning = total > 0 ? (method?.kind === 'savings' ? 'Diambil dari tabungan siswa.' : 'Diterima dari wali.')
    : total === 0 ? 'Lebih bayar dipindahkan ke tagihan lain; tidak ada uang yang berpindah.'
      : method?.kind === 'savings' ? 'Sisa lebih bayar disetor ke tabungan siswa.' : 'Dikembalikan ke wali.'

  return (
    <div className="space-y-6">
      <PageHeader title="Kasir" description={mode === 'tabungan' ? 'Setoran dan penarikan tabungan siswa. Penarikan tidak boleh melebihi saldo; koreksi dilakukan dengan membatalkan.' : 'Pilih siswa, centang tagihan yang dibayar, lalu simpan untuk mencetak kuitansi.'} />
      <Field label="Siswa" htmlFor="cashier-student" className="max-w-xl">
        <Combobox id="cashier-student" value={value} onChange={pick} search={searchStudents} placeholder="Cari nama atau NIS…" clearable />
      </Field>
      <Tabs value={mode} onValueChange={switchMode}>
        <TabsList>
          <TabsTrigger value="pembayaran">Pembayaran</TabsTrigger>
          <TabsTrigger value="tabungan">Tabungan</TabsTrigger>
        </TabsList>
      </Tabs>
      {mode === 'tabungan' ? (studentId
        ? <SavingsPanel key={studentId} studentId={Number(studentId)} named />
        : <EmptyState icon={PiggyBank} title="Belum ada siswa dipilih" description="Ketik nama atau NIS siswa untuk membuka tabungannya." />)
        : !studentId ? <EmptyState icon={ShoppingCart} title="Belum ada siswa dipilih" description="Ketik nama atau NIS siswa untuk melihat tagihannya." />
          : data.isLoading ? <Skeleton className="h-60 w-full" />
          : !data.data ? <EmptyState title="Siswa tidak ditemukan" description={data.error?.message} />
            : (
              <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
                <section className="space-y-3">
                  <p className="text-sm text-muted-foreground">{student!.className ?? 'Tanpa kelas'} · Tabungan <Money value={savings} className="font-medium text-foreground" /></p>
                  <MissingInvoices studentId={student!.id} studentName={student!.name} missing={data.data.missing} admin={admin} />
                  {lines.length === 0 ? (data.data.missing.length > 0 ? null : student!.classId === null
                    ? <EmptyState title="Belum bisa ditagih" description="Siswa ini belum punya kelas di tahun ajaran aktif. Atur kelasnya di halaman Siswa." />
                    : <EmptyState title="Tidak ada tagihan terbuka" description="Semua tagihan siswa ini sudah lunas." />)
                    : [...groups.values()].map(group => (
                      <Card key={group[0]!.invoiceId}>
                        <CardHeader className="pb-0"><CardTitle className="text-base">{group[0]!.typeName} <span className="font-normal text-muted-foreground">{group[0]!.yearName}</span></CardTitle></CardHeader>
                        <CardContent className="divide-y">
                          {group.map(line => (
                            <LineRow key={line.id} line={line} amount={cart[line.id]} canCredit={admin}
                              onToggle={(on) => setCart(current => { const next = { ...current }; if (on) next[line.id] = Math.abs(line.remaining); else delete next[line.id]; return next })}
                              onAmount={(amount) => setCart(current => ({ ...current, [line.id]: amount }))} />
                          ))}
                        </CardContent>
                      </Card>
                    ))}
                </section>
                <Card className="h-fit lg:sticky lg:top-4">
                  <CardHeader><CardTitle className="text-base">Pembayaran</CardTitle></CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <p className="text-sm text-muted-foreground">{total < 0 ? 'Total dikembalikan' : 'Total'}</p>
                      <p className="text-3xl font-semibold tabular-nums">{rupiah(Math.abs(total))}</p>
                      {items.length > 0 && <p className="text-xs text-muted-foreground">{items.length} baris · {meaning}</p>}
                    </div>
                    <Field label="Metode" htmlFor="cashier-method">
                      <Select value={method ? String(method.id) : ''} onValueChange={setMethodId} disabled={items.length === 0}>
                        <SelectTrigger id="cashier-method" className="w-full"><SelectValue placeholder="Pilih metode" /></SelectTrigger>
                        <SelectContent>{usable.map(m => <SelectItem key={m.id} value={String(m.id)}>{m.name}{m.kind === 'savings' ? ` (saldo ${rupiah(savings)})` : m.name === METHOD_KIND_LABEL[m.kind] ? '' : ` · ${METHOD_KIND_LABEL[m.kind]}`}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    {admin && <Field label="Tanggal" htmlFor="cashier-date" hint="Kosong: hari ini."><Input id="cashier-date" type="date" value={date} max={me?.today} onChange={(event) => setDate(event.target.value)} /></Field>}
                    <Field label="Catatan" htmlFor="cashier-note"><Input id="cashier-note" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} autoComplete="off" /></Field>
                    <Button className="w-full" disabled={!valid || !method || busy} onClick={() => void save()}>
                      {busy ? <Loader2 className="animate-spin" /> : <Wallet />}{busy ? 'Menyimpan…' : 'Simpan & cetak kuitansi'}
                    </Button>
                  </CardContent>
                </Card>
              </div>
            )}
    </div>
  )
}

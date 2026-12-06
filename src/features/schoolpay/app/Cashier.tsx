/** @jsxImportSource react */
import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, ListChecks, Loader2, PiggyBank, Receipt, ShoppingCart, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { isStaff, lineIsDue, METHOD_KIND_LABEL, rupiah, STUDENT_STATUS_LABEL, type CashierStudent, type InvoiceLine, type OpenLine, type PaymentMethod, type Receipt as ReceiptData, type Student, type StudentInvoices } from '../contract'
import { Field } from './fields'
import { LineBadge, Money } from './labels'
import { LinePayments } from './LinePayments'
import { MissingInvoices } from './MissingInvoices'
import { useMe } from './me'
import { SavingsPanel } from './Savings'

export async function searchStudents(query: string): Promise<ComboboxOption[]> {
  const page = await request<ListPage<Student>>(`/api/schoolpay/students?size=10&semua=1&q=${encodeURIComponent(query)}`)
  return page.items.map(student => ({ value: String(student.id), label: student.name, hint: student.nis, description: studentHint(student) }))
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

/** The amount in the cart for each line with something left to pay (positive, at most what is left). */
type Cart = Record<number, number | null>

function LineRow({ line, due, amount, onToggle, onAmount }: { line: OpenLine; due: boolean; amount: number | null | undefined; onToggle: (on: boolean) => void; onAmount: (value: number | null) => void }) {
  const inCart = amount !== undefined
  return (
    <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-2 py-2 sm:grid-cols-[auto_1fr_11rem]">
      <Checkbox className="mt-1" checked={inCart} onCheckedChange={(checked) => onToggle(checked === true)} aria-label={`${line.typeName} ${line.label}`} />
      <div className="min-w-0">
        <div className="text-sm font-medium">{line.label}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          sisa <Money value={line.remaining} />
          {line.state === 'belum' && !due ? <Badge variant="outline" className="whitespace-nowrap font-normal">Belum jatuh tempo</Badge> : <LineBadge state={line.state} />}
        </div>
      </div>
      {inCart && (
        <div className="col-start-2 sm:col-start-3">
          <NumberInput prefix="Rp" value={amount} min={1} max={line.remaining} onChange={onAmount} aria-label={`Jumlah ${line.typeName} ${line.label}`} />
        </div>
      )}
    </div>
  )
}

/**
 * The settled lines (paid in full or overpaid) of the student's invoices, folded away under the open ones. Loaded only
 * when opened; each line opens the payments that paid it, to find or reprint a receipt.
 */
function SettledLines({ studentId }: { studentId: number }) {
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<{ line: InvoiceLine; typeName: string } | null>(null)
  const query = useQuery<StudentInvoices>({ queryKey: [`/api/schoolpay/students/${studentId}/invoices`], enabled: open })
  const invoices = (query.data?.invoices ?? []).filter(invoice => !invoice.cancelled)
    .map(invoice => ({ invoice, lines: invoice.lines.filter(line => line.remaining <= 0) }))
    .filter(group => group.lines.length > 0)
  return (
    <section className="space-y-3">
      <Button variant="ghost" size="sm" className="-ml-2" aria-expanded={open} aria-controls="cashier-settled" onClick={() => setOpen(current => !current)}>
        <ChevronDown className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />{open ? 'Sembunyikan yang sudah lunas' : 'Tampilkan yang sudah lunas'}
      </Button>
      {open && (
        <div id="cashier-settled" className="space-y-3">
          {query.isLoading ? <Skeleton className="h-24 w-full" />
            : query.error ? <EmptyState title="Tagihan lunas tidak bisa dibuka" description={query.error.message} />
              : invoices.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada tagihan yang lunas.</p>
                : invoices.map(({ invoice, lines }) => (
                  <Card key={invoice.id}>
                    <CardHeader className="pb-0"><CardTitle className="text-base">{invoice.typeName} <span className="font-normal text-muted-foreground">{invoice.yearName}</span></CardTitle></CardHeader>
                    <CardContent className="divide-y">
                      {lines.map(line => (
                        <div key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium">{line.label}</div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">dibayar <Money value={line.paid} /><LineBadge state={line.state} remaining={line.remaining} /></div>
                          </div>
                          {line.paid !== 0 && <Button variant="ghost" size="sm" className="h-7 px-2" aria-label={`Lihat pembayaran ${invoice.typeName} ${line.label}`} onClick={() => setHistory({ line, typeName: invoice.typeName })}><Receipt />Pembayaran</Button>}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
        </div>
      )}
      {history && <LinePayments line={history.line} typeName={history.typeName} onClose={() => setHistory(null)} />}
    </section>
  )
}

/** Takes `amount` of credit from the overpaid lines in order, as negative cart items (SPEC 6.4). */
function creditItems(credits: OpenLine[], amount: number): { lineId: number; amount: number }[] {
  const items = []
  let left = amount
  for (const line of credits) {
    if (left <= 0) break
    const take = Math.min(left, -line.remaining)
    items.push({ lineId: line.id, amount: -take })
    left -= take
  }
  return items
}

/**
 * The cashier (SPEC 6.1, 6.2, 6.4, 8): pick a student, then either pay open lines (the cart, the method, save, the receipt)
 * or, in the Tabungan mode (`?mode=tabungan`), deposit and withdraw savings. The student stays picked across the two.
 */
/** The class, and for a graduate or a leaver their status and the year of their last class (found by a search over all years). */
const studentHint = (student: Student) => student.status === 'aktif'
  ? student.className ?? 'tanpa kelas'
  : `${STUDENT_STATUS_LABEL[student.status]}${student.className ? ` · ${student.className} ${student.classYear ?? ''}`.trimEnd() : ''}`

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
  const [useCredit, setUseCredit] = useState(false)
  const [creditAmount, setCreditAmount] = useState<number | null>(null)
  const summary = useRef<HTMLDivElement>(null)
  const data = useQuery<CashierStudent>({ queryKey: [`/api/schoolpay/cashier/${studentId}`], enabled: !!studentId && isStaff(me?.role) })
  const methods = useQuery<{ items: PaymentMethod[] }>({ queryKey: ['/api/schoolpay/methods'], enabled: isStaff(me?.role) })
  const admin = me?.role === 'bendahara'

  const all = data.data?.lines ?? []
  const lines = useMemo(() => all.filter(line => line.remaining > 0), [all])
  // Overpaid lines are not ticked one by one: the bendahara uses their total with one switch (SPEC 6.4).
  const credits = useMemo(() => all.filter(line => line.remaining < 0), [all])
  const available = credits.reduce((sum, line) => sum - line.remaining, 0)
  const paid = Object.entries(cart).map(([id, amount]) => ({ lineId: Number(id), amount }))
  const payable = paid.reduce((sum, item) => sum + (item.amount ?? 0), 0)
  const credit = admin && useCredit ? Math.min(creditAmount ?? 0, available) : 0
  const items = [...paid, ...creditItems(credits, credit)]
  const valid = items.length > 0 && paid.every(item => item.amount !== null) && (!useCredit || credit > 0)
  const total = payable - credit
  const savings = data.data?.savings ?? 0
  const today = me?.today ?? ''
  const due = lines.filter(line => lineIsDue(line, today))

  // The methods that fit the cart's net total (SPEC 6.4); the server checks the same.
  const usable = items.length === 0 ? [] : (methods.data?.items ?? []).filter(method => method.active && (
    total === 0 ? method.kind === 'offset'
      : method.kind === 'offset' ? false
        : method.kind === 'savings' ? total < 0 || savings >= total
          : true))
  const method = usable.find(m => String(m.id) === methodId) ?? (usable.length === 1 ? usable[0] : undefined)

  function pick(option: ComboboxOption | null) {
    setPicked(option)
    setCart({}); setMethodId(''); setNote(''); setUseCredit(false); setCreditAmount(null)
    setParams(current => withParams(current, { siswa: option?.value ?? null }), { replace: true })
  }

  function switchMode(next: string) {
    setCart({}); setMethodId(''); setNote(''); setUseCredit(false); setCreditAmount(null)
    setParams(current => withParams(current, { mode: next === 'tabungan' ? 'tabungan' : null }))
  }

  async function save() {
    if (!data.data || !method || !valid) return
    setBusy(true)
    try {
      const receipt = await request<ReceiptData>('/api/schoolpay/payments', 'POST', { studentId: data.data.student.id, methodId: method.id, date: admin && date && date !== me?.today ? date : null, note, lines: items })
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
  const meaning = total > 0 ? (method?.kind === 'savings' ? 'Diambil dari tabungan siswa.' : credit > 0 ? `Lebih bayar ${rupiah(credit)} dipakai; sisanya diterima dari wali.` : 'Diterima dari wali.')
    : total === 0 ? 'Lebih bayar menutup tagihan yang dicentang; tidak ada uang yang berpindah.'
      : method?.kind === 'savings' ? 'Lebih bayar disetor ke tabungan siswa.' : 'Lebih bayar dikembalikan ke wali.'
  const toggleCredit = (on: boolean) => { setUseCredit(on); setCreditAmount(on ? (payable > 0 ? Math.min(available, payable) : available) : null); setMethodId('') }

  return (
    <div className={cn('space-y-6', items.length > 0 && 'pb-20 lg:pb-0')}>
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
                  {lines.length === 0 ? (data.data.missing.length > 0 ? null : student!.classId === null && credits.length === 0
                    ? <EmptyState title="Belum bisa ditagih" description="Siswa ini belum punya kelas di tahun ajaran aktif. Atur kelasnya di halaman Siswa." />
                    : <EmptyState title="Tidak ada tagihan terbuka" description={credits.length > 0 ? `Semua tagihan sudah lunas. Lebih bayar ${rupiah(available)} bisa dikembalikan atau disetor ke tabungan dari ringkasan pembayaran.` : 'Semua tagihan siswa ini sudah lunas.'} />)
                    : <>
                      {due.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm">{due.length} baris jatuh tempo, sisa <Money value={due.reduce((sum, line) => sum + line.remaining, 0)} className="font-medium" /></p>
                          <Button variant="outline" size="sm" onClick={() => setCart(current => ({ ...current, ...Object.fromEntries(due.map(line => [line.id, line.remaining])) }))}><ListChecks />Centang yang jatuh tempo</Button>
                        </div>
                      )}
                      {[...groups.values()].map(group => (
                        <Card key={group[0]!.invoiceId}>
                          <CardHeader className="pb-0"><CardTitle className="text-base">{group[0]!.typeName} <span className="font-normal text-muted-foreground">{group[0]!.yearName}</span></CardTitle></CardHeader>
                          <CardContent className="divide-y">
                            {group.map(line => (
                              <LineRow key={line.id} line={line} due={lineIsDue(line, today)} amount={cart[line.id]}
                                onToggle={(on) => setCart(current => { const next = { ...current }; if (on) next[line.id] = line.remaining; else delete next[line.id]; return next })}
                                onAmount={(amount) => setCart(current => ({ ...current, [line.id]: amount }))} />
                            ))}
                          </CardContent>
                        </Card>
                      ))}
                    </>}
                  <SettledLines key={student!.id} studentId={student!.id} />
                </section>
                <Card ref={summary} className="h-fit scroll-mt-4 lg:sticky lg:top-4">
                  <CardHeader><CardTitle className="text-base">Pembayaran</CardTitle></CardHeader>
                  <CardContent className="space-y-4">
                    {available > 0 && (admin ? (
                      <div className="space-y-2 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm dark:border-sky-900 dark:bg-sky-950">
                        <label className="flex items-center justify-between gap-3"><span>Pakai lebih bayar <span className="whitespace-nowrap">({rupiah(available)})</span></span><Switch checked={useCredit} onCheckedChange={toggleCredit} /></label>
                        {useCredit && <NumberInput prefix="Rp" value={creditAmount} min={1} max={available} onChange={(value) => { setCreditAmount(value); setMethodId('') }} aria-label="Lebih bayar yang dipakai" />}
                        <p className="text-xs text-muted-foreground">{useCredit ? 'Mengurangi total. Bila lebih besar dari yang dicentang, sisanya dikembalikan atau disetor ke tabungan.' : 'Dari perubahan tarif atau beasiswa. Pakai untuk menutup tagihan lain, kembalikan, atau setor ke tabungan.'}</p>
                      </div>
                    ) : <p className="rounded-md border p-3 text-xs text-muted-foreground">Siswa ini punya lebih bayar {rupiah(available)}. Hanya bendahara yang bisa memakainya.</p>)}
                    <div>
                      <p className="text-sm text-muted-foreground">{total < 0 ? 'Total dikembalikan' : 'Total'}</p>
                      <p className="text-3xl font-semibold tabular-nums">{rupiah(Math.abs(total))}</p>
                      {items.length > 0 && <p className="text-xs text-muted-foreground">{paid.length > 0 ? `${paid.length} baris · ` : ''}{meaning}</p>}
                    </div>
                    <Field label="Metode" htmlFor="cashier-method">
                      <Select value={method ? String(method.id) : ''} onValueChange={setMethodId} disabled={items.length === 0}>
                        <SelectTrigger id="cashier-method" className="w-full"><SelectValue placeholder="Pilih metode" /></SelectTrigger>
                        <SelectContent>{usable.map(m => <SelectItem key={m.id} value={String(m.id)}>{m.name}{m.kind === 'savings' ? ` (saldo ${rupiah(savings)})` : m.name === METHOD_KIND_LABEL[m.kind] ? '' : ` · ${METHOD_KIND_LABEL[m.kind]}`}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    {admin && <Field label="Tanggal" htmlFor="cashier-date" hint="Ganti hanya untuk mencatat pembayaran hari sebelumnya."><Input id="cashier-date" type="date" value={date || me?.today || ''} max={me?.today} onChange={(event) => setDate(event.target.value)} /></Field>}
                    <Field label="Catatan" htmlFor="cashier-note"><Input id="cashier-note" value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} autoComplete="off" /></Field>
                    <Button className="w-full" disabled={!valid || !method || busy} onClick={() => void save()}>
                      {busy ? <Loader2 className="animate-spin" /> : <Wallet />}{busy ? 'Menyimpan…' : 'Simpan & cetak kuitansi'}
                    </Button>
                    {!busy && (!valid || !method) && <p className="text-center text-xs text-muted-foreground">{items.length === 0 ? 'Centang tagihan yang dibayar dulu.' : !method ? 'Pilih metode pembayaran dulu.' : 'Periksa jumlah yang dibayar.'}</p>}
                  </CardContent>
                </Card>
                {items.length > 0 && (
                  <div className="fixed inset-x-0 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] z-20 flex md:bottom-0 items-center justify-between gap-3 border-t bg-background/95 p-3 backdrop-blur lg:hidden">
                    <div><p className="text-xs text-muted-foreground">{total < 0 ? 'Dikembalikan' : 'Total'}{paid.length > 0 ? ` · ${paid.length} baris` : ''}</p><p className="text-lg font-semibold tabular-nums">{rupiah(Math.abs(total))}</p></div>
                    <Button onClick={() => summary.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><Wallet />Lanjut bayar</Button>
                  </div>
                )}
              </div>
            )}
    </div>
  )
}

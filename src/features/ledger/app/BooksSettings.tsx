/** @jsxImportSource react */
import { useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import { MONTHS, TIMEZONES, type BooksState, type BooksUpdate } from '../contract'
import { Field, useBooksState } from './ui'

/** /admin/books: the books' base currency, start date, fiscal year, and time zone. */
export default function BooksSettings() {
  const { data, isPending, error, refetch } = useBooksState()
  if (isPending) return <Skeleton className="h-80 w-full max-w-xl" />
  if (error || !data?.books) return <EmptyState title="Pembukuan belum siap." description={error?.message ?? 'Selesaikan penyiapan di Beranda.'} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  return <BooksForm key={JSON.stringify(data.books)} state={data} />
}

function BooksForm({ state }: { state: BooksState }) {
  const books = state.books!
  const initial: BooksUpdate = { baseCurrency: books.base_currency, booksStartDate: books.books_start_date, fiscalStartMonth: books.fiscal_start_month, timezone: books.timezone }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof BooksUpdate | 'form', string>>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const locked = state.inUse ? 'Tidak bisa diganti karena sudah ada transaksi.' : undefined

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request('/api/admin/ledger/books', 'PUT', form)
      toast.success('Pengaturan pembukuan disimpan.')
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof BooksUpdate }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Pembukuan" description="Mata uang dasar, periode, dan zona waktu pembukuan." />
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Dasar pembukuan</CardTitle>
        <CardDescription>Mata uang dasar dan tanggal mulai hanya bisa diganti sebelum ada transaksi atau draf jurnal.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="books-currency" label="Mata uang dasar" error={errors.baseCurrency} hint={locked}>
              <Select value={form.baseCurrency} disabled={state.inUse} onValueChange={(baseCurrency) => setForm({ ...form, baseCurrency })}>
                <SelectTrigger id="books-currency" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{state.currencies.map((currency) => <SelectItem key={currency.code} value={currency.code}>{currency.code} · {currency.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="books-start" label="Mulai pembukuan" error={errors.booksStartDate} hint={locked}>
              <Input id="books-start" type="date" value={form.booksStartDate} disabled={state.inUse} onChange={(event) => setForm({ ...form, booksStartDate: event.target.value })} />
            </Field>
            <Field id="books-fiscal" label="Awal tahun buku" error={errors.fiscalStartMonth}>
              <Select value={String(form.fiscalStartMonth)} onValueChange={(month) => setForm({ ...form, fiscalStartMonth: Number(month) })}>
                <SelectTrigger id="books-fiscal" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTHS.map((month, index) => <SelectItem key={month} value={String(index + 1)}>{month}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="books-timezone" label="Zona waktu" error={errors.timezone} hint="Menentukan &quot;hari ini&quot; untuk tanggal dan laporan.">
              <Select value={form.timezone} onValueChange={(timezone) => setForm({ ...form, timezone })}>
                <SelectTrigger id="books-timezone" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{TIMEZONES.map((zone) => <SelectItem key={zone.id} value={zone.id}>{zone.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <Button type="submit" disabled={busy || !dirty}>Simpan</Button>
        </form>
      </CardContent>
    </Card>
  </div>
}

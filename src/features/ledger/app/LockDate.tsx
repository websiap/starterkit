/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Lock, LockOpen } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import type { LockState } from '../contract'
import { Field, formatDate, useBooksState } from './ui'

const stamp = (at: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))

/** /admin/lock-date: the lock date, a form to change it (a reason when it moves earlier), and its history. */
export default function LockDate() {
  const { data, isPending, error, refetch } = useQuery<LockState>({ queryKey: ['/api/admin/ledger/lock-date'] })
  const books = useBooksState()
  const [date, setDate] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ date?: string; reason?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)

  if (isPending) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48 w-full max-w-xl" /></div>
  if (error || !data) return <EmptyState title="Gagal memuat tanggal kunci." description={error?.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />

  const value = date ?? data.lock_date ?? ''
  const earlier = data.lock_date !== null && (!value || value < data.lock_date)
  const today = books.data?.today

  async function save(next: string | null) {
    setBusy(true); setErrors({})
    try {
      await request('/api/admin/ledger/lock-date', 'PUT', { date: next, reason })
      toast.success(next ? `Transaksi sampai ${formatDate(next)} dikunci.` : 'Semua periode dibuka.')
      setDate(null); setReason('')
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: 'date' | 'reason' }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Tanggal kunci" description="Transaksi bertanggal pada atau sebelum tanggal kunci tidak bisa dibuat, diubah, atau dihapus. Kunci periode yang sudah dilaporkan." />
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">{data.lock_date ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
            {data.lock_date ? `Terkunci sampai ${formatDate(data.lock_date)}` : 'Belum ada periode yang dikunci'}</CardTitle>
          <CardDescription>Pembukuan mulai {formatDate(data.books_start_date)}.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (value) void save(value) }}>
            {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
            <Field id="lock-date" label="Kunci sampai tanggal" error={errors.date} hint="Biasanya akhir bulan yang sudah ditutup.">
              <Input id="lock-date" type="date" value={value} max={today} aria-invalid={!!errors.date} onChange={(event) => { setDate(event.target.value); setErrors({}) }} />
            </Field>
            {(earlier || data.lock_date) && <Field id="lock-reason" label={earlier ? 'Alasan membuka periode' : 'Alasan (untuk membuka kunci)'} error={errors.reason}
              hint="Dicatat di riwayat bersama nama Anda.">
              <Textarea id="lock-reason" rows={2} maxLength={500} value={reason} aria-invalid={!!errors.reason} onChange={(event) => { setReason(event.target.value); setErrors({}) }} />
            </Field>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !value || value === data.lock_date}>Simpan tanggal kunci</Button>
              {data.lock_date && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(null)}><LockOpen />Buka semua periode</Button>}
            </div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Riwayat perubahan</CardTitle></CardHeader>
        <CardContent>
          {data.history.length === 0 ? <p className="text-sm text-muted-foreground">Belum pernah diubah.</p> : <Table>
            <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Perubahan</TableHead><TableHead>Alasan</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.history.map((change) => <TableRow key={change.id}>
                <TableCell className="whitespace-nowrap">{stamp(change.changed_at)}<p className="text-xs text-muted-foreground">{change.changed_by_name ?? '—'}</p></TableCell>
                <TableCell className="whitespace-nowrap">{change.old_date ? formatDate(change.old_date) : 'Terbuka'} → {change.new_date ? formatDate(change.new_date) : 'Terbuka'}</TableCell>
                <TableCell className="min-w-40 text-muted-foreground">{change.reason || '—'}</TableCell>
              </TableRow>)}
            </TableBody>
          </Table>}
        </CardContent>
      </Card>
    </div>
  </div>
}

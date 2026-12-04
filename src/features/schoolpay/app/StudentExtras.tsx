/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import type { ListPage } from '@/features/list/contract'
import { PiggyBank, Smartphone, Trash2, UserPlus, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PasswordInput } from '@/ui/PasswordInput'
import { request } from '@/ui/shared'
import type { Guardian, Student, StudentSavings, TransactionRow } from '../contract'
import { Field } from './fields'
import { Money } from './labels'
import { useMe } from './me'
import { SavingsPanel } from './Savings'

/** Bendahara: the accounts that see this student on the guardian portal, signing in with a phone number. */
function Guardians({ student }: { student: Student }) {
  const query = useQuery<{ items: Guardian[] }>({ queryKey: [`/api/schoolpay/students/${student.id}/guardians`] })
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Guardian | null>(null)
  const items = query.data?.items ?? []
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Akun wali (portal)</h2>
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}><UserPlus />Tautkan</Button>
      </div>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada. Wali yang tertaut bisa melihat tagihan dan tabungan, lalu mengirim bukti transfer.</p> : (
        <Card><CardContent className="divide-y p-0">
          {items.map(g => (
            <div key={g.userId} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className="flex items-center gap-2"><Smartphone className="size-4 text-muted-foreground" />{g.username}{!g.active && <Badge variant="secondary">nonaktif</Badge>}</span>
              <Button variant="ghost" size="icon" aria-label={`Lepas ${g.username}`} onClick={() => setRemoving(g)}><Trash2 /></Button>
            </div>
          ))}
        </CardContent></Card>
      )}
      {adding && (
        <FormDialog title={`Tautkan wali ${student.name}`} description="Wali masuk dengan nomor HP. Bila nomor itu sudah punya akun (wali saudara kandung), akun itu yang ditautkan dan kata sandinya tidak berubah. Akun baru wajib mengganti kata sandi saat pertama masuk."
          submit="Tautkan" busyLabel="Menautkan…" onClose={() => setAdding(false)}
          onSubmit={async (data) => { await request(`/api/schoolpay/students/${student.id}/guardians`, 'POST', { phone: data.get('phone'), password: data.get('password') || undefined }); toast.success('Wali ditautkan.'); setAdding(false) }}>
          <Field label="Nomor HP" htmlFor="g-phone"><Input id="g-phone" name="phone" inputMode="tel" required defaultValue={student.guardianPhone ? `0${student.guardianPhone.slice(2)}` : ''} autoComplete="off" /></Field>
          <Field label="Kata sandi awal" htmlFor="g-password" hint="Untuk akun baru: 12–128 karakter. Kosongkan bila nomor ini sudah punya akun."><PasswordInput id="g-password" name="password" autoComplete="new-password" /></Field>
        </FormDialog>
      )}
      {removing && <ConfirmDialog open onOpenChange={(open) => { if (!open) setRemoving(null) }} title={`Lepas ${removing.username}?`} confirmLabel="Lepas" destructive
        description="Akun ini tidak lagi melihat siswa ini di portal. Akunnya tetap ada; hapus dari halaman Pengguna bila perlu."
        onConfirm={async () => { await request(`/api/schoolpay/students/${student.id}/guardians/${removing.userId}`, 'DELETE'); toast.success('Tautan dilepas.'); setRemoving(null) }} />}
    </section>
  )
}

/** On the student page: the cashier link, the savings opened in place, and the student's payments. */
export function StudentExtras({ student }: { student: Student }) {
  const { me } = useMe()
  const savings = useQuery<StudentSavings>({ queryKey: [`/api/schoolpay/students/${student.id}/savings`] })
  const payments = useQuery<ListPage<TransactionRow>>({ queryKey: [`/api/schoolpay/payments?siswa=${student.id}&size=20`] })
  const [savingsOpen, setSavingsOpen] = useState(false)
  const rows = payments.data?.items ?? []
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link to={`/app/kasir?siswa=${student.id}`}><Wallet />Bayar</Link></Button>
        <Button variant="outline" aria-expanded={savingsOpen} aria-controls="student-savings" onClick={() => setSavingsOpen(open => !open)}>
          <PiggyBank />Tabungan{savings.data ? <> · <Money value={savings.data.balance} /></> : null}
        </Button>
      </div>
      {savingsOpen && (
        <section id="student-savings" className="space-y-3">
          <h2 className="font-semibold">Tabungan</h2>
          <SavingsPanel studentId={student.id} />
        </section>
      )}
      {rows.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Pembayaran{payments.data!.total > rows.length ? ` (${rows.length} terakhir dari ${payments.data!.total})` : ''}</h2>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead className="pl-4 sm:pl-6">Nomor</TableHead><TableHead className="hidden sm:table-cell">Tanggal</TableHead><TableHead className="hidden sm:table-cell">Metode</TableHead><TableHead className="pr-4 text-right sm:pr-6">Total</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map(row => (
                  <TableRow key={row.id} className={row.voided ? 'text-muted-foreground' : undefined}>
                    <TableCell className="pl-4 sm:pl-6"><Link className="font-medium underline-offset-4 hover:underline" to={`/app/kuitansi/${row.id}`}>{row.number}</Link>{row.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}<div className="text-xs text-muted-foreground sm:hidden">{row.date} · {row.methodName}</div></TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">{row.date}</TableCell>
                    <TableCell className="hidden sm:table-cell">{row.methodName}</TableCell>
                    <TableCell className="pr-4 text-right sm:pr-6"><Money value={row.total} className={row.voided ? 'line-through' : undefined} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      )}
      {me?.role === 'bendahara' && <Guardians student={student} />}
    </>
  )
}

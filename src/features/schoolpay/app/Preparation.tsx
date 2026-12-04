/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CheckCircle2, Copy, FilePlus2, KeyRound, Plus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { AcademicYear, PaymentType, Preparation, PromotionResult, YearGeneration } from '../contract'
import { useMe } from './me'
import { StudentForm } from './StudentForm'
import { CopyDialog } from './Types'

const PREPARATION = '/api/schoolpay/preparation'
const SKIP = 'skip'

/** One numbered step: done or not, what it is, its state now, and its actions (only once the steps before it allow). */
function Step({ n, title, done, optional, status, children }: { n: number; title: string; done: boolean; optional?: boolean; status: ReactNode; children?: ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex gap-3 p-4 sm:gap-4 sm:p-5">
        {done
          ? <CheckCircle2 className="mt-0.5 size-7 shrink-0 text-emerald-600" aria-label="Selesai" />
          : <span className="flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold" aria-hidden>{n}</span>}
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 className="font-semibold">{n}. {title}{optional && <Badge variant="outline" className="ml-2 align-middle">Bila perlu</Badge>}</h2>
            <div className="text-sm text-muted-foreground">{status}</div>
          </div>
          {children}
        </div>
      </CardContent>
    </Card>
  )
}

const busyAction = async (run: () => Promise<string>) => {
  try { toast.success(await run()) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.') }
}

/** Step 4: every waiting student of a class moves up to the class picked for it (suggested: 7A → 8A). */
function Promotion({ prep }: { prep: Preparation }) {
  const [picks, setPicks] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const waiting = prep.classes.filter(row => row.waiting > 0)
  const pickOf = (id: number, suggested: number | null) => picks[id] ?? (suggested === null ? SKIP : String(suggested))
  const moves = waiting.map(row => ({ row, to: pickOf(row.id, row.suggestedToId) })).filter(move => move.to !== SKIP)
  const count = moves.reduce((sum, move) => sum + move.row.waiting, 0)
  if (prep.classes.length === 0) return <p className="text-sm">Kelas {prep.active?.name} belum ada.</p>
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Kelas<span className="hidden sm:inline"> {prep.active?.name}</span></TableHead><TableHead className="text-right">Belum<span className="hidden sm:inline"> dipindah</span></TableHead><TableHead>Naik ke<span className="hidden sm:inline"> kelas {prep.next?.name}</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {prep.classes.map(row => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell className="text-right">{row.waiting} <span className="text-muted-foreground">/ {row.students}</span></TableCell>
                <TableCell>
                  {row.waiting === 0 ? <span className="text-sm text-muted-foreground">{row.students === 0 ? 'Tidak ada siswa' : 'Sudah semua'}</span> : (
                    <Select value={pickOf(row.id, row.suggestedToId)} onValueChange={(value) => setPicks(current => ({ ...current, [row.id]: value }))}>
                      <SelectTrigger className="w-32 sm:w-56" aria-label={`Tujuan kelas ${row.name}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {prep.targets.map(target => <SelectItem key={target.id} value={String(target.id)}>{target.name}</SelectItem>)}
                        <SelectItem value={SKIP}>Jangan pindahkan</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">Kelas akhir: pilih "Jangan pindahkan"; tandai lulus di halaman Siswa setelah tahun ajaran berakhir. Siswa yang tidak naik atau pindah kelas lain: pindahkan satu per satu dengan "Pindah tahun ajaran" di halaman Siswa sebelum langkah ini.</p>
      <Button disabled={busy || count === 0} onClick={() => {
        setBusy(true)
        void busyAction(async () => {
          const result = await request<PromotionResult>('/api/schoolpay/students/promote-classes', 'POST', { moves: moves.map(move => ({ fromClassId: move.row.id, toClassId: Number(move.to) })) })
          setPicks({})
          return `${result.moved} siswa dipindah ke tahun ajaran ${prep.next?.name}.${result.skipped.length ? ` ${result.skipped.length} dilewati.` : ''}`
        }).finally(() => setBusy(false))
      }}>{busy ? 'Memindahkan…' : `Pindahkan ${count} siswa`}</Button>
    </div>
  )
}

/**
 * Persiapan tahun ajaran: the year after the active one, prepared from January (registration and re-registration
 * start then) while the active year runs. Each step uses the page that owns it, or does the bulk action here.
 */
/** Step 6's line: what the next year has, and what copying would bring over from the active year (and why not the rest). */
function scholarshipStatus(prep: Preparation, activeName: string, nextName: string) {
  const { total, copyable } = prep.scholarshipsToCopy
  const have = `${prep.scholarships} beasiswa di ${nextName}.`
  if (total === 0) return `${have} Beasiswa berlaku per tahun; ${activeName} tidak punya beasiswa untuk disalin.`
  const rest = total - copyable
  const why = rest > 0 ? ` ${rest} lainnya tidak: siswanya lulus atau keluar, belum punya kelas di ${nextName}, jenis bulanannya tidak ada, sudah punya beasiswa di bulan itu, atau tarif beasiswanya tidak lebih rendah dari tarif baru.` : ''
  if (copyable === 0) return `${have}${why}`
  return `${have} ${copyable} dari ${total} beasiswa ${activeName} bisa disalin dengan bulan, kategori, dan tarif beasiswa yang sama; periksa lagi di Beasiswa setelahnya.${why}`
}

export default function PreparationPage() {
  const { me, loading } = useMe()
  const query = useQuery<Preparation>({ queryKey: [PREPARATION], enabled: me?.role === 'bendahara' })
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: me?.role === 'bendahara' })
  const [dialog, setDialog] = useState<'copy' | 'student' | 'activate' | null>(null)
  const [busy, setBusy] = useState(false)
  const nextYear = query.data?.next?.id ? years.data?.items.find(year => year.id === query.data!.next!.id) : undefined
  const copyTypes = useQuery<{ items: PaymentType[] }>({ queryKey: [`/api/schoolpay/types?tahun=${nextYear?.id}`], enabled: dialog === 'copy' && !!nextYear })

  if (loading || (me?.role === 'bendahara' && query.isLoading)) return <Skeleton className="h-60 w-full" />
  if (me?.role !== 'bendahara') return <EmptyState icon={KeyRound} title="Hanya untuk bendahara" description="Halaman ini menyiapkan tahun ajaran berikutnya." />
  const prep = query.data
  if (!prep?.active || !prep.next) return <EmptyState title="Belum ada tahun ajaran aktif" description="Buat tahun ajaran pertama di Data sekolah." action={<Button asChild><Link to="/app/data-sekolah">Buka Data sekolah</Link></Button>} />
  const { active, next, generation } = prep
  const id = next.id
  const run = (action: () => Promise<string>) => { setBusy(true); void busyAction(action).finally(() => setBusy(false)) }
  const waiting = prep.classes.reduce((sum, row) => sum + row.waiting, 0)
  const invoicesLeft = generation?.create ?? 0
  const warnings = [
    !next.late && `Tahun ajaran ${active.name} belum berakhir (sampai 30 Juni). Setelah diaktifkan, kasir, laporan, dan tunggakan memakai ${next.name}.`,
    waiting > 0 && `${waiting} siswa ${active.name} belum punya kelas di ${next.name}.`,
    invoicesLeft > 0 && `${invoicesLeft} tagihan ${next.name} belum dibuat.`,
  ].filter(Boolean) as string[]

  return (
    <div className="space-y-4">
      <PageHeader title={`Persiapan tahun ajaran ${next.name}`}
        description={`Biasanya mulai saat pendaftaran dibuka (sekitar Januari), sementara ${active.name} masih berjalan. Daftar ulang dan pembayaran sekali bayar ${next.name} sudah bisa dicatat setelah langkah 5. Kerjakan berurutan; setiap langkah bisa diulang.`} />

      <Step n={1} title="Tahun ajaran" done={id !== null} status={id !== null ? `${next.name} sudah dibuat.` : `${next.name} belum dibuat.`}>
        {id === null && <Button disabled={busy} onClick={() => run(async () => { await request('/api/schoolpay/years', 'POST', { startYear: Number(next.name.slice(0, 4)) }); return `Tahun ajaran ${next.name} dibuat.` })}><Plus />Buat tahun ajaran {next.name}</Button>}
      </Step>

      <Step n={2} title="Kelas" done={next.classes > 0} status={id === null ? 'Setelah langkah 1.' : next.classes > 0 ? `${next.classes} kelas.` : 'Belum ada kelas. Nama kelas sama dengan tahun ini.'}>
        {id !== null && <div className="flex flex-wrap gap-2">
          <Button variant={next.classes > 0 ? 'outline' : 'default'} disabled={busy} onClick={() => run(async () => { const r = await request<{ copied: number; skipped: number }>(`/api/schoolpay/classes/copy?tahun=${id}`, 'POST'); return `${r.copied} kelas disalin${r.skipped ? `, ${r.skipped} sudah ada` : ''}.` })}><Copy />Salin kelas dari {active.name}</Button>
          <Button variant="ghost" asChild><Link to={`/app/data-sekolah?tahun=${id}`}>Atur kelas</Link></Button>
        </div>}
      </Step>

      <Step n={3} title="Jenis pembayaran dan tarif" done={next.types > 0} status={id === null ? 'Setelah langkah 1.' : next.types > 0 ? `${next.types} jenis aktif.` : `Belum ada. Salin dari ${active.name} beserta tarifnya, lalu ubah tarif yang naik; tambahkan Daftar Ulang bila perlu.`}>
        {id !== null && <div className="flex flex-wrap gap-2">
          <Button variant={next.types > 0 ? 'outline' : 'default'} disabled={prep.activeTypes === 0} onClick={() => setDialog('copy')}><Copy />Salin dari {active.name}</Button>
          <Button variant="ghost" asChild><Link to={`/app/jenis-pembayaran?tahun=${id}`}>Atur jenis dan tarif</Link></Button>
        </div>}
      </Step>

      <Step n={4} title="Siswa" done={next.students > 0 && waiting === 0}
        status={id === null || next.classes === 0 ? 'Setelah langkah 2.' : `${next.students} siswa di ${next.name}${waiting > 0 ? `; ${waiting} siswa ${active.name} belum dipindah` : ''}.`}>
        {id !== null && next.classes > 0 && <>
          <Promotion prep={prep} />
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <span className="text-sm">Pendaftar baru:</span>
            <Button variant="outline" size="sm" onClick={() => setDialog('student')}><UserPlus />Tambah siswa</Button>
            <Button variant="ghost" size="sm" asChild><Link to={`/app/siswa?tahun=${id}`}>Impor dari spreadsheet</Link></Button>
          </div>
        </>}
      </Step>

      <Step n={5} title="Tagihan" done={next.students > 0 && next.types > 0 && invoicesLeft === 0}
        status={!generation || next.types === 0 || next.students === 0 ? 'Setelah langkah 3 dan 4.' : invoicesLeft === 0 ? 'Semua siswa sudah ditagih. Ulangi langkah ini setelah menambah siswa.' : `${invoicesLeft} tagihan akan dibuat: ${generation.types.filter(t => t.create > 0).map(t => `${t.name} ${t.create}`).join(', ')}.`}>
        {generation && invoicesLeft > 0 && next.students > 0 && <Button disabled={busy} onClick={() => run(async () => { const r = await request<YearGeneration>(`/api/schoolpay/invoices/generate/year?tahun=${id}`, 'POST'); return `${r.create} tagihan ${next.name} dibuat.` })}><FilePlus2 />Buat {invoicesLeft} tagihan</Button>}
      </Step>

      <Step n={6} title="Beasiswa" optional done={prep.scholarships > 0} status={id === null ? 'Setelah langkah 5.' : scholarshipStatus(prep, active.name, next.name)}>
        {id !== null && <div className="flex flex-wrap gap-2">
          {prep.scholarshipsToCopy.copyable > 0 && <Button variant="outline" disabled={busy} onClick={() => run(async () => { const r = await request<{ copied: number }>(`/api/schoolpay/scholarships/copy?tahun=${id}`, 'POST'); return `${r.copied} beasiswa disalin ke ${next.name}.` })}><Copy />Salin {prep.scholarshipsToCopy.copyable} beasiswa</Button>}
          {next.types > 0 && <Button variant="ghost" asChild><Link to={`/app/beasiswa?tahun=${id}`}>Buka Beasiswa {next.name}</Link></Button>}
        </div>}
      </Step>

      <Step n={7} title="Aktifkan" done={false} status={next.late ? `${active.name} sudah berakhir. Aktifkan ${next.name} supaya semua halaman memakai tahun yang baru.` : `Pada awal Juli. Sampai saat itu ${active.name} tetap aktif; pembayaran ${next.name} sudah bisa dicatat.`}>
        {id !== null && <Button variant={next.late ? 'default' : 'outline'} onClick={() => setDialog('activate')}>Aktifkan {next.name}</Button>}
      </Step>

      {dialog === 'copy' && nextYear && <CopyDialog year={nextYear} previous={years.data?.items.find(year => year.id === active.id)} current={copyTypes.data?.items ?? []} onClose={() => setDialog(null)} />}
      {dialog === 'student' && <StudentForm onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog === 'activate'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel={`Aktifkan ${next.name}`}
        title={`Aktifkan tahun ajaran ${next.name}?`} description="Tahun aktif menjadi bawaan di kasir, siswa, laporan, dan tunggakan. Bisa dikembalikan dengan mengaktifkan tahun lama di Data sekolah."
        onConfirm={async () => { await request(`/api/schoolpay/years/${id}/activate`, 'POST'); toast.success(`${next.name} sekarang aktif.`) }}>
        {warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800 dark:text-amber-300">{warnings.map(text => <li key={text}>{text}</li>)}</ul>}
      </ConfirmDialog>
    </div>
  )
}

/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CheckCircle2, ClipboardPaste, Copy, FilePlus2, KeyRound, Pencil, Plus, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { NumberInput } from '@/ui/NumberInput'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { MONTH_NAMES, rupiah, type AcademicYear, type PaymentType, type Preparation, type PromotionPreview, type PromotionResult, type ScholarshipCopyPreview, type YearGeneration } from '../contract'
import { YearClasses } from './Masters'
import { useMe } from './me'
import { StudentForm } from './StudentForm'
import { StudentImport } from './Students'
import { CopyDialog, YearTypes } from './Types'

const PREPARATION = '/api/schoolpay/preparation'
const SKIP = 'skip'
const GRADUATE = 'lulus'
const LATER = 'nanti'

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

/** A list of what a confirmation will do, one line each. */
const Plan = ({ items }: { items: ReactNode[] }) => <ul className="max-h-56 space-y-1 overflow-auto rounded-md border p-3 text-sm">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>

/**
 * Step 2: the active year's classes not yet in the next year, all ticked; untick those the school will not open again
 * (a grade-7 class fewer, say). A grade is ticked when all its classes are; ticking it ticks them all.
 */
function ClassCopyDialog({ yearId, yearName, classes, onClose }: { yearId: number; yearName: string; classes: Preparation['classes']; onClose: () => void }) {
  const [picked, setPicked] = useState(() => new Set(classes.map(row => row.id)))
  const toggle = (ids: number[], on: boolean) => setPicked(current => { const next = new Set(current); for (const id of ids) { if (on) next.add(id); else next.delete(id) } return next })
  const grades = [...Map.groupBy(classes, row => row.grade)]
  return (
    <FormDialog title={`Salin kelas ke ${yearName}`} description={`Kelas yang dicentang dibuat di ${yearName} dengan nama dan tingkat yang sama. Siswa belum ikut pindah; itu langkah 4.`}
      submit={`Salin ${picked.size} kelas`} busyLabel="Menyalin…" canSubmit={picked.size > 0} onClose={onClose}
      onSubmit={async () => {
        const r = await request<{ copied: number }>(`/api/schoolpay/classes/copy?tahun=${yearId}`, 'POST', { classIds: [...picked] })
        toast.success(`${r.copied} kelas disalin ke ${yearName}.`)
        onClose()
      }}>
      <ul className="max-h-72 divide-y overflow-auto rounded-md border">
        {grades.map(([grade, rows]) => {
          const ids = rows.map(row => row.id)
          const count = ids.filter(id => picked.has(id)).length
          return (
            <li key={grade} className="space-y-2 p-3">
              <div className="flex items-center gap-2">
                <Checkbox id={`copy-grade-${grade}`} checked={count === ids.length} onCheckedChange={(on) => toggle(ids, on === true)} />
                <Label htmlFor={`copy-grade-${grade}`} className="cursor-pointer">Tingkat {grade} <span className="font-normal text-muted-foreground">· {count} dari {ids.length}</span></Label>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2 pl-6">
                {rows.map(row => (
                  <div key={row.id} className="flex items-center gap-2">
                    <Checkbox id={`copy-class-${row.id}`} checked={picked.has(row.id)} onCheckedChange={(on) => toggle([row.id], on === true)} />
                    <Label htmlFor={`copy-class-${row.id}`} className="cursor-pointer font-normal">{row.name}</Label>
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </FormDialog>
  )
}

/** A student left out of their class's move; `target` is where they go on their own (a class id, GRADUATE), or LATER. */
/** `Jul–Des`, or `sekali bayar` for a one-time type's scholarship. */
const months = (start: number | null, end: number | null) => start === null || end === null ? 'sekali bayar'
  : start === end ? MONTH_NAMES[start]!.slice(0, 3) : `${MONTH_NAMES[start]!.slice(0, 3)}–${MONTH_NAMES[end]!.slice(0, 3)}`

/**
 * Step 6: last year's scholarships that still apply, per category (collapsed), all ticked. Untick those that end;
 * "Ubah tarif" sets a new reduced tariff for one (below the student's tariff next year).
 */
function ScholarshipCopyDialog({ yearId, yearName, onClose }: { yearId: number; yearName: string; onClose: () => void }) {
  const query = useQuery<ScholarshipCopyPreview>({ queryKey: [`/api/schoolpay/scholarships/copy?tahun=${yearId}`], gcTime: 0, staleTime: 0 })
  const items = query.data?.items ?? []
  const [unpicked, setUnpicked] = useState<Set<number>>(new Set())
  const [tariffs, setTariffs] = useState<Record<number, number | null>>({})
  const picked = items.filter(item => !unpicked.has(item.sourceId))
  const toggle = (ids: number[], on: boolean) => setUnpicked(current => { const next = new Set(current); for (const id of ids) { if (on) next.delete(id); else next.add(id) } return next })
  const wrong = picked.filter(item => item.sourceId in tariffs && (tariffs[item.sourceId] === null || tariffs[item.sourceId]! >= item.tariff))
  return (
    <FormDialog title={`Salin beasiswa ke ${yearName}`}
      description={`Beasiswa yang dicentang disalin ke jenis ${yearName} yang nama dan macamnya (bulanan atau sekali bayar) sama, dengan kategori dan bulan yang sama. Tarif beasiswa ikut tahun lalu kecuali diubah. Tagihan ${yearName} yang sudah dibuat ikut memakai tarif beasiswa.`}
      submit={`Salin ${picked.length} beasiswa`} busyLabel="Menyalin…" canSubmit={picked.length > 0 && wrong.length === 0} onClose={onClose}
      onSubmit={async () => {
        const r = await request<{ copied: number }>(`/api/schoolpay/scholarships/copy?tahun=${yearId}`, 'POST', {
          items: picked.map(item => ({ sourceId: item.sourceId, ...(item.sourceId in tariffs ? { reducedTariff: tariffs[item.sourceId] } : {}) })),
        })
        toast.success(`${r.copied} beasiswa disalin ke ${yearName}.`)
        onClose()
      }}>
      {query.isLoading ? <Skeleton className="h-40 w-full" /> : items.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada beasiswa yang bisa disalin.</p> : (
        <>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{picked.length} dari {items.length} dipilih</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => toggle(items.map(item => item.sourceId), picked.length < items.length)}>{picked.length < items.length ? 'Pilih semua' : 'Hapus semua pilihan'}</Button>
          </div>
          <div className="max-h-96 divide-y overflow-auto rounded-md border">
            {[...Map.groupBy(items, item => item.categoryName)].map(([category, rows]) => {
              const ids = rows.map(item => item.sourceId)
              const count = ids.filter(id => !unpicked.has(id)).length
              return (
                <details key={category}>
                  <summary className="flex cursor-pointer items-center gap-2 bg-muted/40 px-3 py-2 text-sm">
                    <Checkbox checked={count === ids.length} aria-label={`Pilih semua ${category}`} onClick={(event) => event.stopPropagation()} onCheckedChange={(on) => toggle(ids, on === true)} />
                    <span className="font-medium">{category}</span><span className="text-muted-foreground">· {count} dari {ids.length} dipilih</span>
                  </summary>
                  <ul className="divide-y">
                    {rows.map(item => {
                      const on = !unpicked.has(item.sourceId)
                      const editing = item.sourceId in tariffs
                      const value = tariffs[item.sourceId] ?? null
                      const id = `copy-scholarship-${item.sourceId}`
                      return (
                        <li key={item.sourceId} className="space-y-2 py-2 pr-3 pl-8">
                          <div className="flex items-start gap-3">
                            <Checkbox id={id} className="mt-0.5" checked={on} onCheckedChange={(checked) => toggle([item.sourceId], checked === true)} />
                            <Label htmlFor={id} className="grid flex-1 cursor-pointer gap-0.5 font-normal">
                              <span className="text-sm"><span className="font-medium">{item.studentName}</span> <span className="text-muted-foreground">{item.nis} · {item.className}</span></span>
                              <span className="text-xs text-muted-foreground">{item.typeName} {months(item.startMonth, item.endMonth)}: {rupiah(item.reducedTariff)}{item.startMonth === null ? '' : ' per bulan'} (tarif biasa {rupiah(item.tariff)})</span>
                            </Label>
                            {on && <Button type="button" variant="ghost" size="sm" onClick={() => setTariffs(current => { const next = { ...current }; if (editing) delete next[item.sourceId]; else next[item.sourceId] = item.reducedTariff; return next })}>{editing ? 'Pakai tarif lama' : <><Pencil />Ubah tarif</>}</Button>}
                          </div>
                          {on && editing && (
                            <div className="flex items-center gap-2 pl-7">
                              <span className="w-28 text-sm">Tarif beasiswa</span>
                              <NumberInput className="flex-1" prefix="Rp" min={0} value={value} aria-label={`Tarif beasiswa baru ${item.studentName}`} onChange={next => setTariffs(current => ({ ...current, [item.sourceId]: next }))} />
                            </div>
                          )}
                          {on && editing && value !== null && value >= item.tariff && <p className="pl-7 text-xs text-destructive">Harus di bawah {rupiah(item.tariff)}.</p>}
                        </li>
                      )
                    })}
                  </ul>
                </details>
              )
            })}
          </div>
        </>
      )}
    </FormDialog>
  )
}

type Excepted = { id: number; name: string; nis: string; target: string }

/** `Ani, Bayu dan 3 lainnya`. */
const namesOf = (list: Excepted[]) => list.length <= 3 ? list.map(student => student.name).join(', ') : `${list.slice(0, 2).map(student => student.name).join(', ')} dan ${list.length - 2} lainnya`

/**
 * Step 4: every waiting student of a class moves up to the class picked for it (suggested: 7A → 8A), or graduates
 * (the last grade). Students excepted in a class are listed below the table (collapsible), each with a destination of
 * their own (held back, another class, graduate) or "Atur nanti"; all of it is one request.
 */
function Promotion({ prep }: { prep: Preparation }) {
  const [picks, setPicks] = useState<Record<number, string>>({})
  const [except, setExcept] = useState<Record<number, Excepted[]>>({})
  const [excepting, setExcepting] = useState<Preparation['classes'][number] | null>(null)
  const [showExcepted, setShowExcepted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const waiting = prep.classes.filter(row => row.waiting > 0)
  const pickOf = (id: number, suggested: number | null) => picks[id] ?? (suggested === null ? SKIP : String(suggested))
  const moves = waiting.map(row => ({ row, to: pickOf(row.id, row.suggestedToId), except: except[row.id] ?? [] }))
    .filter(move => move.to !== SKIP).map(move => ({ ...move, count: move.row.waiting - move.except.length })).filter(move => move.count > 0)
  const excepted = prep.classes.flatMap(row => (except[row.id] ?? []).map(student => ({ ...student, row })))
  const singles = excepted.filter(student => student.target !== LATER)
  const graduates = moves.filter(move => move.to === GRADUATE).reduce((sum, move) => sum + move.count, 0) + singles.filter(student => student.target === GRADUATE).length
  const moved = moves.filter(move => move.to !== GRADUATE).reduce((sum, move) => sum + move.count, 0) + singles.filter(student => student.target !== GRADUATE).length
  const targetName = (to: string) => to === GRADUATE ? 'Lulus' : prep.targets.find(target => String(target.id) === to)?.name
  const setStudent = (classId: number, id: number, target: string | null) => setExcept(current => ({
    ...current, [classId]: target === null ? current[classId]!.filter(student => student.id !== id) : current[classId]!.map(student => student.id === id ? { ...student, target } : student),
  }))
  const ready = moves.length + singles.length > 0
  const action = [moved > 0 && `pindahkan ${moved}`, graduates > 0 && `luluskan ${graduates}`].filter(Boolean).join(', ')
  const label = `${action.charAt(0).toUpperCase()}${action.slice(1)} siswa`
  if (prep.classes.length === 0) return <p className="text-sm">Kelas {prep.active?.name} belum ada.</p>
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Kelas<span className="hidden sm:inline"> {prep.active?.name}</span></TableHead><TableHead className="text-right">Belum<span className="hidden sm:inline"> dipindah</span></TableHead><TableHead>Naik ke<span className="hidden sm:inline"> kelas {prep.next?.name}</span></TableHead><TableHead>Pengecualian</TableHead></TableRow></TableHeader>
          <TableBody>
            {prep.classes.map(row => {
              const to = pickOf(row.id, row.suggestedToId)
              const own = except[row.id] ?? []
              return (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell className="text-right">{row.waiting} <span className="text-muted-foreground">/ {row.students}</span></TableCell>
                  <TableCell>
                    {row.waiting === 0 ? <span className="text-sm text-muted-foreground">{row.students === 0 ? 'Tidak ada siswa' : 'Sudah semua'}</span> : (
                      <Select value={to} onValueChange={(value) => setPicks(current => ({ ...current, [row.id]: value }))}>
                        <SelectTrigger className="w-32 sm:w-56" aria-label={`Tujuan kelas ${row.name}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {prep.targets.map(target => <SelectItem key={target.id} value={String(target.id)}>{target.name}</SelectItem>)}
                          <SelectItem value={GRADUATE}>Luluskan</SelectItem>
                          <SelectItem value={SKIP}>Jangan pindahkan</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {row.waiting > 0 && to !== SKIP && (
                      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-left" onClick={() => setExcepting(row)}>
                        {own.length === 0 ? 'Kecualikan siswa…' : `Kecuali ${namesOf(own)}`}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>Kelas tingkat akhir: pilih "Luluskan". Status siswanya langsung menjadi Lulus, jadi biasanya dilakukan setelah kelulusan diumumkan.</li>
        <li>Siswa yang tinggal kelas, pindah ke kelas lain, atau belum pasti: kecualikan dulu, lalu pilih tujuannya di daftar di bawah, atau biarkan "Atur nanti".</li>
      </ul>
      {excepted.length > 0 && (
        <details className="rounded-lg border" open={showExcepted} onToggle={(event) => setShowExcepted(event.currentTarget.open)}>
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
            Siswa yang dikecualikan ({excepted.length})
            <span className="font-normal text-muted-foreground"> · {singles.length > 0 ? `${singles.length} sudah diberi tujuan, ` : ''}{excepted.length - singles.length} diatur nanti</span>
          </summary>
          <div className="max-h-[32rem] divide-y overflow-auto border-t">
            {[...Map.groupBy(excepted, student => student.row.id)].map(([classId, students]) => {
              const given = students.filter(student => student.target !== LATER).length
              return (
                <details key={classId}>
                  <summary className="cursor-pointer bg-muted/40 px-3 py-1.5 text-sm">
                    <span className="font-medium">Kelas {students[0]!.row.name}</span> <span className="text-muted-foreground">· {students.length} siswa{given > 0 ? `, ${given} sudah diberi tujuan` : ''}</span>
                  </summary>
                  <ul className="divide-y">
                    {students.map(student => (
                      <li key={student.id} className="flex flex-wrap items-center gap-2 py-2 pr-3 pl-7">
                        <div className="min-w-40 flex-1 text-sm"><span className="font-medium">{student.name}</span> <span className="text-muted-foreground">{student.nis}</span></div>
                        <Select value={student.target} onValueChange={(value) => setStudent(student.row.id, student.id, value)}>
                          <SelectTrigger className="h-8 w-44" aria-label={`Tujuan ${student.name}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={LATER}>Atur nanti</SelectItem>
                            {prep.targets.map(target => <SelectItem key={target.id} value={String(target.id)}>Ke {target.name}</SelectItem>)}
                            <SelectItem value={GRADUATE}>Luluskan</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Batalkan pengecualian ${student.name}`} title="Ikut kelasnya lagi" onClick={() => setStudent(student.row.id, student.id, null)}><X /></Button>
                      </li>
                    ))}
                  </ul>
                </details>
              )
            })}
          </div>
        </details>
      )}
      <Button disabled={!ready} onClick={() => setConfirming(true)}>{ready ? `${label}…` : 'Pindahkan siswa…'}</Button>
      {excepting && <ExceptDialog row={excepting} initial={except[excepting.id] ?? []} onClose={() => setExcepting(null)} onSave={(list) => setExcept(current => ({ ...current, [excepting.id]: list }))} />}
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} confirmLabel={label}
        title={`${label}?`}
        description={<>
          {moved > 0 && `Siswa yang dipindah mendapat kelas di ${prep.next?.name}; kelas dan tagihan mereka di ${prep.active?.name} tetap tercatat, dan tagihan ${prep.next?.name} dibuat di langkah 5. `}
          {graduates > 0 && 'Siswa yang diluluskan berstatus Lulus mulai sekarang; tagihan dan tabungannya tetap tercatat dan masih bisa dibayar atau ditarik. '}
          {excepted.length > singles.length && 'Siswa yang diatur nanti tidak diubah.'}
        </>}
        onConfirm={async () => {
          const result = await request<PromotionResult>('/api/schoolpay/students/promote-classes', 'POST', {
            moves: moves.map(move => ({ fromClassId: move.row.id, exceptStudentIds: move.except.map(student => student.id), ...(move.to === GRADUATE ? { graduate: true } : { toClassId: Number(move.to) }) })),
            students: singles.map(student => ({ studentId: student.id, fromClassId: student.row.id, ...(student.target === GRADUATE ? { graduate: true } : { toClassId: Number(student.target) }) })),
          })
          setPicks({})
          setExcept({})
          toast.success([result.moved > 0 && `${result.moved} siswa dipindah ke ${prep.next?.name}`, result.graduated > 0 && `${result.graduated} siswa lulus`].filter(Boolean).join(', ') + '.')
          for (const skipped of result.skipped) toast.error(`${skipped.name}: ${skipped.message}`)
        }}>
        <Plan items={[
          ...moves.map(move => <><span className="font-medium">{move.row.name}</span> → {targetName(move.to)}: {move.count} siswa{move.except.length > 0 && <span className="text-muted-foreground"> (kecuali {namesOf(move.except)})</span>}</>),
          ...singles.map(student => <><span className="font-medium">{student.name}</span> <span className="text-muted-foreground">({student.row.name})</span> → {targetName(student.target)}</>),
        ]} />
      </ConfirmDialog>
    </div>
  )
}

/** The waiting students of a class; the ticked ones are left out of the class's move. */
function ExceptDialog({ row, initial, onClose, onSave }: { row: Preparation['classes'][number]; initial: Excepted[]; onClose: () => void; onSave: (list: Excepted[]) => void }) {
  const query = useQuery<PromotionPreview>({ queryKey: [`/api/schoolpay/students/promotion?kelas=${row.id}`], gcTime: 0, staleTime: 0 })
  const [picked, setPicked] = useState(() => new Set(initial.map(student => student.id)))
  const [search, setSearch] = useState('')
  const students = (query.data?.students ?? []).filter(student => student.movedTo === null)
  const words = search.trim().toLowerCase()
  const shown = students.filter(student => !words || `${student.name} ${student.nis}`.toLowerCase().includes(words))
  const toggle = (id: number, on: boolean) => setPicked(current => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next })
  return (
    <FormDialog title={`Pengecualian kelas ${row.name}`} description="Siswa yang dicentang tidak ikut dipindahkan atau diluluskan bersama kelasnya. Tujuan mereka dipilih satu per satu di daftar di bawah tabel."
      submit={picked.size === 0 ? 'Tanpa pengecualian' : `Kecualikan ${picked.size} siswa`} busyLabel="Menyimpan…" canSubmit={query.isSuccess} onClose={onClose}
      onSubmit={async () => { onSave(students.filter(student => picked.has(student.id)).map(student => ({ id: student.id, name: student.name, nis: student.nis, target: initial.find(own => own.id === student.id)?.target ?? LATER }))); onClose() }}>
      <Input type="search" placeholder="Cari nama atau NIS…" aria-label="Cari siswa" value={search} onChange={e => setSearch(e.target.value)} />
      {query.isLoading ? <Skeleton className="h-40 w-full" /> : (
        <ul className="max-h-72 divide-y overflow-auto rounded-md border">
          {shown.map(student => (
            <li key={student.id} className="flex items-center gap-3 px-3 py-2">
              <Checkbox id={`except-${student.id}`} checked={picked.has(student.id)} onCheckedChange={(on) => toggle(student.id, on === true)} />
              <Label htmlFor={`except-${student.id}`} className="flex-1 cursor-pointer font-normal">{student.name} <span className="text-muted-foreground">{student.nis}</span></Label>
            </li>
          ))}
          {shown.length === 0 && <li className="p-3 text-sm text-muted-foreground">Tidak ada siswa yang cocok.</li>}
        </ul>
      )}
    </FormDialog>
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
  const why = rest > 0 ? ` ${rest} lainnya tidak: siswanya lulus atau keluar, belum punya kelas di ${nextName}, jenisnya tidak ada di tahun itu, sudah punya beasiswa di bulan atau jenis itu, atau tarif beasiswanya tidak lebih rendah dari tarif baru.` : ''
  if (copyable === 0) return `${have}${why}`
  return `${have} ${copyable} dari ${total} beasiswa ${activeName} bisa disalin dengan bulan, kategori, dan tarif beasiswa yang sama; periksa lagi di Beasiswa setelahnya.${why}`
}

export default function PreparationPage() {
  const { me, loading } = useMe()
  const query = useQuery<Preparation>({ queryKey: [PREPARATION], enabled: me?.role === 'bendahara' })
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: me?.role === 'bendahara' })
  const [dialog, setDialog] = useState<'year' | 'classes' | 'copy' | 'student' | 'import' | 'invoices' | 'scholarships' | 'activate' | null>(null)
  const [sheet, setSheet] = useState<'classes' | 'types' | null>(null)
  const nextYear = query.data?.next?.id ? years.data?.items.find(year => year.id === query.data!.next!.id) : undefined
  const nextTypes = useQuery<{ items: PaymentType[] }>({ queryKey: [`/api/schoolpay/types?tahun=${nextYear?.id}`], enabled: !!nextYear })

  if (loading || (me?.role === 'bendahara' && query.isLoading)) return <Skeleton className="h-60 w-full" />
  if (me?.role !== 'bendahara') return <EmptyState icon={KeyRound} title="Hanya untuk bendahara" description="Halaman ini menyiapkan tahun ajaran berikutnya." />
  const prep = query.data
  if (!prep?.active || !prep.next) return <EmptyState title="Belum ada tahun ajaran aktif" description="Buat tahun ajaran pertama di Data sekolah." action={<Button asChild><Link to="/app/data-sekolah">Buka Data sekolah</Link></Button>} />
  const { active, next, generation } = prep
  const id = next.id
  const close = (open: boolean) => { if (!open) setDialog(null) }
  const taken = new Set(prep.targets.map(target => target.name.toLowerCase()))
  const classesToCopy = prep.classes.filter(row => !taken.has(row.name.toLowerCase()))
  const typeOf = (typeId: number) => nextTypes.data?.items.find(type => type.id === typeId)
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
        {id === null && <Button onClick={() => setDialog('year')}><Plus />Buat tahun ajaran {next.name}…</Button>}
      </Step>

      <Step n={2} title="Kelas" done={next.classes > 0} status={id === null ? 'Setelah langkah 1.' : next.classes > 0 ? `${next.classes} kelas: ${prep.targets.map(target => target.name).join(', ')}.` : `Belum ada kelas. Salin dari ${active.name} (nama dan tingkat sama), lalu tambah atau ubah bila perlu.`}>
        {id !== null && <div className="flex flex-wrap gap-2">
          {classesToCopy.length > 0 && <Button variant={next.classes > 0 ? 'outline' : 'default'} onClick={() => setDialog('classes')}><Copy />Salin {classesToCopy.length} kelas dari {active.name}…</Button>}
          <Button variant="outline" onClick={() => setSheet('classes')}><Pencil />Atur kelas</Button>
        </div>}
      </Step>

      <Step n={3} title="Jenis pembayaran dan tarif" done={next.types > 0} status={id === null ? 'Setelah langkah 1.' : next.types > 0 ? `${next.types} jenis aktif.` : `Belum ada. Salin dari ${active.name} beserta tarifnya, lalu ubah tarif yang naik; tambahkan Daftar Ulang bila perlu.`}>
        {id !== null && <div className="flex flex-wrap gap-2">
          <Button variant={next.types > 0 ? 'outline' : 'default'} disabled={prep.activeTypes === 0} onClick={() => setDialog('copy')}><Copy />Salin dari {active.name}…</Button>
          <Button variant="outline" onClick={() => setSheet('types')}><Pencil />Atur jenis dan tarif</Button>
        </div>}
      </Step>

      <Step n={4} title="Siswa" done={next.students > 0 && waiting === 0}
        status={id === null || next.classes === 0 ? 'Setelah langkah 2.' : `${next.students} siswa di ${next.name}${waiting > 0 ? `; ${waiting} siswa ${active.name} belum dipindah` : ''}.`}>
        {id !== null && next.classes > 0 && <>
          <Promotion prep={prep} />
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <span className="text-sm">Pendaftar baru:</span>
            <Button variant="outline" size="sm" onClick={() => setDialog('student')}><UserPlus />Tambah siswa</Button>
            <Button variant="outline" size="sm" onClick={() => setDialog('import')}><ClipboardPaste />Impor dari spreadsheet</Button>
          </div>
        </>}
      </Step>

      <Step n={5} title="Tagihan" done={next.students > 0 && next.types > 0 && invoicesLeft === 0}
        status={!generation || next.types === 0 || next.students === 0 ? 'Setelah langkah 3 dan 4.' : invoicesLeft === 0 ? 'Semua siswa sudah ditagih. Ulangi langkah ini setelah menambah siswa.' : `${invoicesLeft} tagihan akan dibuat: ${generation.types.filter(t => t.create > 0).map(t => `${t.name} ${t.create}`).join(', ')}.`}>
        {generation && invoicesLeft > 0 && next.students > 0 && <Button onClick={() => setDialog('invoices')}><FilePlus2 />Buat {invoicesLeft} tagihan…</Button>}
      </Step>

      <Step n={6} title="Beasiswa" optional done={prep.scholarships > 0} status={id === null ? 'Setelah langkah 5.' : scholarshipStatus(prep, active.name, next.name)}>
        {id !== null && <div className="flex flex-wrap gap-2">
          {prep.scholarshipsToCopy.copyable > 0 && <Button variant="outline" onClick={() => setDialog('scholarships')}><Copy />Salin {prep.scholarshipsToCopy.copyable} beasiswa…</Button>}
          {next.types > 0 && <Button variant="ghost" asChild><Link to={`/app/beasiswa?tahun=${id}`}>Lihat di Beasiswa</Link></Button>}
        </div>}
      </Step>

      <Step n={7} title="Aktifkan" done={false} status={next.late ? `${active.name} sudah berakhir. Aktifkan ${next.name} supaya semua halaman memakai tahun yang baru.` : `Pada awal Juli. Sampai saat itu ${active.name} tetap aktif; pembayaran ${next.name} sudah bisa dicatat.`}>
        {id !== null && <Button variant={next.late ? 'default' : 'outline'} onClick={() => setDialog('activate')}>Aktifkan {next.name}…</Button>}
      </Step>

      {dialog === 'copy' && nextYear && <CopyDialog year={nextYear} previous={years.data?.items.find(year => year.id === active.id)} current={nextTypes.data?.items ?? []} onClose={() => setDialog(null)} />}
      {dialog === 'student' && <StudentForm onClose={() => setDialog(null)} />}
      {id !== null && <StudentImport open={dialog === 'import'} onOpenChange={close} yearId={id} yearName={next.name} />}

      <ConfirmDialog open={dialog === 'year'} onOpenChange={close} confirmLabel={`Buat ${next.name}`} title={`Buat tahun ajaran ${next.name}?`}
        description={`Tahun ajaran ${next.name} (Juli ${next.name.slice(0, 4)} – Juni ${next.name.slice(5)}) dibuat tanpa kelas, jenis, atau siswa. ${active.name} tetap aktif sampai Anda mengaktifkan yang baru di langkah 7.`}
        onConfirm={async () => { await request('/api/schoolpay/years', 'POST', { startYear: Number(next.name.slice(0, 4)) }); toast.success(`Tahun ajaran ${next.name} dibuat.`) }} />
      {dialog === 'classes' && id !== null && <ClassCopyDialog yearId={id} yearName={next.name} classes={classesToCopy} onClose={() => setDialog(null)} />}
      {generation && <ConfirmDialog open={dialog === 'invoices'} onOpenChange={close} confirmLabel={`Buat ${invoicesLeft} tagihan`} title={`Buat ${invoicesLeft} tagihan ${next.name}?`}
        description={`Setiap siswa ${next.name} yang belum ditagih mendapat tagihan untuk tiap jenis aktif. Tarif mengikuti jenis dan tingkat kelasnya; bulan beasiswa memakai tarif beasiswa. Tagihan yang sudah ada tidak berubah. Setelah dibuat, tagihan bisa dibayar di Kasir dan terlihat oleh wali di portal.`}
        onConfirm={async () => { const r = await request<YearGeneration>(`/api/schoolpay/invoices/generate/year?tahun=${id}`, 'POST'); toast.success(`${r.create} tagihan ${next.name} dibuat.`) }}>
        <Plan items={generation.types.filter(type => type.create > 0).map(type => {
          const known = typeOf(type.typeId)
          return <><span className="font-medium">{type.name}</span>: {type.create} siswa{known ? <span className="text-muted-foreground"> · {known.kind === 'monthly' ? `${rupiah(known.amount)} per bulan, 12 bulan` : `${rupiah(known.amount)} sekali bayar`}{known.grades.length > 0 ? ', ada tarif per tingkat' : ''}</span> : null}</>
        })} />
      </ConfirmDialog>}
      {dialog === 'scholarships' && id !== null && <ScholarshipCopyDialog yearId={id} yearName={next.name} onClose={() => setDialog(null)} />}

      {id !== null && <DetailDrawer open={sheet !== null} onOpenChange={(open) => { if (!open) setSheet(null) }} wide
        title={sheet === 'classes' ? `Kelas ${next.name}` : `Jenis pembayaran ${next.name}`}
        subtitle={sheet === 'classes' ? 'Perubahan langsung tersimpan. Tutup untuk kembali ke daftar langkah.' : 'Ubah tarif yang naik, atau tambah jenis seperti Daftar Ulang. Tutup untuk kembali ke daftar langkah.'}>
        {sheet === 'classes' && <YearClasses year={{ id, name: next.name }} fromPreparation />}
        {sheet === 'types' && <YearTypes yearId={id} yearName={next.name} withNew />}
      </DetailDrawer>}
      <ConfirmDialog open={dialog === 'activate'} onOpenChange={(open) => { if (!open) setDialog(null) }} confirmLabel={`Aktifkan ${next.name}`}
        title={`Aktifkan tahun ajaran ${next.name}?`} description="Tahun aktif menjadi bawaan di kasir, siswa, laporan, dan tunggakan. Bisa dikembalikan dengan mengaktifkan tahun lama di Data sekolah."
        onConfirm={async () => { await request(`/api/schoolpay/years/${id}/activate`, 'POST'); toast.success(`${next.name} sekarang aktif.`) }}>
        {warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800 dark:text-amber-300">{warnings.map(text => <li key={text}>{text}</li>)}</ul>}
      </ConfirmDialog>
    </div>
  )
}

/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { debtNotice, gradeLabel, type PriceOffers, type PromotionPreview, type PromotionResult } from '../contract'
import { addMonths } from '../periods'
import { branchParam } from './branch'
import { useDefaults } from './me'
import { offersPage, offersUrl } from './PriceOffers'

/**
 * `Kenaikan kelas`: the admin picks the students first, nothing is selected at the start. Each picked student moves up one
 * grade (grade 12 graduates) and loses the teacher when the new level is not taught; a student moves once per school year.
 */
export function PromotionDialog({ branchId, onClose }: { branchId: number | null; onClose: () => void }) {
  const url = `/api/bimbel/students/promotion${branchParam(branchId)}`
  const today = useDefaults()?.today
  const query = useQuery<PromotionPreview>({ queryKey: [url], gcTime: 0, staleTime: 0 })
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [offered, setOffered] = useState<number[] | null>(null)
  const preview = query.data
  const shown = useMemo(() => (preview?.students ?? []).filter(student => student.name.toLowerCase().includes(search.trim().toLowerCase())), [preview, search])
  const chosen = (preview?.students ?? []).filter(student => picked.has(student.id))
  const graduates = chosen.filter(student => student.nextGrade === null).length
  const losing = chosen.filter(student => student.losesTeacher).length

  const toggle = (id: number) => setPicked((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })

  async function submit() {
    setBusy(true)
    try {
      const result = await request<PromotionResult>(url, 'POST', { studentIds: [...picked] })
      toast.success(`${result.promoted} siswa naik kelas, ${result.graduated} lulus.`)
      for (const skipped of result.skipped) toast.error(`${skipped.name}: ${skipped.message}`)
      for (const { name, debt } of result.debts) toast.warning(`${name}: ${debtNotice(debt)}`)
      // Prices stay as they are. The admin is only told who has another price in the new class, and picks there.
      const month = addMonths(today!.slice(0, 7), 1)
      const offers = await request<PriceOffers>(offersUrl(branchId, month)).catch(() => null)
      const ids = [...new Set(offers?.items.map(offer => offer.studentId))].filter(id => picked.has(id))
      if (ids.length) setOffered(ids); else onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menaikkan kelas.') }
    finally { setBusy(false) }
  }

  if (offered) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Terapkan harga baru?</DialogTitle><DialogDescription>{offered.length} dari siswa yang naik kelas punya harga berbeda di kelas barunya. Tidak ada yang berubah sampai Anda memilih siswanya.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={onClose}>Tetap harga lama</Button><Button asChild><Link to={offersPage(offered)}>Pilih siswa</Link></Button></DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Kenaikan kelas {preview?.schoolYear ?? ''}</DialogTitle>
          <DialogDescription>Pilih siswa yang naik kelas. Siswa kelas 12 yang dipilih lulus (status keluar). Siswa yang tidak dipilih, atau yang cuti, tetap di kelasnya. Satu siswa hanya bisa naik sekali per tahun ajaran.</DialogDescription>
        </DialogHeader>
        {query.isLoading || !preview ? <Skeleton className="h-48 w-full" /> : preview.students.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Tidak ada siswa yang bisa dinaikkan{preview.alreadyPromoted > 0 ? `: ${preview.alreadyPromoted} siswa sudah naik kelas di tahun ajaran ini` : ''}.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input className="h-9 w-44" placeholder="Cari nama…" aria-label="Cari siswa" value={search} onChange={e => setSearch(e.target.value)} />
              <Button type="button" size="sm" variant="outline" onClick={() => setPicked(new Set([...picked, ...shown.map(student => student.id)]))}>Pilih {search ? 'yang tampil' : 'semua'}</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>Kosongkan</Button>
            </div>
            <ul className="max-h-72 divide-y overflow-auto rounded-md border" aria-label="Siswa yang bisa dinaikkan">
              {shown.map(student => (
                <li key={student.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <Checkbox checked={picked.has(student.id)} onCheckedChange={() => toggle(student.id)} />
                    <span className="min-w-0 flex-1 truncate">{student.name}{student.losesTeacher && <span className="ml-2 text-xs text-amber-700">guru dilepas</span>}</span>
                    <span className="whitespace-nowrap text-xs text-muted-foreground">{student.nextGrade === null ? `${gradeLabel(student.grade)} → lulus` : `${gradeLabel(student.grade)} → ${gradeLabel(student.nextGrade)}`}</span>
                  </label>
                </li>
              ))}
              {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Tidak ada yang cocok.</li>}
            </ul>
            <p className="text-xs text-muted-foreground">{preview.onLeave > 0 && `${preview.onLeave} siswa cuti tidak ikut. `}{preview.alreadyPromoted > 0 && `${preview.alreadyPromoted} siswa sudah naik di tahun ajaran ini.`}</p>
          </div>
        )}
        <DialogFooter className="items-center sm:justify-between">
          <p className="text-sm" aria-live="polite">{picked.size === 0 ? 'Belum ada yang dipilih.' : `${picked.size} dipilih${graduates ? `, ${graduates} lulus` : ''}${losing ? `, ${losing} guru dilepas` : ''}.`}</p>
          <div className="flex gap-2"><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button><Button type="button" onClick={() => void submit()} disabled={busy || picked.size === 0 || !today}>{busy ? 'Menaikkan…' : `Naikkan ${picked.size || ''} siswa`.replace('  ', ' ')}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

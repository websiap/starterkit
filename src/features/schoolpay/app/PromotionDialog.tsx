/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import type { PromotionPreview, PromotionResult, SchoolClass } from '../contract'

const GRADUATE = 'lulus'

/**
 * Year-end move (as usecase/bimbel's promotion, on enrollment rows): pick a class of the active year, pick its students
 * (none at the start), then a class of the next year, or "Lulus". A student gets one class per year.
 */
export function PromotionDialog({ onClose }: { onClose: () => void }) {
  const classes = useQuery<{ yearId: number | null; items: SchoolClass[] }>({ queryKey: ['/api/schoolpay/classes'] })
  const [fromId, setFromId] = useState('')
  const url = `/api/schoolpay/students/promotion?kelas=${fromId}`
  const query = useQuery<PromotionPreview>({ queryKey: [url], enabled: fromId !== '', gcTime: 0, staleTime: 0 })
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [target, setTarget] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = fromId ? query.data : undefined
  const open = (preview?.students ?? []).filter(student => student.movedTo === null || target === GRADUATE)
  const shown = useMemo(() => open.filter(student => `${student.name} ${student.nis}`.toLowerCase().includes(search.trim().toLowerCase())), [open, search])
  const toggle = (id: number) => setPicked((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })

  async function submit() {
    setBusy(true)
    try {
      const body = { fromClassId: Number(fromId), studentIds: [...picked], ...(target === GRADUATE ? { graduate: true } : { toClassId: Number(target) }) }
      const result = await request<PromotionResult>('/api/schoolpay/students/promotion', 'POST', body)
      toast.success(target === GRADUATE ? `${result.graduated} siswa lulus.` : `${result.moved} siswa dipindah ke tahun ajaran ${preview?.toYear?.name ?? ''}.`)
      for (const skipped of result.skipped) toast.error(`${skipped.name}: ${skipped.message}`)
      setPicked(new Set())
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memindahkan.') }
    finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(value) => { if (!value && !busy) onClose() }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Naik / pindah kelas</DialogTitle>
          <DialogDescription>Memindahkan siswa ke kelas di tahun ajaran berikutnya. Pilih kelas asal, centang siswanya, lalu pilih kelas tujuan, atau tandai lulus. Siswa yang tidak dicentang tetap di kelasnya.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="move-from">Kelas asal</Label>
            <Select value={fromId} onValueChange={(value) => { setFromId(value); setPicked(new Set()); setTarget('') }}>
              <SelectTrigger id="move-from" className="w-full"><SelectValue placeholder="Pilih kelas" /></SelectTrigger>
              <SelectContent>{(classes.data?.items ?? []).map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="move-to">Tujuan{preview?.toYear ? ` (${preview.toYear.name})` : ''}</Label>
            <Select value={target} onValueChange={(value) => { setTarget(value); setPicked(new Set()) }} disabled={!preview}>
              <SelectTrigger id="move-to" className="w-full"><SelectValue placeholder="Pilih tujuan" /></SelectTrigger>
              <SelectContent>
                {(preview?.targets ?? []).map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                <SelectItem value={GRADUATE}>Lulus</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {preview && !preview.toYear && <p className="text-sm text-muted-foreground">Tahun ajaran berikutnya belum dibuat; buat dulu di Data sekolah untuk memindahkan siswa. Menandai lulus tetap bisa.</p>}
        {fromId === '' ? null : query.isLoading || !preview ? <Skeleton className="h-40 w-full" /> : open.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Tidak ada siswa aktif yang belum punya kelas di tahun ajaran berikutnya.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input className="h-9 w-44" placeholder="Cari nama atau NIS…" aria-label="Cari siswa" value={search} onChange={e => setSearch(e.target.value)} />
              <Button type="button" size="sm" variant="outline" onClick={() => setPicked(new Set([...picked, ...shown.map(student => student.id)]))}>Pilih {search ? 'yang tampil' : 'semua'}</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>Kosongkan</Button>
            </div>
            <ul className="max-h-64 divide-y overflow-auto rounded-md border" aria-label="Siswa kelas asal">
              {shown.map(student => (
                <li key={student.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <Checkbox checked={picked.has(student.id)} onCheckedChange={() => toggle(student.id)} />
                    <span className="min-w-0 flex-1 truncate">{student.name}</span>
                    <span className="whitespace-nowrap text-xs text-muted-foreground">{student.movedTo ? `sudah di ${student.movedTo}` : student.nis}</span>
                  </label>
                </li>
              ))}
              {shown.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Tidak ada yang cocok.</li>}
            </ul>
          </div>
        )}
        <DialogFooter className="items-center sm:justify-between">
          <p className="text-sm" aria-live="polite">{picked.size === 0 ? 'Belum ada yang dipilih.' : `${picked.size} siswa dipilih.`}</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Tutup</Button>
            <Button type="button" onClick={() => void submit()} disabled={busy || picked.size === 0 || target === ''}>{busy ? 'Menyimpan…' : target === GRADUATE ? 'Tandai lulus' : 'Pindahkan'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

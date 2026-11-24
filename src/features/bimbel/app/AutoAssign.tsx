/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import type { AssignResult, AutoProposal } from '../contract'

/** `Bagi otomatis`: shows the proposal first (a read), then applies it; the server re-checks every pair. */
export function AutoAssign({ branchId, onClose }: { branchId: number; onClose: () => void }) {
  const url = `/api/bimbel/assign/auto?cabang=${branchId}`
  const query = useQuery<AutoProposal>({ queryKey: [url], gcTime: 0, staleTime: 0 })
  const proposal = query.data
  return (
    <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} title="Bagi siswa ke guru otomatis" confirmLabel={`Terapkan ${proposal?.items.length ?? ''}`.trim()}
      description="Siswa tanpa guru dibagi mulai dari jenjang yang gurunya paling sedikit (SMA, SMP, TK, SD), masing-masing ke guru yang cocok dengan siswa paling sedikit."
      onConfirm={async () => {
        if (!proposal?.items.length) throw new Error('Tidak ada yang bisa dibagi.')
        const result = await request<AssignResult>(url, 'POST', { items: proposal.items.map(item => ({ studentId: item.studentId, teacherId: item.teacherId })) })
        toast.success(`${result.assigned} siswa dibagi.`)
        for (const failure of result.failed) toast.error(`${failure.name}: ${failure.message}`)
      }}>
      {query.isLoading ? <p className="text-sm text-muted-foreground">Menghitung…</p> : query.error ? <Alert variant="destructive"><AlertDescription>{query.error.message}</AlertDescription></Alert> : proposal && (
        <div className="space-y-3 text-sm">
          {proposal.items.length === 0 ? <p className="text-muted-foreground">Tidak ada siswa yang bisa dibagi sekarang.</p> : (
            <ul className="max-h-60 divide-y overflow-auto rounded-md border">
              {proposal.items.map(item => <li key={item.studentId} className="flex justify-between gap-3 px-3 py-1.5"><span className="truncate">{item.studentName} <span className="text-xs text-muted-foreground">{item.level}</span></span><span className="whitespace-nowrap font-medium">{item.teacherName}</span></li>)}
            </ul>
          )}
          {proposal.skipped.length > 0 && (
            <div><p className="font-medium">Tidak bisa dibagi ({proposal.skipped.length})</p>
              <ul className="mt-1 space-y-0.5 text-muted-foreground">{proposal.skipped.map(item => <li key={item.studentId}>{item.studentName}: {item.message}</li>)}</ul></div>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}

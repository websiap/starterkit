/** @jsxImportSource react */
import { request } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { fullDate, when } from '../app/format'
import { toast } from '../app/toast'

type Target = { id: string; slot_name: string; officer: string; started_at: number; submitted_at: number }

/** Asks, then deletes a report (a trial, say). `onDeleted` runs after the server has deleted it. */
export function DeleteReport({ report, onClose, onDeleted }: { report: Target | null; onClose: () => void; onDeleted?: () => void }) {
  return <ConfirmDialog open={report !== null} onOpenChange={(open) => { if (!open) onClose() }} title="Hapus laporan ini?" destructive confirmLabel="Hapus permanen"
    description={report ? `Shift ${report.slot_name}, ${fullDate(report.started_at)}, ${report.officer}, dikirim ${when(report.submitted_at)}.` : ''}
    onConfirm={async () => {
      if (!report) return
      await request(`/api/admin/posjaga/reports/${report.id}`, 'DELETE')
      toast.success('Laporan dihapus')
      onDeleted?.()
    }}>
    <ul className="list-disc space-y-1 pl-5 text-left text-sm text-muted-foreground">
      <li>Tamu, kejadian, foto, dan rekaman dari shift ini ikut terhapus dan tidak bisa dikembalikan.</li>
      <li>Tamu dari laporan lain yang dicatat keluar pada shift ini kembali tercatat di dalam.</li>
    </ul>
  </ConfirmDialog>
}

/** @jsxImportSource react */
import Report from '@/features/donations/app/operasional/Report'

export default function Laporan() {
  return <div className="space-y-6">
    <div className="min-w-0 space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Laporan</h1>
      <p className="text-sm text-muted-foreground">Semua kampanye. Untuk satu kampanye, buka Laporan di workspace-nya.</p>
    </div>
    <Report />
  </div>
}

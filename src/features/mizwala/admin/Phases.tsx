/** @jsxImportSource react */
// Fase ibadah: the phase settings, and "Uji di TV" to see each phase on the connected screens for 30 seconds.
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { request } from '@/ui/shared'
import { PHASE_LABELS, type PhaseId } from '../lib/phases'
import type { TickerRow } from '../contract'
import SectionForm from './SectionForm'
import TvPreview from './TvPreview'

const TESTABLE: PhaseId[] = ['menjelang', 'adzan', 'iqomah', 'sholat', 'khutbah', 'tarawih']

export default function PhasesPage() {
  const [busy, setBusy] = useState(false)
  const [values, setValues] = useState<Record<string, unknown> | null>(null)
  const rows = useQuery<{ rows: TickerRow[] }>({ queryKey: ['/api/admin/mizwala/ticker'] }).data?.rows
  const ticker = useMemo(() => (rows ?? []).filter(row => row.enabled).map(({ label, text }) => ({ label, text })), [rows])
  async function test(phase: PhaseId | null) {
    setBusy(true)
    try {
      const { screens } = await request<{ screens: number }>('/api/admin/mizwala/test-phase', 'POST', { phase })
      if (!screens) toast.error('Tidak ada layar yang sedang online.')
      else toast.success(phase ? `${PHASE_LABELS[phase]} tampil di ${screens} layar selama 30 detik.` : `Uji dihentikan di ${screens} layar.`)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengirim.') } finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Fase ibadah</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Layar TV berganti sendiri di sekitar waktu sholat, dihitung di TV dari jam dan jadwal, jadi tetap jalan tanpa internet. Hari Jumat, setelah adzan Dzuhur langsung ke layar khutbah.</p></div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,42%)]">
    <div className="space-y-6">
    <SectionForm sectionId="fase" onValues={setValues} />
    <Card>
      <CardHeader><CardTitle>Uji di TV</CardTitle><CardDescription>Tampilkan satu fase di semua layar yang sedang online selama 30 detik, untuk melihat hasilnya dari shaf. Simpan pengaturan dulu kalau ada yang diubah.</CardDescription></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {TESTABLE.map(phase => <Button key={phase} variant="outline" disabled={busy} onClick={() => void test(phase)}>{PHASE_LABELS[phase]}</Button>)}
        <Button variant="ghost" disabled={busy} onClick={() => void test(null)}>Hentikan uji</Button>
      </CardContent>
    </Card>
    </div>
    <TvPreview settings={values} ticker={ticker} initialPhase="iqomah" />
    </div>
  </div>
}

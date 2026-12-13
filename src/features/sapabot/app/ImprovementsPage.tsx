/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Check, Clock, RefreshCw, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { AutonomyLevel, ImprovementSuggestion } from '../contract'

export default function ImprovementsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'improvements'],
    queryFn: () =>
      request<{
        suggestions: ImprovementSuggestion[]
        lessons: string[]
        autonomy: AutonomyLevel
        nightlyHourWib: number
        nextNightlyAt: number | null
      }>('/api/sapabot/improvements'),
  })
  const [running, setRunning] = useState(false)

  async function runNow() {
    setRunning(true)
    try {
      const res = await request<{ created: number; errors: number }>('/api/sapabot/improvements/run', 'POST', {})
      toast.success(`Deteksi selesai: ${res.created} usulan perbaikan baru ditemukan.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menjalankan deteksi perbaikan.')
    } finally {
      setRunning(false)
    }
  }

  async function apply(id: string) {
    try {
      await request(`/api/sapabot/improvements/${encodeURIComponent(id)}/apply`, 'POST', {})
      toast.success('Perbaikan diterapkan ke SapaBot.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menerapkan perbaikan.')
    }
  }

  async function dismiss(id: string) {
    try {
      await request(`/api/sapabot/improvements/${encodeURIComponent(id)}/dismiss`, 'POST', {})
      toast.success('Usulan diabaikan.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengabaikan usulan.')
    }
  }

  async function setAutonomy(level: AutonomyLevel) {
    try {
      await request('/api/sapabot/improvements/autonomy', 'PUT', { level })
      toast.success(`Mode otonomi diubah ke ${level === 'copilot' ? 'Kopilot' : 'Manual'}.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah mode.')
    }
  }

  async function setNightlyHour(hour: number) {
    try {
      await request('/api/sapabot/improvements/autonomy', 'PUT', { nightlyHourWib: hour })
      toast.success(`Jadwal harian diubah ke ${String(hour).padStart(2, '0')}:00 WIB.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah jam jadwal.')
    }
  }

  async function removeLesson(lesson: string) {
    try {
      await request('/api/sapabot/improvements/lessons/remove', 'POST', { lesson })
      toast.success('Aturan dihapus dari prompt aktif.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus aturan.')
    }
  }

  const suggestions = data?.suggestions ?? []
  const proposed = suggestions.filter(s => s.status === 'proposed')
  const lessons = data?.lessons ?? []
  const autonomy = data?.autonomy ?? 'manual'
  const nightlyHourWib = data?.nightlyHourWib ?? 2
  const nextRunLabel = data?.nextNightlyAt
    ? new Date(data.nextNightlyAt).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }) + ' WIB'
    : `${String(nightlyHourWib).padStart(2, '0')}:00 WIB`

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 border-b pb-2">
        <Button asChild size="sm" variant="ghost">
          <Link to="/app/insights">
            <BarChart3 className="mr-1.5 h-4 w-4" />
            Wawasan Percakapan
          </Link>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <Link to="/app/improvements">
            <Wand2 className="mr-1.5 h-4 w-4" />
            Perbaikan Otomatis
          </Link>
        </Button>
      </div>

      <PageHeader
        title="Perbaikan Otomatis (Flywheel)"
        description="SapaBot mendeteksi celah Basis Pengetahuan dan pelajaran dari intervensi tim agar makin pintar dari waktu ke waktu."
        actions={
          <Button size="sm" onClick={runNow} disabled={running}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            {running ? 'Mendeteksi…' : 'Cari perbaikan sekarang'}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4 text-sm">
        <div className="space-y-1">
          <p className="font-medium">Mode Otonomi & Jadwal Harian</p>
          <p className="text-xs text-muted-foreground">
            Manual menunggu persetujuan Anda. Kopilot otomatis menerapkan pelajaran & draf KB yang sudah lengkap sesuai jadwal harian.
          </p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            <span>
              Jadwal otomatis berikutnya: <strong className="text-foreground">{nextRunLabel}</strong>
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Jam:</span>
            <select
              value={nightlyHourWib}
              onChange={e => setNightlyHour(Number(e.target.value))}
              className="rounded-md border bg-background px-2 py-1 text-xs text-foreground"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00 WIB
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" variant={autonomy === 'manual' ? 'default' : 'outline'} onClick={() => setAutonomy('manual')}>
            Manual
          </Button>
          <Button size="sm" variant={autonomy === 'copilot' ? 'default' : 'outline'} onClick={() => setAutonomy('copilot')}>
            Kopilot
          </Button>
        </div>
      </div>

      {lessons.length > 0 && (
        <div className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">Aturan Operasional Aktif ({lessons.length}/15)</h2>
          <ul className="space-y-1.5 text-sm">
            {lessons.map(lesson => (
              <li key={lesson} className="flex items-center justify-between gap-2 rounded bg-muted/50 px-3 py-1.5">
                <span>{lesson}</span>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => removeLesson(lesson)} aria-label="Hapus aturan">
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">Memuat usulan…</div>
      ) : proposed.length === 0 ? (
        <EmptyState
          icon={Wand2}
          title="Belum ada usulan perbaikan menunggu"
          description="Usulan artikel KB dan aturan baru akan muncul di sini setelah analisis percakapan atau intervensi tim."
        />
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {proposed.map(s => (
            <div key={s.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant={s.kind === 'kb_entry' ? 'secondary' : 'outline'}>
                      {s.kind === 'kb_entry' ? 'Draf KB' : 'Pelajaran Operasional'}
                    </Badge>
                    <span className="font-medium">{s.title}</span>
                  </div>
                  {s.evidence && <p className="text-xs text-muted-foreground">{s.evidence}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => apply(s.id)}>
                    <Check className="mr-1.5 h-3.5 w-3.5" />
                    Terapkan
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => dismiss(s.id)}>
                    Abaikan
                  </Button>
                </div>
              </div>
              {s.kind === 'kb_entry' && typeof s.payload.content === 'string' && (
                <p className="whitespace-pre-wrap rounded bg-muted/50 p-3 text-sm">{s.payload.content}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

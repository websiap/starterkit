/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Clock, RefreshCw, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader, EmptyState } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { Switch } from '@/ui/components/switch'
import { request, type Workspace } from '@/ui/shared'
import type { AutonomyLevel, ImprovementSuggestion } from '../contract'
import { ReportTabs } from './PageTabs'
import { Warning } from './ReplyForm'

export default function ImprovementsPage() {
  /** Only the Pemilik searches, decides, and sets the night: it costs them money and changes what the bot is told. */
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data, isLoading } = useQuery({
    queryKey: ['sapabot', 'improvements'],
    queryFn: () =>
      request<{
        suggestions: ImprovementSuggestion[]
        lessons: string[]
        autonomy: AutonomyLevel
        nightlyAnalysis: boolean
        nightlyHourWib: number
        nextNightlyAt: number | null
        noAi: string | null
      }>('/api/sapabot/improvements'),
  })
  const [running, setRunning] = useState(false)
  const [savingAnalysis, setSavingAnalysis] = useState(false)

  async function runNow() {
    setRunning(true)
    try {
      const res = await request<{ created: number; problem: string | null }>('/api/sapabot/improvements/run', 'POST', {})
      const result = `${res.created} usulan perbaikan baru ditemukan.`
      if (res.problem) toast.warning(`${result} Sebagian belum: ${res.problem}`)
      else toast.success(`Pencarian selesai: ${result}`)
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

  async function setNightlyAnalysis(on: boolean) {
    setSavingAnalysis(true)
    try {
      await request('/api/sapabot/improvements/autonomy', 'PUT', { nightlyAnalysis: on })
      toast.success(on ? 'Analisis malam dinyalakan.' : 'Analisis malam dimatikan.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah analisis malam.')
    } finally {
      setSavingAnalysis(false)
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
  const nightlyAnalysis = data?.nightlyAnalysis ?? false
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
      <ReportTabs />

      <PageHeader
        title="Perbaikan Otomatis (Flywheel)"
        description="AI mencari celah Basis Pengetahuan dan pelajaran dari balasan tim, lalu mengusulkan perbaikan."
        actions={isOwner && (
          <Button size="sm" onClick={runNow} disabled={running}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            {running ? 'Mendeteksi…' : 'Cari perbaikan sekarang'}
          </Button>
        )}
      />

      <div className="divide-y rounded-lg border bg-card text-sm">
        <div className="flex items-start justify-between gap-4 p-4">
          <div className="space-y-1">
            <Name htmlFor={isOwner ? 'nightly-analysis' : undefined}>Analisis otomatis setiap malam</Name>
            <p id="nightly-analysis-cost" className="text-xs text-muted-foreground">
              Memakai kunci AI {isOwner ? 'Anda' : 'Pemilik'} untuk menilai sampai 30 percakapan per malam dan menyusun usulan perbaikan. Ini biasanya
              berbayar. Biayanya masuk Biaya AI, dan analisis berhenti saat batas biaya bulanan tercapai.
            </p>
            {data && !nightlyAnalysis && !data.noAi && (
              <p className="text-xs text-muted-foreground">
                Sekarang mati: tidak ada analisis otomatis.{isOwner && ' Tombol "Cari perbaikan sekarang" dan "Analisis sekarang" tetap bisa dipakai.'}
              </p>
            )}
            {data?.noAi && <Warning>Analisis tidak bisa berjalan sekarang. {data.noAi}</Warning>}
          </div>
          {isOwner ? (
            <Switch
              id="nightly-analysis" className="mt-0.5" aria-describedby="nightly-analysis-cost"
              checked={nightlyAnalysis} disabled={!data || savingAnalysis} onCheckedChange={setNightlyAnalysis}
            />
          ) : <State>{data && (nightlyAnalysis ? 'Menyala' : 'Mati')}</State>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <Name htmlFor={isOwner ? 'nightly-hour' : undefined}>Jam jadwal harian</Name>
            <p className="text-xs text-muted-foreground">
              {nightlyAnalysis ? 'Pada jam ini analisis berjalan, dan pesan' : 'Pada jam ini pesan'} yang lebih dari 90 hari dihapus. Percakapan dengan tiket terbuka tidak dihapus.
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>
                Berikutnya: <strong className="text-foreground">{nextRunLabel}</strong>
              </span>
            </p>
          </div>
          {isOwner ? <select
            id="nightly-hour"
            value={nightlyHourWib}
            onChange={e => setNightlyHour(Number(e.target.value))}
            className="rounded-md border bg-background px-2 py-1 text-xs text-foreground"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00 WIB
              </option>
            ))}
          </select> : <State>{data && `${String(nightlyHourWib).padStart(2, '0')}:00 WIB`}</State>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <p className="font-medium">Mode otonomi</p>
            <p className="text-xs text-muted-foreground">
              Manual menunggu persetujuan {isOwner ? 'Anda' : 'Pemilik'}. Kopilot menerapkan pelajaran dan draf KB yang sudah lengkap setelah analisis malam.
            </p>
            {data && autonomy === 'copilot' && !nightlyAnalysis && (
              <Warning>Kopilot perlu analisis malam. Selama analisis malam mati, Kopilot tidak menerapkan apa pun.</Warning>
            )}
          </div>
          {isOwner ? <div className="flex gap-2">
            <Button size="sm" variant={autonomy === 'manual' ? 'default' : 'outline'} onClick={() => setAutonomy('manual')}>
              Manual
            </Button>
            <Button size="sm" variant={autonomy === 'copilot' ? 'default' : 'outline'} onClick={() => setAutonomy('copilot')}>
              Kopilot
            </Button>
          </div> : <State>{data && (autonomy === 'copilot' ? 'Kopilot' : 'Manual')}</State>}
        </div>
        {!isOwner && <p className="px-4 py-3 text-xs text-muted-foreground">Hanya Pemilik yang bisa mengubah ketiganya, mencari perbaikan, dan memutuskan usulan.</p>}
      </div>

      {lessons.length > 0 && (
        <div className="space-y-2 rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold">Aturan Operasional Aktif ({lessons.length}/15)</h2>
          <ul className="space-y-1.5 text-sm">
            {lessons.map(lesson => (
              <li key={lesson} className="flex items-center justify-between gap-2 rounded bg-muted/50 px-3 py-1.5">
                <span>{lesson}</span>
                {isOwner && (
                  <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => removeLesson(lesson)} aria-label="Hapus aturan">
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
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
          description={nightlyAnalysis
            ? `Usulan artikel KB dan aturan baru muncul di sini setelah analisis malam.${isOwner ? ' Tidak mau menunggu? Tekan "Cari perbaikan sekarang".' : ''}`
            : isOwner
              ? 'Tekan "Cari perbaikan sekarang" untuk mencari usulan artikel KB dan aturan baru.'
              : 'Usulan artikel KB dan aturan baru muncul di sini setelah Pemilik mencarinya.'}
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
                {isOwner ? <div className="flex gap-2">
                  <Button size="sm" onClick={() => apply(s.id)}>
                    <Check className="mr-1.5 h-3.5 w-3.5" />
                    Terapkan
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => dismiss(s.id)}>
                    Abaikan
                  </Button>
                </div> : <Badge variant="secondary">Menunggu Pemilik</Badge>}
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

const Name = ({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) =>
  htmlFor ? <label className="font-medium" htmlFor={htmlFor}>{children}</label> : <p className="font-medium">{children}</p>

/** What the Pemilik chose, for who may only read it. */
const State = ({ children }: { children: ReactNode }) => <span className="shrink-0 font-medium">{children}</span>

/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CHECK_INTERVALS, KEYWORD_MAX, type CheckInterval, type MonitorPanel } from '@/features/monitor/contract'
import { ago, formatDateTime, selectClass } from '@/features/sites/app/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { LOCALE } from '@/locale'

// SPEC section 9: the site page's Pemantauan tab. Checks run from Cloudflare, so they say up or down, not from where.

const percent = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 })
const showPercent = (value: number | null) => value === null ? '-' : `${percent.format(value)}%`
const intervalLabel = (minutes: CheckInterval) => minutes ? `Setiap ${minutes} menit` : 'Mati'

/** How long an incident lasted, or has lasted so far: "12 menit", "3 jam 5 menit". */
function duration(from: string, to: string | null, now = Date.now()) {
  const minutes = Math.max(1, Math.round(((to ? Date.parse(to) : now) - Date.parse(from)) / 60_000))
  if (minutes < 60) return `${minutes} menit`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
  return `${Math.round(hours / 24)} hari`
}

export function MonitorTab({ siteId }: { siteId: number }) {
  const { data: panel } = useQuery<MonitorPanel>({ queryKey: [`/api/sites/${siteId}/monitor`], refetchInterval: 60_000 })
  if (!panel) return <p role="status" className="text-sm text-muted-foreground">Memuat pemantauan…</p>
  return <div className="grid gap-4 lg:grid-cols-2">
    <Card className="min-w-0">
      <CardHeader><CardTitle>Uptime</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <State panel={panel} />
        <dl className="grid gap-2 sm:grid-cols-3 sm:gap-3">
          <Figure label="7 hari">{showPercent(panel.uptime.d7)}</Figure>
          <Figure label="30 hari">{showPercent(panel.uptime.d30)}</Figure>
          <Figure label="Rata-rata respons">{panel.avg_ms === null ? '-' : `${panel.avg_ms} ms`}</Figure>
        </dl>
        <p className="text-xs text-muted-foreground">Diperiksa dari jaringan Cloudflare: hasilnya naik atau turun, bukan dari negara mana.</p>
      </CardContent>
    </Card>
    <Settings key={`${panel.interval}\n${panel.keyword}`} siteId={siteId} panel={panel} />
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader><CardTitle>Insiden</CardTitle></CardHeader>
      <CardContent>
        {panel.incidents.length ? <div className="divide-y text-sm">{panel.incidents.map(incident =>
          <div key={incident.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
            <span className="w-32 shrink-0 text-xs text-muted-foreground">{formatDateTime(incident.started_at)}</span>
            <span className="order-last w-full min-w-0 break-words sm:order-none sm:w-auto sm:flex-1">{incident.problem}</span>
            {incident.ended_at
              ? <Badge variant="secondary">{duration(incident.started_at, incident.ended_at)}</Badge>
              : <Badge variant="destructive">Masih turun · {duration(incident.started_at, null)}</Badge>}
          </div>)}</div>
          : <p className="text-sm text-muted-foreground">Belum ada insiden.</p>}
      </CardContent>
    </Card>
  </div>
}

function State({ panel }: { panel: MonitorPanel }) {
  if (!panel.watched) return <p className="text-muted-foreground">{panel.interval ? 'Tidak diperiksa: situs dijeda atau belum terhubung.' : 'Pemeriksaan uptime dimatikan.'}</p>
  if (!panel.last) return <p className="text-muted-foreground">Belum diperiksa. Pemeriksaan pertama berjalan dalam beberapa menit.</p>
  return <div className="space-y-1">
    <p className="flex flex-wrap items-center gap-2">
      {panel.down_since ? <Badge variant="destructive">Turun</Badge> : panel.last.ok ? <Badge variant="success">Naik</Badge> : <Badge variant="warning">Gagal sekali</Badge>}
      <span className="text-muted-foreground">diperiksa {ago(panel.last.at)}{panel.last.ok ? `, ${panel.last.ms} ms` : ''}</span>
    </p>
    {!panel.last.ok && <p className="break-words text-destructive">Beranda {panel.last.problem}.</p>}
    {panel.down_since && <p className="text-muted-foreground">Turun sejak {formatDateTime(panel.down_since)}.</p>}
  </div>
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-w-0 items-baseline justify-between gap-3 rounded-lg border p-3 sm:block">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-lg font-semibold whitespace-nowrap tabular-nums">{children}</dd>
  </div>
}

function Settings({ siteId, panel }: { siteId: number; panel: MonitorPanel }) {
  const [interval, setInterval] = useState<CheckInterval>(panel.interval)
  const [keyword, setKeyword] = useState(panel.keyword)
  const [saving, setSaving] = useState(false)
  const queryClient = useQueryClient()
  const dirty = interval !== panel.interval || keyword.trim() !== panel.keyword
  async function save() {
    setSaving(true)
    try {
      const next = await request<MonitorPanel>(`/api/sites/${siteId}/monitor`, 'PUT', { interval, keyword })
      queryClient.setQueryData([`/api/sites/${siteId}/monitor`], next)
      toast.success('Pengaturan pemantauan disimpan.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }
  return <Card className="min-w-0">
    <CardHeader><CardTitle>Pengaturan</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="monitor-interval">Periksa beranda</Label>
        <select id="monitor-interval" className={`${selectClass} w-full`} value={interval}
          onChange={(event) => setInterval(Number(event.target.value) as CheckInterval)}>
          {CHECK_INTERVALS.map(minutes => <option key={minutes} value={minutes}>{intervalLabel(minutes)}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Dua kegagalan berturut-turut, yang kedua sekitar semenit kemudian, dicatat sebagai insiden.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="monitor-keyword">Kata kunci (opsional)</Label>
        <Input id="monitor-keyword" value={keyword} maxLength={KEYWORD_MAX} disabled={!interval} placeholder="mis. nama toko"
          onChange={(event) => setKeyword(event.target.value)} />
        <p className="text-xs text-muted-foreground">Bila diisi, beranda dianggap turun kalau kata ini tidak ada di halamannya.</p>
      </div>
      <Button disabled={!dirty || saving} onClick={save}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
    </CardContent>
  </Card>
}

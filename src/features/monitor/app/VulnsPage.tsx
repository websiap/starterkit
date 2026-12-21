/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleArrowUp, ExternalLink, PowerOff, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { SEVERITY_LABEL, type Severity, type VulnComponent, type VulnOverview } from '@/features/monitor/contract'
import type { BatchResult, Site } from '@/features/sites/contract'
import { ago } from '@/features/sites/app/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

// SPEC section 9: installed versions against WPVulnerability. A component the database does not know is listed as
// "Tidak ada data", never as safe.

const VARIANT: Record<Severity, 'destructive' | 'warning' | 'secondary' | 'outline'> = {
  critical: 'destructive', high: 'destructive', medium: 'warning', low: 'secondary', none: 'outline',
}
const KIND: Record<VulnComponent['kind'], string> = { plugin: 'Plugin', theme: 'Tema', core: 'WordPress' }

export default function VulnsPage() {
  const { data, error } = useQuery<VulnOverview>({ queryKey: ['/api/vulns'] })
  return <div className="space-y-6">
    <PageHeader title="Kerentanan" description="Versi yang terpasang dibandingkan dengan database WPVulnerability, diperiksa ulang setiap hari." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
    {data && <>
      <p className="text-sm text-muted-foreground">
        {data.checked_at ? `Data terakhir diambil ${ago(data.checked_at)}.` : 'Belum ada data yang diambil.'}
        {data.pending > 0 && ` ${data.pending} komponen menunggu diperiksa.`}
      </p>
      {data.components.length
        ? <div className="space-y-4">{data.components.map(component => <ComponentCard key={`${component.kind}:${component.slug}`} component={component} />)}</div>
        : <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
          {data.checked_at ? 'Tidak ada kerentanan yang diketahui pada versi yang terpasang.' : 'Kerentanan muncul di sini setelah situs disinkronkan dan diperiksa.'}
        </p>}
      {!!data.unknown.length && <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Tidak ada data</h2>
        <p className="text-sm text-muted-foreground">WPVulnerability tidak mengenal komponen ini, jadi keamanannya tidak diketahui. Biasanya plugin atau tema buatan sendiri atau dari luar WordPress.org.</p>
        <ul className="divide-y text-sm">{data.unknown.map(item => <li key={`${item.kind}:${item.slug}`} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
          <span className="min-w-0 flex-1 break-words">{item.name} <span className="text-muted-foreground">· {KIND[item.kind]}</span></span>
          <span className="shrink-0 text-muted-foreground">{item.sites} situs</span>
        </li>)}</ul>
      </section>}
      <p className="text-xs text-muted-foreground">Data kerentanan dari <a className="underline" href="https://www.wpvulnerability.com/" target="_blank" rel="noreferrer">WPVulnerability</a>.</p>
    </>}
  </div>
}

function ComponentCard({ component }: { component: VulnComponent }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [deactivating, setDeactivating] = useState(false)
  const updatable = component.sites.filter(site => site.update)
  const running = component.sites.filter(site => site.active)
  async function update() {
    try {
      const result = await request<BatchResult>('/api/batches', 'POST', { items: updatable.map(site => ({ site: site.id, kind: component.kind, file: site.file })) })
      navigate(`/app/updates/${result.batch}`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Gagal memulai pembaruan.')
    }
  }
  /** One job per site (the sites page's action), so a site that cannot do it does not stop the others. */
  async function deactivate() {
    const results = await Promise.allSettled(running.map(site => request<Site>(`/api/sites/${site.id}/components`, 'POST', { op: 'deactivate', kind: 'plugin', file: site.file })))
    const failed = results.flatMap((result, index) => result.status === 'rejected'
      ? [`${running[index]!.name}: ${result.reason instanceof Error ? result.reason.message : 'Gagal.'}`] : [])
    if (failed.length < results.length) toast.info(`Menonaktifkan ${component.name}: ${results.length - failed.length} situs sedang dikerjakan.`)
    if (failed.length) toast.error(failed.join('\n'))
    void queryClient.invalidateQueries({ queryKey: ['/api/vulns'] })
  }
  return <section className="min-w-0 rounded-xl border bg-card">
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3">
      <span className="min-w-0 flex-1 break-words font-medium">{component.name}{component.kind !== 'core' && <span className="font-normal text-muted-foreground"> · {KIND[component.kind]}</span>}</span>
      <Badge variant={VARIANT[component.severity]}>{SEVERITY_LABEL[component.severity]}</Badge>
      {component.kind === 'plugin' && <Button size="sm" variant="outline" disabled={!running.length} onClick={() => setDeactivating(true)}><PowerOff />Nonaktifkan</Button>}
      <Button size="sm" disabled={!updatable.length} onClick={() => setConfirming(true)}><CircleArrowUp />Perbarui</Button>
    </header>
    <div className="grid gap-4 p-4 md:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground uppercase">Kerentanan ({component.vulns.length})</h3>
        <ul className="space-y-2 text-sm">{component.vulns.map(vuln => <li key={vuln.id} className="space-y-0.5">
          <p className="break-words">
            <Badge variant={VARIANT[vuln.severity]} className="mr-2">{SEVERITY_LABEL[vuln.severity]}{vuln.score ? ` ${vuln.score}` : ''}</Badge>
            {vuln.link ? <a className="hover:underline" href={vuln.link} target="_blank" rel="noreferrer">{vuln.title}<ExternalLink className="ml-1 inline size-3" /></a> : vuln.title}
          </p>
          <p className="text-xs text-muted-foreground">
            {vuln.fixed ? `Diperbaiki di ${vuln.fixed}` : vuln.unfixed ? 'Belum ada perbaikan' : component.kind === 'core' ? 'Perbarui WordPress' : 'Versi perbaikan tidak disebutkan'}
            {vuln.cve.length ? ` · ${vuln.cve.join(', ')}` : ''}
          </p>
        </li>)}</ul>
      </div>
      <div className="min-w-0 space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground uppercase">Situs ({component.sites.length})</h3>
        <ul className="divide-y text-sm">{component.sites.map(site => <li key={site.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
          <Link className="min-w-0 flex-1 break-words hover:underline" to={`/app/sites/${site.id}`}>{site.name}</Link>
          <span className="shrink-0 whitespace-nowrap text-muted-foreground">{!site.active && 'nonaktif · '}{site.version}{site.update ? <> → <b className="text-foreground">{site.update}</b></> : ' · belum ada pembaruan'}</span>
        </li>)}</ul>
      </div>
    </div>
    <ConfirmDialog open={deactivating} onOpenChange={setDeactivating} title={`Nonaktifkan ${component.name}?`} confirmLabel="Nonaktifkan" onConfirm={deactivate}
      description={`${running.length} situs yang menjalankannya.`}>
      <p className="text-sm text-muted-foreground">Plugin tetap terpasang tetapi tidak berjalan, jadi celahnya tidak bisa dipakai. Fitur situs yang bergantung padanya berhenti sampai plugin diaktifkan lagi. Beranda tiap situs dibuka sebelum dan sesudah; jika menjadi error, Anda diberi tahu.</p>
    </ConfirmDialog>
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={`Perbarui ${component.name}?`} confirmLabel="Perbarui" onConfirm={update}
      description={`${updatable.length} situs, ke versi yang ditawarkan WordPress di tiap situs.`}>
      <p className="text-sm text-muted-foreground">Beranda tiap situs dibuka sebelum dan sesudah pembaruan. Jika beranda yang tadinya normal menjadi error, pembaruan situs itu dihentikan.</p>
      <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>Jagawp belum membuat backup (fitur backup datang di versi 0.5). Pastikan plugin backup di situs sudah berjalan.</span>
      </div>
    </ConfirmDialog>
  </section>
}

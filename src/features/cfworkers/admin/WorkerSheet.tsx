/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, GitBranch } from 'lucide-react'
import { shortAccountName } from '@/features/cf/admin/shared'
import { workerSections } from '@/features/cf/admin/tabs'
import type { Worker, WorkerDetail } from '@/features/cfworkers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'

const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '–')

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-2"><h3 className="text-sm font-medium">{title}</h3>{children}</section>
}
const Row = ({ label, children }: { label: string; children: ReactNode }) =>
  <div className="flex justify-between gap-3 py-1 text-sm"><span className="text-muted-foreground">{label}</span><span className="text-right">{children}</span></div>

/** The Worker detail sheet: read live from Cloudflare when it opens (docs/cf-manager/SPEC.md "Workers"). */
export function WorkerSheet({ worker, onClose }: { worker: Worker | null; onClose: () => void }) {
  const url = worker ? `/api/admin/cfworkers/${worker.account_id}/${encodeURIComponent(worker.name)}` : ''
  const { data: d, error, isFetching } = useQuery<WorkerDetail>({ queryKey: [url], enabled: !!worker })
  return <Sheet open={!!worker} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
      <SheetHeader className="border-b">
        <SheetTitle>{worker?.name}</SheetTitle>
        <SheetDescription title={worker?.account_name}>{worker ? shortAccountName(worker.account_name) : ''} · {isFetching ? 'mengambil dari Cloudflare…' : 'data langsung dari Cloudflare'}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 pb-6">
        {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
        {!d && !error && <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>}
        {d && <>
          {!!d.errors.length && <Alert><AlertDescription>Sebagian data tidak terbaca: {d.errors.join('; ')}</AlertDescription></Alert>}

          <Section title="URL">
            {[...(worker?.domains ?? []).map((h) => `https://${h}`), ...(d.workers_dev ? [d.workers_dev] : [])].map((u) =>
              <a key={u} className="flex items-center gap-1.5 text-sm hover:underline" href={u} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" />{u.replace(/^https:\/\//, '')}</a>)}
            {!worker?.domains.length && !d.workers_dev && <p className="text-sm text-muted-foreground">Tidak ada custom domain, dan workers.dev tidak aktif.</p>}
          </Section>

          {worker && workerSections().map((S) => <S.Component key={S.id} accountId={worker.account_id} workerName={worker.name} />)}

          <Section title="Repo">
            {d.repo ? <div className="space-y-1 text-sm">
              {d.repo.url ? <a className="inline-flex items-center gap-1.5 font-medium hover:underline" href={d.repo.url} target="_blank" rel="noreferrer"><GitBranch className="size-4" />{d.repo.owner}/{d.repo.name}</a>
                : <span className="inline-flex items-center gap-1.5 font-medium"><GitBranch className="size-4" />{d.repo.name}</span>}
              {d.repo.branch && <div className="text-muted-foreground">Branch produksi: {d.repo.branch}</div>}
            </div>
            : !d.canCi ? <p className="text-sm text-muted-foreground">Token akun ini belum punya izin Workers Builds Configuration: Read, jadi repo dan build tidak terbaca. <Link className="underline underline-offset-2" to="/admin/akun">Ganti token</Link>.</p>
            : <p className="text-sm text-muted-foreground">Worker ini tidak terhubung ke repo lewat Workers Builds (misalnya di-deploy dengan wrangler atau GitHub Actions).</p>}
            {!!d.rawTriggers && <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Data trigger mentah (bentuknya belum dikenali)</summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted p-2">{JSON.stringify(d.rawTriggers, null, 2)}</pre></details>}
          </Section>

          {d.builds && <Section title="Build terakhir">
            {d.builds.length ? <ul className="divide-y rounded-md border text-sm">{d.builds.map((b) => <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <Badge variant={b.outcome === 'success' ? 'success' : b.outcome === 'fail' || b.outcome === 'failure' ? 'destructive' : 'secondary'}>{b.outcome ?? b.status ?? '?'}</Badge>
              {b.branch && <span className="font-mono text-xs">{b.branch}</span>}
              {b.commit && <span className="font-mono text-xs text-muted-foreground">{b.commit.slice(0, 7)}</span>}
              {b.message && <span className="truncate text-muted-foreground">{b.message}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{when(b.created_on)}</span>
            </li>)}</ul> : <p className="text-sm text-muted-foreground">Belum ada build dalam 90 hari terakhir.</p>}
          </Section>}

          <Section title="Deployment aktif">
            {d.deployment ? <div className="rounded-md border px-3 py-1">
              <Row label="Waktu">{when(d.deployment.created_on)}</Row>
              <Row label="Oleh">{d.deployment.author_email ?? '–'}</Row>
              <Row label="Lewat">{d.deployment.source ?? '–'}</Row>
              {d.deployment.message && <Row label="Pesan">{d.deployment.message}</Row>}
              <Row label="Versi">{d.deployment.versions.map((v) => `${v.version_id.slice(0, 8)} (${v.percentage}%)`).join(', ') || '–'}</Row>
            </div> : <p className="text-sm text-muted-foreground">–</p>}
          </Section>

          {!!d.versions?.length && <Section title="Versi terakhir">
            <ul className="divide-y rounded-md border text-sm">{d.versions.map((v) => <li key={v.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="font-mono text-xs">{v.number != null ? `#${v.number}` : v.id.slice(0, 8)}</span>
              <span className="text-muted-foreground">{v.author_email ?? '–'} · {v.source ?? '–'}</span>
              {v.message && <span className="truncate">{v.message}</span>}
              <span className="ml-auto text-xs text-muted-foreground">{when(v.created_on)}</span>
            </li>)}</ul>
          </Section>}

          {d.settings && <Section title="Pengaturan">
            <div className="rounded-md border px-3 py-1">
              <Row label="Compatibility date">{d.settings.compatibility_date ?? '–'}</Row>
              <Row label="Compatibility flags">{d.settings.compatibility_flags.join(', ') || '–'}</Row>
              <Row label="Usage model">{d.settings.usage_model ?? '–'}</Row>
              <Row label="Placement">{d.settings.placement ?? 'default'}</Row>
              <Row label="Observability">{d.settings.observability == null ? '–' : d.settings.observability ? 'aktif' : 'mati'}</Row>
              <Row label="Logpush">{d.settings.logpush == null ? '–' : d.settings.logpush ? 'aktif' : 'mati'}</Row>
              <Row label="Cron">{d.schedules?.join(', ') || '–'}</Row>
            </div>
            <div className="text-sm font-medium">Bindings</div>
            {d.settings.bindings.length ? <ul className="flex flex-wrap gap-1.5">{d.settings.bindings.map((b) => <li key={`${b.type}:${b.name}`}><Badge variant="outline"><span className="font-mono">{b.name}</span><span className="text-muted-foreground">{b.type}</span></Badge></li>)}</ul>
              : <p className="text-sm text-muted-foreground">Tidak ada binding.</p>}
            <p className="text-xs text-muted-foreground">Secret ditampilkan hanya namanya; nilainya tidak pernah dibaca.</p>
          </Section>}
        </>}
      </div>
    </SheetContent>
  </Sheet>
}

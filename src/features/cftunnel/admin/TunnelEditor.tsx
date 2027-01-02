/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Eye, HardDrive, Minus, Pencil, Plus, RefreshCw, Trash2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CopyButton, shortAccountName } from '@/features/cf/admin/shared'
import { zoneFor, type DnsAction, type Plan, type Rule, type SaveResult, type TunnelConfig } from '@/features/cftunnel/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PageHeader } from '@/ui/page'
import { queryClient, request, RequestError, useUnsaved } from '@/ui/shared'
import { StatusBadge } from './TunnelIndex'

/** A rule as the editor holds it: the hostname split into subdomain and zone (zone '' keeps a hostname outside them). */
type Row = { key: number; sub: string; zone: string; path: string; service: string; extra?: Record<string, unknown> }
let keys = 0

function toRows(cfg: TunnelConfig): Row[] {
  return cfg.ingress.map((r) => {
    const z = zoneFor(cfg.zones, r.hostname)
    return { key: ++keys, sub: z ? (r.hostname === z.name ? '' : r.hostname.slice(0, -z.name.length - 1)) : r.hostname, zone: z?.zone_id ?? '', path: r.path, service: r.service, extra: r.extra }
  })
}
const hostOf = (row: Row, cfg: TunnelConfig) => {
  const zone = cfg.zones.find((z) => z.zone_id === row.zone)
  return (zone ? (row.sub.trim() ? `${row.sub.trim()}.${zone.name}` : zone.name) : row.sub.trim()).toLowerCase()
}
const EXTERNAL_ZONE = '__external__'

/** /admin/tunnel/:account/:tunnel: the ingress editor (docs/cf-manager/SPEC.md "Tunnel"). */
export default function TunnelEditor() {
  const { account = '', tunnel = '' } = useParams()
  const url = `/api/admin/cftunnel/${account}/${tunnel}`
  const { data: cfg, error, refetch, isFetching } = useQuery<TunnelConfig>({ queryKey: [url] })
  const [rows, setRows] = useState<Row[]>([])
  const [catchAll, setCatchAll] = useState('')
  const [manageDns, setManageDns] = useState(true)
  const [dirty, setDirty] = useState(false)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [problem, setProblem] = useState<{ message: string; conflict: boolean } | null>(null)

  function reset(c: TunnelConfig) {
    setRows(toRows(c)); setCatchAll(c.catchAll.service); setManageDns(c.autoDns); setDirty(false); setPlan(null); setProblem(null)
  }
  useEffect(() => { if (cfg) reset(cfg) }, [cfg])
  useUnsaved(dirty, false)

  const ro = !cfg?.canEdit
  const change = (fn: (rows: Row[]) => Row[]) => { setRows(fn); setDirty(true) }
  const update = (key: number, patch: Partial<Row>) => change((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const move = (i: number, d: number) => change((rs) => { const next = [...rs]; const [r] = next.splice(i, 1); next.splice(i + d, 0, r!); return next })
  const body = () => ({
    version: cfg!.version, manageDns: manageDns && cfg!.canDns,
    ingress: rows.map((r): Rule => ({ hostname: hostOf(r, cfg!), path: r.path.trim(), service: r.service.trim(), ...(r.extra ? { extra: r.extra } : {}) })),
    catchAll: { service: catchAll.trim(), ...(cfg!.catchAll.extra ? { extra: cfg!.catchAll.extra } : {}) },
  })
  const fail = (e: Error) => setProblem({ message: e.message, conflict: e instanceof RequestError && e.status === 409 })

  const preview = useMutation({ mutationFn: () => request<Plan>(`${url}/preview`, 'POST', body()), onSuccess: (p) => { setProblem(null); setPlan(p) }, onError: (e) => { setPlan(null); fail(e) } })
  const save = useMutation({
    mutationFn: () => request<SaveResult>(url, 'PUT', body()),
    onSuccess: (result) => {
      const n = (op: DnsAction['op']) => result.dns.filter((d) => d.op === op && d.done).length
      const failed = result.dns.filter((d) => d.error)
      toast.success(`Tersimpan (versi ${result.version ?? '–'})${result.dns.length ? ` · ${n('create')} DNS dibuat, ${n('repoint')} diarahkan ulang, ${n('delete')} dihapus` : ''}`)
      if (failed.length) toast.error(`DNS gagal: ${failed.map((d) => `${d.hostname} (${d.error})`).join('; ')}${failed.some((d) => d.op !== 'delete') ? ' Untuk mencoba lagi: hapus hostname itu, simpan, lalu tambahkan lagi.' : ''}`)
      setPlan(null); setDirty(false)
      void queryClient.invalidateQueries({ queryKey: [url] })
    },
    onError: fail,
  })

  return <div className="space-y-6 pb-20">
    <PageHeader back={{ to: '/admin/tunnel', label: 'Semua tunnel' }}
      title={cfg ? <span className="flex flex-wrap items-center gap-2">{cfg.tunnel.name}<StatusBadge status={cfg.tunnel.status} conns={cfg.tunnel.conns} /></span> : <Skeleton className="h-8 w-56" />}
      description={cfg ? <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span title={cfg.tunnel.account_name}>{shortAccountName(cfg.tunnel.account_name)}</span> · <span className="inline-flex items-center gap-0.5 font-mono text-xs">{cfg.tunnel.tunnel_id}<CopyButton text={cfg.tunnel.tunnel_id} label="Salin ID tunnel" successMessage="ID tunnel disalin" /></span> · {isFetching ? 'mengambil konfigurasi…' : `versi ${cfg.version ?? '–'}, diambil langsung`}</span> : undefined}
      actions={<Button variant="outline" disabled={isFetching} onClick={() => void refetch()}><RefreshCw />Muat ulang</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {cfg?.reason && <Alert><HardDrive /><AlertDescription>{cfg.reason}</AlertDescription></Alert>}
    {problem && !plan && <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">{problem.message}
      {problem.conflict && <Button size="sm" variant="outline" onClick={() => void refetch().then((r) => r.data && reset(r.data))}><RefreshCw />Muat ulang</Button>}</AlertDescription></Alert>}

    {cfg && <Card className="gap-0 py-0">
      {!ro && <label className="flex flex-wrap items-center gap-2 border-b px-5 py-3 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={manageDns && cfg.canDns} disabled={!cfg.canDns} onChange={(e) => setManageDns(e.target.checked)} />
        <span className="font-medium">Kelola DNS otomatis</span>
        <span className="text-xs text-muted-foreground">{cfg.canDns ? 'hostname baru → CNAME proxied ke tunnel ini; hostname dihapus → CNAME dihapus hanya jika masih mengarah ke tunnel ini' : 'token kurang izin DNS'}</span>
      </label>}
      <div className="sm:hidden">
        {rows.length > 0 ? <ul role="list" className="divide-y">
          {rows.map((r, i) => <li key={r.key} className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">Route #{i + 1}</span>
              {!ro && <div className="-my-1 -mr-1.5 flex items-center">
                <Button variant="ghost" size="icon" className="size-8" aria-label="Naik" disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Turun" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Hapus route ${i + 1}`} onClick={() => change((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 /></Button>
              </div>}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">Hostname</div>
              <div className="space-y-1.5">
                <Input className="h-9 w-full" placeholder="(apex)" aria-label={`Subdomain route ${i + 1}`} value={r.sub} disabled={ro} onChange={(e) => update(r.key, { sub: e.target.value })} />
                {(r.zone || cfg.zones.length > 0) && <Select value={r.zone || EXTERNAL_ZONE} disabled={ro} onValueChange={(v) => update(r.key, { zone: v === EXTERNAL_ZONE ? '' : v })}>
                  <SelectTrigger className="h-9 w-full" aria-label={`Domain route ${i + 1}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {!r.zone && <SelectItem value={EXTERNAL_ZONE}>(di luar akun)</SelectItem>}
                    {cfg.zones.map((z) => <SelectItem key={z.zone_id} value={z.zone_id}>{z.name}</SelectItem>)}
                  </SelectContent>
                </Select>}
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">Path</div>
              <Input className="h-9 w-full font-mono text-xs" placeholder="–" aria-label={`Path route ${i + 1}`} value={r.path} disabled={ro} onChange={(e) => update(r.key, { path: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs text-muted-foreground">Service</div>
              <Input className="h-9 w-full font-mono text-xs" aria-label={`Service route ${i + 1}`} value={r.service} disabled={ro} onChange={(e) => update(r.key, { service: e.target.value })} />
            </div>
          </li>)}
        </ul> : <div className="px-4 py-8 text-center text-sm text-muted-foreground">Belum ada route. Semua permintaan jatuh ke catch-all.</div>}
      </div>
      <div className="hidden sm:block"><Table>
        <TableHeader><TableRow><TableHead className="w-8">#</TableHead><TableHead>Hostname</TableHead><TableHead>Path</TableHead><TableHead>Service</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {rows.map((r, i) => <TableRow key={r.key}>
            <TableCell className="text-xs text-muted-foreground tabular-nums">{i + 1}</TableCell>
            <TableCell><div className="flex items-center gap-1">
              <Input className="h-8 w-36" placeholder="(apex)" aria-label={`Subdomain route ${i + 1}`} value={r.sub} disabled={ro} onChange={(e) => update(r.key, { sub: e.target.value })} />
              {r.zone || cfg.zones.length ? <>
                <span className="text-muted-foreground">.</span>
                <Select value={r.zone || EXTERNAL_ZONE} disabled={ro} onValueChange={(v) => update(r.key, { zone: v === EXTERNAL_ZONE ? '' : v })}>
                  <SelectTrigger size="sm" className="min-w-36" aria-label={`Domain route ${i + 1}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {!r.zone && <SelectItem value={EXTERNAL_ZONE}>(di luar akun)</SelectItem>}
                    {cfg.zones.map((z) => <SelectItem key={z.zone_id} value={z.zone_id}>{z.name}</SelectItem>)}
                  </SelectContent>
                </Select></> : null}
            </div></TableCell>
            <TableCell><Input className="h-8 w-28 font-mono text-xs" placeholder="–" aria-label={`Path route ${i + 1}`} value={r.path} disabled={ro} onChange={(e) => update(r.key, { path: e.target.value })} /></TableCell>
            <TableCell><Input className="h-8 min-w-56 font-mono text-xs" aria-label={`Service route ${i + 1}`} value={r.service} disabled={ro} onChange={(e) => update(r.key, { service: e.target.value })} /></TableCell>
            <TableCell className="text-right whitespace-nowrap">{!ro && <>
              <Button variant="ghost" size="icon" className="size-8" aria-label="Naik" disabled={!i} onClick={() => move(i, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon" className="size-8" aria-label="Turun" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
              <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Hapus route ${i + 1}`} onClick={() => change((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 /></Button>
            </>}</TableCell>
          </TableRow>)}
          {!rows.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Belum ada route. Semua permintaan jatuh ke catch-all.</TableCell></TableRow>}
        </TableBody>
      </Table></div>
      {!ro && <div className="border-t px-5 py-2"><Button variant="ghost" size="sm" disabled={!cfg.zones.length}
        onClick={() => change((rs) => [...rs, { key: ++keys, sub: '', zone: cfg.zones[0]!.zone_id, path: '', service: 'http://localhost:8080' }])}><Plus />Tambah route</Button></div>}
      <div className="flex flex-wrap items-center gap-3 border-t bg-muted/30 px-5 py-3 text-sm">
        <span className="text-muted-foreground">Selain yang di atas</span>
        <Input className="h-8 max-w-64 font-mono text-xs" aria-label="Catch-all" value={catchAll} disabled={ro} onChange={(e) => { setCatchAll(e.target.value); setDirty(true) }} />
        <span className="text-xs text-muted-foreground">catch-all, selalu baris terakhir</span>
      </div>
    </Card>}

    {dirty && cfg && !ro && <div className="sticky bottom-4 flex items-center justify-between gap-3 rounded-xl border bg-popover px-4 py-3 shadow-lg">
      <span className="text-sm">Ada perubahan yang belum disimpan</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => reset(cfg)}>Buang</Button>
        <Button size="sm" disabled={preview.isPending} onClick={() => preview.mutate()}><Eye />{preview.isPending ? 'Memeriksa…' : 'Periksa & simpan'}</Button>
      </div>
    </div>}

    <Dialog open={plan !== null} onOpenChange={(open) => { if (!open && !save.isPending) setPlan(null) }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Periksa perubahan</DialogTitle><DialogDescription>{cfg?.tunnel.name} · versi {cfg?.version ?? '–'} saat dibuka. Seluruh daftar route dikirim ulang ke Cloudflare.</DialogDescription></DialogHeader>
        {plan && <PlanView plan={plan} manageDns={manageDns && !!cfg?.canDns} />}
        {problem && <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">{problem.message}
          {problem.conflict && <Button size="sm" variant="outline" onClick={() => void refetch().then((r) => r.data && reset(r.data))}><RefreshCw />Muat ulang</Button>}</AlertDescription></Alert>}
        <DialogFooter>
          <Button variant="outline" disabled={save.isPending} onClick={() => setPlan(null)}>Kembali mengedit</Button>
          <Button disabled={save.isPending || !!problem} onClick={() => save.mutate()}>{save.isPending ? 'Menyimpan…' : 'Simpan ke Cloudflare'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}

function Line({ icon: Icon, tone, text, note }: { icon: LucideIcon; tone: string; text: string; note?: string | null }) {
  return <li className="flex items-start gap-2 text-sm"><Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} /><span><span className="font-mono text-xs">{text}</span>{note && <span className="text-muted-foreground"> {note}</span>}</span></li>
}

const DNS_LINE: Record<DnsAction['op'], [LucideIcon, string, string]> = {
  create: [Plus, 'text-success', 'Buat'], repoint: [Pencil, 'text-warning', 'Arahkan ulang'], delete: [Trash2, 'text-destructive', 'Hapus'], skip: [Minus, 'text-muted-foreground', 'Lewati'],
}

function PlanView({ plan, manageDns }: { plan: Plan; manageDns: boolean }) {
  const routes = plan.added.length + plan.changed.length + plan.removed.length + (plan.catchAll ? 1 : 0)
  return <div className="space-y-4">
    <div className="space-y-2">
      <div className="text-sm font-medium">Route ({routes} perubahan{plan.orderChanged ? ', urutan berubah' : ''})</div>
      <ul className="space-y-1">
        {plan.added.map((r) => <Line key={`a${r.hostname}${r.path}`} icon={Plus} tone="text-success" text={`${r.hostname}${r.path}`} note={`→ ${r.service}`} />)}
        {plan.changed.map((c) => <Line key={`c${c.after.hostname}${c.after.path}`} icon={Pencil} tone="text-warning" text={`${c.after.hostname}${c.after.path}`} note={`${c.before.service} → ${c.after.service}`} />)}
        {plan.removed.map((r) => <Line key={`r${r.hostname}${r.path}`} icon={Minus} tone="text-destructive" text={`${r.hostname}${r.path}`} note="dihapus" />)}
        {plan.catchAll && <Line icon={Pencil} tone="text-warning" text="catch-all" note={`${plan.catchAll.before} → ${plan.catchAll.after}`} />}
        {!routes && <li className="text-sm text-muted-foreground">{plan.orderChanged ? 'Hanya urutan yang berubah.' : 'Tidak ada perubahan route.'}</li>}
      </ul>
    </div>
    <div className="space-y-2">
      <div className="text-sm font-medium">DNS {!manageDns && <span className="font-normal text-muted-foreground">(otomatis dimatikan)</span>}</div>
      <ul className="space-y-1">
        {plan.dns.map((d) => { const [icon, tone, verb] = DNS_LINE[d.op]; return <Line key={`${d.op}${d.hostname}`} icon={icon} tone={tone} text={`${verb} ${d.hostname}`} note={`${d.current ? `(${d.current}) ` : ''}${d.note}`} /> })}
        {!plan.dns.length && <li className="text-sm text-muted-foreground">Tidak ada perubahan DNS.</li>}
      </ul>
    </div>
    <p className="text-xs text-muted-foreground">Semua perubahan dicatat di Aktivitas (isi sebelum dan sesudah) selama 90 hari.</p>
  </div>
}

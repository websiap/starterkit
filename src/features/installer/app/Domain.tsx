/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, CircleAlert, ExternalLink, Globe, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { ACCOUNT_ID, WORKER_NAME, type InstallerConfig } from '../contract'
import { relayClient, type Cf } from '../deploy/cloudflare'
import { attachDomain, hostnameIn, listDomains, listZones, syncCustomDomain, type WorkerDomain, type Zone } from '../deploy/domain'
import { forgetConnection, rememberConnection, restoreConnection, type Connection } from '../deploy/oauth'
import { Connect, getJson } from './Connect'

// `/app/domain?account=&worker=`: attaches a custom domain of the member's own Cloudflare account to an installed app,
// through the relay with their token. The installer keeps the verified display address, not the token.
export default function Domain() {
  const params = new URLSearchParams(location.search)
  const accountId = params.get('account') ?? ''
  const workerName = params.get('worker') ?? ''
  const valid = ACCOUNT_ID.test(accountId) && WORKER_NAME.test(workerName)
  const queryClient = useQueryClient()
  const [config, setConfig] = useState<InstallerConfig | null>(null)
  const [connection, setConnection] = useState<Connection | null>(() => restoreConnection()?.connection ?? null)
  const [zones, setZones] = useState<Zone[] | undefined>(undefined)
  const [domains, setDomains] = useState<WorkerDomain[]>([])
  const [zoneId, setZoneId] = useState('')
  const [prefix, setPrefix] = useState('')
  const [error, setError] = useState('')
  const [added, setAdded] = useState('')
  const [busy, setBusy] = useState(false)
  const cf = useMemo(() => connection ? relayClient(connection.token) : null, [connection])
  const zone = zones?.find(entry => entry.id === zoneId)
  const preview = useMemo(() => { try { return zone ? hostnameIn(zone, prefix) : '' } catch { return '' } }, [zone, prefix])

  useEffect(() => { getJson<InstallerConfig>('/api/installer/config').then(setConfig, (reason: Error) => setError(reason.message)) }, [])

  async function syncDomain(token: string) {
    const saved = await syncCustomDomain(token, accountId, workerName).catch(() => null)
    if (saved) void queryClient.invalidateQueries({ queryKey: ['/api/installations'] })
  }

  async function load(cf: Cf) {
    setBusy(true)
    setError('')
    try {
      const [found, attached] = await Promise.all([listZones(cf, accountId), listDomains(cf, accountId, workerName)])
      setZones(found)
      setDomains(attached)
      setZoneId(current => found.some(entry => entry.id === current) ? current : found[0]?.id ?? '')
    } catch (reason) {
      setZones(undefined)
      setError(reason instanceof Error ? reason.message : 'Gagal membaca akun Cloudflare.')
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!cf || !connection || !valid) return
    rememberConnection(connection, accountId)
    void syncDomain(connection.token)
    void load(cf)
  }, [cf])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!cf || !zone || !connection) return
    setBusy(true)
    setError('')
    setAdded('')
    try {
      const hostname = await attachDomain(cf, accountId, workerName, zone, prefix)
      setAdded(hostname)
      setPrefix('')
      await Promise.all([syncDomain(connection.token), listDomains(cf, accountId, workerName).then(setDomains)])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Gagal memasang domain.')
    } finally { setBusy(false) }
  }

  return <div className="max-w-2xl space-y-6">
    <Button asChild variant="ghost" size="sm"><Link to="/app"><ArrowLeft />Aplikasi saya</Link></Button>
    <header className="space-y-2">
      <h1 className="text-3xl font-semibold tracking-tight">Domain {workerName}</h1>
      <p className="text-muted-foreground">Pasang domain Anda sendiri untuk aplikasi ini. Domainnya harus sudah ada di akun Cloudflare yang sama (nameserver sudah diarahkan ke Cloudflare). Cloudflare membuat catatan DNS dan sertifikat HTTPS-nya. Alamat workers.dev tetap aktif.</p>
    </header>

    {!valid ? <Alert variant="destructive"><CircleAlert /><AlertDescription>Alamat halaman ini tidak lengkap. Buka dari Aplikasi saya.</AlertDescription></Alert>
      : error ? <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Gagal</AlertTitle><AlertDescription>{error} Domain butuh API token dengan izin Zone read, DNS edit, dan Workers Routes edit; token dari halaman pemasangan tidak cukup.</AlertDescription></Alert>
      : added ? <Alert role="status"><CheckCircle2 /><AlertTitle>Domain terpasang</AlertTitle><AlertDescription><a className="underline" href={`https://${added}`} target="_blank" rel="noreferrer">{added}</a>. Sertifikat HTTPS bisa butuh beberapa menit sebelum alamat ini terbuka.</AlertDescription></Alert>
      : null}

    {valid && <Card>
      <CardHeader>
        <CardTitle>{!connection ? 'Hubungkan Cloudflare' : 'Pasang domain'}</CardTitle>
        <CardDescription>{!connection ? 'Domain dipasang di akun Anda dengan token Anda; token tidak disimpan installer.'
          : zones && !zones.length ? 'Akun ini belum punya domain aktif di Cloudflare. Tambahkan domainnya di dasbor Cloudflare dulu.'
          : null}</CardDescription>
      </CardHeader>
      {!connection && config && <Connect domain config={config} onConnected={setConnection} busy={busy} setBusy={setBusy}
        resume={{ app: '', worker: '', returnTo: `/app/domain?account=${accountId}&worker=${workerName}` }} />}
      {connection && busy && !zones && <CardContent><Loader2 className="animate-spin" /></CardContent>}
      {connection && zones && zones.length > 0 && <form onSubmit={submit}>
        <CardContent className="space-y-4">
          {domains.length > 0 && <ul className="space-y-1 text-sm">
            {domains.map(entry => <li key={entry.id} className="flex items-center gap-2"><Globe className="size-4" />
              <a className="underline" href={`https://${entry.hostname}`} target="_blank" rel="noreferrer">{entry.hostname}</a><ExternalLink className="size-3" /></li>)}
          </ul>}
          <div className="space-y-2">
            <Label htmlFor="zone">Domain utama</Label>
            <Select value={zoneId} onValueChange={setZoneId}>
              <SelectTrigger id="zone"><SelectValue /></SelectTrigger>
              <SelectContent>{zones.map(entry => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="prefix">Subdomain (opsional)</Label>
            <Input id="prefix" value={prefix} onChange={event => setPrefix(event.target.value)} placeholder="toko" autoComplete="off" aria-describedby="prefix-help" />
            <p id="prefix-help" className="text-xs text-muted-foreground">{preview ? <>Aplikasi akan terbuka di <code>https://{preview}</code>.</> : 'Kosongkan untuk memakai domain utama.'} Bila alamat itu sudah punya catatan DNS lain, Cloudflare menolaknya; hapus catatan itu dulu di dasbor.</p>
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !zone}>{busy ? <Loader2 className="animate-spin" /> : <Globe />}Pasang domain</Button>
          <Button type="button" variant="ghost" onClick={() => { forgetConnection(); setConnection(null); setZones(undefined); setDomains([]); setError(''); setAdded('') }}>Ganti akun atau token</Button>
        </CardFooter>
      </form>}
      {connection && !busy && !zones && <CardFooter><Button variant="ghost" onClick={() => { forgetConnection(); setConnection(null); setError('') }}>Ganti akun atau token</Button></CardFooter>}
    </Card>}
  </div>
}

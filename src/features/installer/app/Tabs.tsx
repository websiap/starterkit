/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Clock, DatabaseBackup, Download, ExternalLink, Globe, KeyRound, Loader2, RefreshCw, UserRoundPlus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { canExportBackup, canRecoverAdmin, CODE, kitNamespaceTitle, WORKERS_DEV_HOST, type Installation, type Probe } from '../contract'
import { relayClient } from '../deploy/cloudflare'
import { activeToken } from '../deploy/connections'
import { attachDomain, hostnameIn, listDomains, listZones, syncCustomDomain, type WorkerDomain, type Zone } from '../deploy/domain'
import { readKit, setupLink } from '../deploy/kit'
import { recoveryKit, type KitData } from '../deploy/secrets'
import { NeedsToken } from './Accounts'
import { CopyButton, download, useConnections } from './Connect'

// The tabs of an app's sheet that act on Cloudflare with the member's token: Domain, Kit, and Admin.

export const sheetPath = (installation: Installation, tab: string) => `/app?view=${installation.id}&tab=${tab}`

/** The token of the installation's account, kept in step with the store (null when none is active). */
function useToken(installation: Installation) {
  useConnections()
  return activeToken(installation.account_id)
}

export function DomainTab({ installation }: { installation: Installation }) {
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Pasang domain dari akun Cloudflare yang sama (nameserver-nya sudah diarahkan ke Cloudflare). Alamat workers.dev tetap aktif; menghapus domain dilakukan di dasbor Cloudflare.</p>
    <NeedsToken accountId={installation.account_id} accountName={installation.account_name} need="zone" returnTo={sheetPath(installation, 'domain')}>
      <DomainForm installation={installation} />
    </NeedsToken>
  </div>
}

function DomainForm({ installation }: { installation: Installation }) {
  const { account_id: accountId, worker_name: workerName } = installation
  const token = useToken(installation)!
  const queryClient = useQueryClient()
  const cf = useMemo(() => relayClient(token), [token])
  const [zones, setZones] = useState<Zone[] | undefined>(undefined)
  const [domains, setDomains] = useState<WorkerDomain[]>([])
  const [zoneId, setZoneId] = useState('')
  const [prefix, setPrefix] = useState('')
  const [error, setError] = useState('')
  const [added, setAdded] = useState('')
  const [busy, setBusy] = useState(false)
  const zone = zones?.find(entry => entry.id === zoneId)
  const [preview, invalid] = useMemo(() => {
    if (!zone) return ['', '']
    try { return [hostnameIn(zone, prefix), ''] } catch (reason) { return ['', reason instanceof Error ? reason.message : ''] }
  }, [zone, prefix])
  const shown = added && !domains.some(entry => entry.hostname === added) ? [...domains, { id: added, hostname: added, zoneName: zone?.name ?? '' }] : domains

  async function syncDomain() {
    const saved = await syncCustomDomain(token, accountId, workerName).catch(() => null)
    if (saved) void queryClient.invalidateQueries({ queryKey: ['/api/installations'] })
  }

  useEffect(() => {
    let current = true
    setBusy(true)
    setError('')
    Promise.all([listZones(cf, accountId), listDomains(cf, accountId, workerName)]).then(([found, attached]) => {
      if (!current) return
      setZones(found)
      setDomains(attached)
      setZoneId(found[0]?.id ?? '')
    }, (reason: Error) => { if (current) setError(reason.message) }).finally(() => { if (current) setBusy(false) })
    void syncDomain()
    return () => { current = false }
  }, [cf])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!zone) return
    setBusy(true)
    setError('')
    setAdded('')
    try {
      const hostname = await attachDomain(cf, accountId, workerName, zone, prefix)
      setAdded(hostname)
      setPrefix('')
      await Promise.all([syncDomain(), listDomains(cf, accountId, workerName).then(setDomains)])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Gagal memasang domain.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-4">
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Gagal</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
    {shown.length > 0 && <section className="rounded-lg border bg-card">
      <h3 className="border-b px-4 py-3 text-sm font-medium">Domain terpasang</h3>
      <ul className="divide-y text-sm">{shown.map(entry => <li key={entry.id} className="flex items-start gap-2 px-4 py-2.5">
        <Globe className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <a className="inline-flex items-center gap-1 break-all underline" href={`https://${entry.hostname}`} target="_blank" rel="noreferrer">{entry.hostname}<ExternalLink className="size-3 shrink-0" /></a>
            {entry.hostname === added && <Badge variant="success">Baru</Badge>}
          </div>
          {entry.hostname === added && <p role="status" className="mt-1 text-xs text-muted-foreground">Sertifikat HTTPS bisa butuh beberapa menit sebelum alamat ini terbuka.</p>}
        </div>
      </li>)}</ul>
    </section>}
    {!zones ? busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memuat daftar domain…</p>
      : !zones.length ? <p className="text-sm text-muted-foreground">Akun ini belum punya domain aktif di Cloudflare. Tambahkan domainnya di dasbor Cloudflare dulu.</p>
      : <form className="space-y-3" onSubmit={submit}>
        <h3 className="text-sm font-medium">Tambah domain</h3>
        <div className="space-y-2">
          <Label htmlFor="prefix">Alamat domain</Label>
          <div className="flex flex-col overflow-hidden rounded-md border border-input shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 sm:h-9 sm:flex-row dark:bg-input/30">
            <Input id="prefix" className="h-10 min-w-0 flex-1 rounded-none border-0 shadow-none focus-visible:ring-0 sm:h-full sm:text-right dark:bg-transparent" value={prefix} onChange={event => setPrefix(event.target.value)} placeholder="toko" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" aria-invalid={invalid ? true : undefined} aria-describedby="prefix-help" />
            {zones.length === 1
              ? <span className="flex min-h-9 items-center border-t bg-muted px-3 text-sm break-all text-muted-foreground sm:min-h-0 sm:border-t-0 sm:border-l">.{zones[0].name}</span>
              : <Select value={zoneId} onValueChange={setZoneId}>
                <SelectTrigger aria-label="Domain utama" className="h-10 w-full rounded-none border-0 border-t bg-muted shadow-none focus-visible:ring-0 sm:h-full sm:w-auto sm:border-t-0 sm:border-l"><SelectValue /></SelectTrigger>
                <SelectContent>{zones.map(entry => <SelectItem key={entry.id} value={entry.id}>.{entry.name}</SelectItem>)}</SelectContent>
              </Select>}
          </div>
          <p id="prefix-help" className={invalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{invalid
            || (prefix.trim() ? <>Aplikasi akan terbuka di <code>https://{preview}</code>.</> : <>Kosongkan bagian kiri untuk memakai <code>{zone?.name}</code> langsung.</>)}
            {!invalid && ' Bila alamat itu sudah punya catatan DNS lain, Cloudflare menolaknya; hapus catatan itu dulu di dasbor.'}</p>
        </div>
        <Button type="submit" disabled={busy || !zone || !!invalid}>{busy ? <Loader2 className="animate-spin" /> : <Globe />}Pasang domain</Button>
      </form>}
  </div>
}

/** Reads the kit kept in the account's KV once the token allows it; `kit` is undefined while reading. */
function useKit(installation: Installation) {
  const token = useToken(installation)!
  const [kit, setKit] = useState<KitData | null | undefined>(undefined)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    setKit(undefined)
    setError('')
    readKit(relayClient(token), installation.account_id, installation.worker_name)
      .then(found => { if (current) setKit(found) }, (reason: Error) => { if (current) setError(reason.message) })
    return () => { current = false }
  }, [token, installation.account_id, installation.worker_name])
  return { kit, error, token }
}

export function KitTab({ installation }: { installation: Installation }) {
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Kit berisi rahasia aplikasi: dibutuhkan bila aplikasi dipindah ke akun Cloudflare lain atau dipasang ulang dengan <code>wrangler</code>. Kit disimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(installation.worker_name)}</code>), bukan di Websiap.</p>
    <NeedsToken accountId={installation.account_id} accountName={installation.account_name} need="kv" returnTo={sheetPath(installation, 'kit')}>
      <KitDownload installation={installation} />
    </NeedsToken>
  </div>
}

function KitDownload({ installation }: { installation: Installation }) {
  const { kit, error } = useKit(installation)
  if (error) return <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Kit tidak bisa dibaca</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>
  if (kit === undefined) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Membaca kit pemulihan…</p>
  if (!kit) return <p className="text-sm text-muted-foreground">Akun ini tidak menyimpan kit untuk Worker ini. Aplikasi yang dipasang sebelum kit disimpan di akun, atau saat penyimpanannya gagal, memakai kit yang Anda unduh waktu itu.</p>
  return <div className="space-y-3 rounded-lg border p-4">
    <p className="font-medium">{kit.title} {kit.version}</p>
    <p className="text-sm text-muted-foreground">{kit.secrets.length} rahasia, diperbarui {new Date(kit.updatedAt).toLocaleString('id-ID')}.</p>
    <Button onClick={() => download(`${installation.worker_name}-kit-pemulihan.txt`, recoveryKit(kit))}><Download />Unduh kit pemulihan</Button>
  </div>
}

export function AdminTab({ installation, probe }: { installation: Installation; probe: Probe | undefined }) {
  if (!probe) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memeriksa status aplikasi…</p>
  if (probe.setup === true) return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Aplikasi ini belum punya admin. Kode setup diambil dari kit pemulihan di akun Cloudflare Anda dan otomatis diisi saat formulir dibuka.</p>
    <NeedsToken accountId={installation.account_id} accountName={installation.account_name} need="kv" returnTo={sheetPath(installation, 'admin')}>
      <SetupLink installation={installation} />
    </NeedsToken>
  </div>
  if (canRecoverAdmin(probe, installation.usecase)) return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Lupa kata sandi admin? Buat link sekali pakai untuk memilih admin dan mengatur kata sandi baru. Link berlaku satu jam dan menggantikan link pemulihan sebelumnya. Jangan bagikan link ini.</p>
    <NeedsToken accountId={installation.account_id} accountName={installation.account_name} returnTo={sheetPath(installation, 'admin')}>
      <RecoveryLink installation={installation} />
    </NeedsToken>
  </div>
  return <p className="text-sm text-muted-foreground">{probe.setup === false
    ? 'Admin sudah dibuat. Pemulihan admin dari sini tersedia setelah aplikasi diperbarui ke versi yang mendukungnya.'
    : 'Status admin tidak bisa diperiksa karena aplikasi tidak bisa dihubungi.'}</p>
}

function SetupLink({ installation }: { installation: Installation }) {
  const { kit, error, token } = useKit(installation)
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (kit === undefined) return
    let current = true
    setupLink(relayClient(token), installation.account_id, installation.worker_name, kit)
      .then(found => { if (current) setUrl(found) }, (reason: Error) => { if (current) setProblem(reason.message) })
    return () => { current = false }
  }, [kit, token])
  if (error || problem) return <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Link setup tidak bisa dibuat</AlertTitle><AlertDescription>{error || problem}</AlertDescription></Alert>
  if (url === undefined) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Menyiapkan link setup…</p>
  if (!url) return <p className="text-sm text-muted-foreground">Kode setup tidak ditemukan. Jika Anda mengunduh kit saat memasang aplikasi, buka /setup di aplikasi dan masukkan SETUP_CODE dari berkas itu.</p>
  return <Button asChild><a href={url} target="_blank" rel="noreferrer"><UserRoundPlus />Buka formulir setup</a></Button>
}

function RecoveryLink({ installation }: { installation: Installation }) {
  const token = useToken(installation)!
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')

  async function generate() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/installations/recovery', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: installation.id }),
      })
      const result = await response.json<{ host?: string; code?: string; error?: string }>()
      if (!response.ok) throw new Error(result.error ?? 'Kode pemulihan tidak bisa dibuat.')
      if (!result.host || !WORKERS_DEV_HOST.test(result.host) || !result.code || !CODE.test(result.code)) throw new Error('Link pemulihan tidak valid.')
      setLink(`https://${result.host}/recover#${new URLSearchParams({ recovery: result.code })}`)
    } catch (reason) { setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Kode pemulihan tidak bisa dibuat. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-3">
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    {link ? <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button asChild><a href={link} rel="noreferrer" target="_blank"><ExternalLink />Buka formulir pemulihan</a></Button>
        <CopyButton text={link} label="Salin link" toastMessage="Link pemulihan disalin. Jangan bagikan ke orang lain." size="default" />
      </div>
      <Alert role="status"><Clock /><AlertDescription>Link berlaku satu jam. Jika halaman belum terbuka, tunggu beberapa detik agar perubahan di Cloudflare aktif, lalu coba lagi.</AlertDescription></Alert>
    </div> : <Button disabled={busy} onClick={() => void generate()}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Buat link pemulihan</Button>}
  </div>
}

export function BackupTab({ installation, probe }: { installation: Installation; probe: Probe | undefined }) {
  const address = installation.custom_domain ?? installation.host
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Unduh seluruh data aplikasi sebagai satu berkas <code>.sql</code>, tanpa masuk ke aplikasinya. Berkas diunduh langsung dari aplikasi Anda ke perangkat ini; Websiap tidak menyimpannya. Berkas berisi semua data, termasuk hash kata sandi: simpan di tempat aman.</p>
    {!probe ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memeriksa status aplikasi…</p>
      : canExportBackup(probe, installation.usecase) ? <NeedsToken accountId={installation.account_id} accountName={installation.account_name} returnTo={sheetPath(installation, 'backup')}>
        <BackupButton installation={installation} />
      </NeedsToken>
      : <div className="space-y-2 rounded-lg border p-4 text-sm">
        <p>{probe.version ? 'Versi aplikasi ini belum mendukung backup dari Websiap. Perbarui aplikasinya, atau buat backup di dalam aplikasi.' : 'Aplikasi tidak bisa dihubungi, jadi backup dari Websiap belum bisa dipakai.'}</p>
        <Button asChild size="sm" variant="outline"><a href={`https://${address}/admin/backup`} target="_blank" rel="noreferrer"><ExternalLink />Buka Admin › Backup</a></Button>
      </div>}
  </div>
}

/**
 * "Backup sekarang": the installer sets a ten-minute, single-use code on the Worker, then the member's own click
 * downloads the backup from the app (a click, so the browser allows the new tab and streams the file to disk).
 */
export function BackupButton({ installation }: { installation: Installation }) {
  const token = useToken(installation)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')

  async function prepare() {
    if (!token) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/installations/backup', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: installation.id }),
      })
      const result = await response.json<{ host?: string; code?: string; error?: string }>()
      if (!response.ok) throw new Error(result.error ?? 'Backup tidak bisa disiapkan.')
      if (!result.host || !WORKERS_DEV_HOST.test(result.host) || !result.code || !CODE.test(result.code)) throw new Error('Link backup tidak valid.')
      setLink(`https://${result.host}/api/backup/export?${new URLSearchParams({ code: result.code })}`)
    } catch (reason) { setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Backup tidak bisa disiapkan. Coba lagi.') }
    finally { setBusy(false) }
  }

  if (!token) return null
  return <div className="space-y-3">
    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
    {link ? <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button asChild><a href={link} target="_blank" rel="noreferrer"><Download />Unduh backup</a></Button>
        <CopyButton text={link} label="Salin link" toastMessage="Link unduhan backup disalin." size="default" />
        <Button type="button" variant="ghost" size="sm" onClick={() => { setLink(''); void prepare() }}><RefreshCw />Buat link baru</Button>
      </div>
      <Alert role="status"><Clock /><AlertDescription>Link berlaku 10 menit untuk satu unduhan. Jika muncul pesan "Tidak ditemukan", Cloudflare masih memasang kodenya: tunggu beberapa detik lalu klik lagi.</AlertDescription></Alert>
    </div> : <Button variant="outline" disabled={busy} onClick={() => void prepare()}>{busy ? <Loader2 className="animate-spin" /> : <DatabaseBackup />}Backup sekarang</Button>}
  </div>
}

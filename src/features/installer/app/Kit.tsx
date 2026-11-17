/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleAlert, Download, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { ACCOUNT_ID, WORKER_NAME, type InstallerConfig } from '../contract'
import { relayClient } from '../deploy/cloudflare'
import { kitNamespaceTitle, readKit } from '../deploy/kit'
import { forgetConnection, rememberConnection, restoreConnection, type Connection } from '../deploy/oauth'
import { recoveryKit, type KitData } from '../deploy/secrets'
import { Connect, download, getJson } from './Connect'

// `/app/kit?account=&worker=`: downloads an app's recovery kit from the member's own Workers KV (deploy/kit.ts),
// through the relay with their Cloudflare token. The installer never has a copy.
export default function Kit() {
  const params = new URLSearchParams(location.search)
  const accountId = params.get('account') ?? ''
  const workerName = params.get('worker') ?? ''
  const valid = ACCOUNT_ID.test(accountId) && WORKER_NAME.test(workerName)
  const [config, setConfig] = useState<InstallerConfig | null>(null)
  const [connection, setConnection] = useState<Connection | null>(() => restoreConnection()?.connection ?? null)
  const [kit, setKit] = useState<KitData | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cf = useMemo(() => connection ? relayClient(connection.token) : null, [connection])

  useEffect(() => { getJson<InstallerConfig>('/api/installer/config').then(setConfig, (reason: Error) => setError(reason.message)) }, [])

  useEffect(() => {
    if (!cf || !connection || !valid) return
    rememberConnection(connection, accountId)
    setBusy(true)
    setError('')
    readKit(cf, accountId, workerName).then(setKit, (reason: Error) => { setKit(undefined); setError(reason.message) }).finally(() => setBusy(false))
  }, [cf])

  return <div className="max-w-2xl space-y-6">
    <Button asChild variant="ghost" size="sm"><Link to="/app"><ArrowLeft />Aplikasi saya</Link></Button>
    <header className="space-y-2">
      <h1 className="text-3xl font-semibold tracking-tight">Kit pemulihan {workerName}</h1>
      <p className="text-muted-foreground">Kit berisi rahasia aplikasi: dibutuhkan bila aplikasi dipindah ke akun Cloudflare lain atau dipasang ulang dengan <code>wrangler</code>. Kit disimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(workerName)}</code>), bukan di installer.</p>
    </header>

    {!valid ? <Alert variant="destructive"><CircleAlert /><AlertDescription>Alamat halaman ini tidak lengkap. Buka dari Aplikasi saya.</AlertDescription></Alert>
      : error ? <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Kit tidak bisa dibaca</AlertTitle><AlertDescription>{error} Bila token Anda tidak punya izin Workers KV, hubungkan dengan API token yang memilikinya.</AlertDescription></Alert>
      : null}

    {valid && <Card>
      <CardHeader>
        <CardTitle>{!connection ? 'Hubungkan Cloudflare' : busy ? 'Membaca kit…' : kit ? `${kit.title} ${kit.version}` : 'Kit tidak ditemukan'}</CardTitle>
        <CardDescription>{!connection ? 'Kit dibaca dari akun Anda dengan token Anda; token tidak disimpan installer.'
          : kit ? `${kit.secrets.length} rahasia, diperbarui ${new Date(kit.updatedAt).toLocaleString('id-ID')}.`
          : kit === null ? 'Akun ini tidak menyimpan kit untuk Worker ini. Aplikasi yang dipasang sebelum kit disimpan di akun, atau saat penyimpanannya gagal, memakai kit yang Anda unduh waktu itu.'
          : null}</CardDescription>
      </CardHeader>
      {!connection && config && <Connect config={config} onConnected={setConnection} busy={busy} setBusy={setBusy}
        resume={{ app: '', worker: '', returnTo: `/app/kit?account=${accountId}&worker=${workerName}` }} />}
      {busy && <CardContent><Loader2 className="animate-spin" /></CardContent>}
      {connection && !busy && <CardFooter className="flex flex-wrap gap-2">
        {kit && <Button onClick={() => download(`${workerName}-kit-pemulihan.txt`, recoveryKit(kit))}><Download />Unduh kit pemulihan</Button>}
        <Button variant="ghost" onClick={() => { forgetConnection(); setConnection(null); setKit(undefined); setError('') }}>Ganti akun atau token</Button>
      </CardFooter>}
    </Card>}
  </div>
}

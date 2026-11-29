/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CircleAlert, Download, ExternalLink, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { ACCOUNT_ID, WORKER_NAME, type InstallerConfig } from '../contract'
import { relayClient } from '../deploy/cloudflare'
import { kitNamespaceTitle, readKit, setupLink } from '../deploy/kit'
import { forgetConnection, rememberConnection, restoreConnection, type Connection } from '../deploy/oauth'
import { recoveryKit, type KitData } from '../deploy/secrets'
import { Connect, download, getJson } from './Connect'

// `/app/kit?account=&worker=`: downloads the kit from the member's Workers KV or opens first-admin setup with its code.
export default function Kit() {
  const [params] = useSearchParams()
  const accountId = params.get('account') ?? ''
  const workerName = params.get('worker') ?? ''
  const setup = params.get('mode') === 'setup'
  return <KitPage key={`${accountId}/${workerName}/${setup}`} accountId={accountId} workerName={workerName} setup={setup} />
}

function KitPage({ accountId, workerName, setup }: { accountId: string; workerName: string; setup: boolean }) {
  const valid = ACCOUNT_ID.test(accountId) && WORKER_NAME.test(workerName)
  const [config, setConfig] = useState<InstallerConfig | null>(null)
  const [connection, setConnection] = useState<Connection | null>(() => restoreConnection()?.connection ?? null)
  const [kit, setKit] = useState<KitData | null | undefined>(undefined)
  const [setupUrl, setSetupUrl] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const cf = useMemo(() => connection ? relayClient(connection.token) : null, [connection])

  useEffect(() => { getJson<InstallerConfig>('/api/installer/config').then(setConfig, (reason: Error) => setError(reason.message)) }, [])

  useEffect(() => {
    if (!cf || !connection || !valid) return
    rememberConnection(connection, accountId)
    setBusy(true)
    setError('')
    let current = true
    readKit(cf, accountId, workerName).then(async found => {
      const url = setup ? await setupLink(cf, accountId, workerName, found) : null
      if (current) { setKit(found); setSetupUrl(url) }
    }).catch((reason: Error) => { if (current) setError(reason.message) }).finally(() => { if (current) setBusy(false) })
    return () => { current = false }
  }, [cf, connection, valid, accountId, workerName, setup])

  return <div className="max-w-2xl space-y-6">
    <Button asChild variant="ghost" size="sm"><Link to="/app"><ArrowLeft />Aplikasi saya</Link></Button>
    <header className="space-y-2">
      <h1 className="text-3xl font-semibold tracking-tight">{setup ? 'Setup admin pertama' : 'Kit pemulihan'} {workerName}</h1>
      <p className="text-muted-foreground">{setup ? 'Kode setup diambil dari kit pemulihan di akun Cloudflare Anda dan otomatis diisi saat formulir dibuka. Jika admin sudah dibuat, gunakan halaman masuk aplikasi.'
        : <>Kit berisi rahasia aplikasi: dibutuhkan bila aplikasi dipindah ke akun Cloudflare lain atau dipasang ulang dengan <code>wrangler</code>. Kit disimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(workerName)}</code>), bukan di installer.</>}</p>
    </header>

    {!valid ? <Alert variant="destructive"><CircleAlert /><AlertDescription>Alamat halaman ini tidak lengkap. Buka dari Aplikasi saya.</AlertDescription></Alert>
      : error ? <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>{setup ? 'Link setup tidak bisa dibuat' : 'Kit tidak bisa dibaca'}</AlertTitle><AlertDescription>{error} Bila token Anda tidak punya izin Workers KV, hubungkan dengan API token yang memilikinya.</AlertDescription></Alert>
      : null}

    {valid && <Card>
      <CardHeader>
        <CardTitle>{!connection ? 'Hubungkan Cloudflare' : error ? 'Tidak dapat melanjutkan' : busy || kit === undefined ? 'Membaca kit…'
          : setup ? (setupUrl ? 'Formulir siap dibuka' : 'Kode setup tidak ditemukan') : kit ? `${kit.title} ${kit.version}` : 'Kit tidak ditemukan'}</CardTitle>
        <CardDescription>{!connection ? 'Kit dibaca dari akun Anda dengan token Anda; token tidak disimpan installer.'
          : setup ? !busy && kit !== undefined && !setupUrl ? 'Jika Anda mengunduh kit saat memasang aplikasi, buka /setup di aplikasi dan masukkan SETUP_CODE dari berkas itu.' : null
          : kit ? `${kit.secrets.length} rahasia, diperbarui ${new Date(kit.updatedAt).toLocaleString('id-ID')}.`
          : kit === null ? 'Akun ini tidak menyimpan kit untuk Worker ini. Aplikasi yang dipasang sebelum kit disimpan di akun, atau saat penyimpanannya gagal, memakai kit yang Anda unduh waktu itu.'
          : null}</CardDescription>
      </CardHeader>
      {!connection && config && <Connect config={config} onConnected={setConnection} busy={busy} setBusy={setBusy}
        resume={{ app: '', worker: '', returnTo: `/app/kit?account=${accountId}&worker=${workerName}${setup ? '&mode=setup' : ''}` }} />}
      {busy && <CardContent><Loader2 className="animate-spin" /></CardContent>}
      {connection && !busy && <CardFooter className="flex flex-wrap gap-2">
        {setupUrl && <Button asChild><a href={setupUrl} target="_blank" rel="noreferrer"><ExternalLink />Buka formulir setup</a></Button>}
        {!setup && kit && <Button onClick={() => download(`${workerName}-kit-pemulihan.txt`, recoveryKit(kit))}><Download />Unduh kit pemulihan</Button>}
        <Button variant="ghost" onClick={() => { forgetConnection(); setConnection(null); setKit(undefined); setSetupUrl(null); setError('') }}>Ganti akun atau token</Button>
      </CardFooter>}
    </Card>}
  </div>
}

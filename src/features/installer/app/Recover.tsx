/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, CircleAlert, ExternalLink, KeyRound, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { WORKERS_DEV_HOST, type InstallerConfig, type MyInstallations } from '../contract'
import { forgetConnection, rememberConnection, restoreConnection, type Connection } from '../deploy/oauth'
import { Connect } from './Connect'

export default function Recover() {
  const [params] = useSearchParams()
  const id = Number(params.get('id'))
  const apps = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  const app = apps.data?.installations.find(entry => entry.id === id)
  return <div className="max-w-2xl space-y-6">
    <Button asChild variant="ghost" size="sm"><Link to="/app"><ArrowLeft />Aplikasi saya</Link></Button>
    <h1 className="text-3xl font-semibold tracking-tight">Pulihkan admin</h1>
    {app ? <RecoveryCard key={app.id} id={app.id} accountId={app.account_id} host={app.host} />
      : apps.isPending ? <Loader2 aria-label="Memuat aplikasi" className="animate-spin" />
      : <Alert variant="destructive"><CircleAlert /><AlertDescription>{apps.error?.message ?? 'Aplikasi tidak ditemukan. Buka dari Aplikasi saya.'}</AlertDescription></Alert>}
  </div>
}

function RecoveryCard({ id, accountId, host }: { id: number; accountId: string; host: string }) {
  const config = useQuery<InstallerConfig>({ queryKey: ['/api/installer/config'] })
  const [connection, setConnection] = useState<Connection | null>(() => restoreConnection()?.connection ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!connection || busy || link) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/installations/recovery', {
        method: 'POST', headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
      })
      const result = await response.json<{ host?: string; code?: string; error?: string }>()
      if (!response.ok) throw new Error(result.error ?? 'Kode pemulihan tidak bisa dibuat.')
      if (!result.host || !WORKERS_DEV_HOST.test(result.host) || !result.code || !/^\d{10}\.[a-f0-9]{64}$/.test(result.code)) throw new Error('Link pemulihan tidak valid.')
      setLink(`https://${result.host}/recover#${new URLSearchParams({ recovery: result.code })}`)
    } catch (reason) { setError(reason instanceof Error && reason.name === 'Error' ? reason.message : 'Kode pemulihan tidak bisa dibuat. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <>
    {(error || (!connection && config.error)) && <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{error || config.error?.message}</AlertDescription></Alert>}
    <Card>
      <CardHeader>
        <CardTitle className="break-all">{host}</CardTitle>
        <CardDescription>Buat link sekali pakai untuk memilih admin dan mengatur kata sandi baru. Link berlaku satu jam dan menggantikan link pemulihan sebelumnya. Jangan bagikan link ini.</CardDescription>
      </CardHeader>
      {!connection && config.isPending && <CardContent><Loader2 aria-label="Memuat pengaturan Cloudflare" className="animate-spin" /></CardContent>}
      {!connection && config.data && <Connect config={config.data} busy={busy} setBusy={setBusy}
        onConnected={next => { rememberConnection(next, accountId); setConnection(next); setError('') }}
        resume={{ app: '', worker: '', returnTo: `/app/recover?id=${id}` }} />}
      {connection && !link && <form onSubmit={generate}>
        <CardFooter className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Buat link pemulihan</Button>
          <Button variant="ghost" type="button" disabled={busy} onClick={() => { forgetConnection(); setConnection(null); setError('') }}>Ganti akun atau token</Button>
        </CardFooter>
      </form>}
      {link && <>
        <CardContent className="text-sm text-muted-foreground" role="status">Link siap. Jika halaman belum terbuka, tunggu sebentar agar perubahan di Cloudflare aktif, lalu coba lagi.</CardContent>
        <CardFooter><Button asChild><a href={link} rel="noreferrer" target="_blank"><ExternalLink />Buka formulir pemulihan</a></Button></CardFooter>
      </>}
    </Card>
  </>
}

/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, Circle, CircleAlert, Download, ExternalLink, KeyRound, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Link } from 'react-router-dom'
import type { Catalog, InstallationInput, InstallerConfig, Probe, Release } from '../contract'
import { readBundle, sha256Hex, type Bundle } from '../deploy/bundle'
import { ok, relayClient, type Cf } from '../deploy/cloudflare'
import { accountSubdomain, inspectInstalled, install, STEPS, WORKER_NAME, type Installed, type InstallResult, type StepId } from '../deploy/install'
import { apiTokenLink, finishOAuth, forgetConnection, rememberConnection, restoreConnection, startOAuth, type Connection } from '../deploy/oauth'
import { unsupportedBindings } from '../deploy/script'
import { makeSecrets, recoveryKit, secretProblem, SETUP_CODE, typedSecrets } from '../deploy/secrets'

type Account = { id: string; name: string }
type StepState = { state: 'waiting' | 'running' | 'done' | 'failed'; detail?: string }
type Stage = 'connect' | 'choose' | 'configure' | 'install'
/** The app (and Worker name, for an upgrade) to open with: from `?app=&worker=`, kept across the OAuth round trip. */
type Wanted = { app: string; worker: string }

const NOTHING_WANTED: Wanted = { app: '', worker: '' }
function wantedFromUrl(): Wanted {
  const params = new URLSearchParams(location.search)
  return { app: params.get('app') ?? '', worker: params.get('worker') ?? '' }
}
const isWanted = (value: unknown): value is Wanted =>
  !!value && typeof (value as Wanted).app === 'string' && typeof (value as Wanted).worker === 'string'

/** Adds the finished install to "Aplikasi saya": '' when recorded, otherwise why not. */
async function recordInstallation(token: string, input: InstallationInput): Promise<string> {
  const response = await fetch('/api/installations', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(input),
  }).catch(() => null)
  if (response?.ok) return ''
  const body = await response?.json<{ error?: string }>().catch(() => null)
  return body?.error ?? 'Gagal menghubungi installer.'
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path)
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Permintaan gagal. Coba lagi.')
  return body
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Section({ number, title, description, children, active }: { number: number; title: string; description?: string; children: React.ReactNode; active: boolean }) {
  return <Card className={active ? '' : 'opacity-60'} aria-current={active ? 'step' : undefined}>
    <CardHeader>
      <CardTitle className="flex items-center gap-3"><span className="grid size-7 place-items-center rounded-full bg-primary text-sm text-primary-foreground">{number}</span>{title}</CardTitle>
      {description && <CardDescription>{description}</CardDescription>}
    </CardHeader>
    {children}
  </Card>
}

function Connect({ config, onConnected, busy, setBusy, resume }: { config: InstallerConfig; onConnected: (connection: Connection) => void; busy: boolean; setBusy: (busy: boolean) => void; resume: Wanted }) {
  const [token, setToken] = useState('')
  const [manual, setManual] = useState(!config.oauthClientId)
  function submit(event: FormEvent) {
    event.preventDefault()
    onConnected({ token: token.trim(), expiresAt: Date.now() + 365 * 86400_000, via: 'token' })
  }
  return <CardContent className="space-y-4">
    {config.oauthClientId && <div className="space-y-2">
      <Button disabled={busy} onClick={() => { setBusy(true); void startOAuth(config.oauthClientId!, resume) }}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Hubungkan Cloudflare</Button>
      <p className="text-sm text-muted-foreground">Cloudflare akan meminta izin <strong>Workers Admin</strong> dan <strong>R2</strong>: izin terkecil yang bisa mengunggah Worker. Akses berlaku satu jam dan tidak disimpan installer. Cabut kapan saja di dasbor Cloudflare, menu <em>My Profile → Access Management → Connected Applications</em>.</p>
    </div>}
    {config.oauthClientId && !manual && <button type="button" className="text-sm underline" onClick={() => setManual(true)}>Pakai API token sendiri</button>}
    {manual && <form className="space-y-2" onSubmit={submit}>
      <Label htmlFor="api-token">API token Cloudflare</Label>
      <p className="text-sm text-muted-foreground"><a className="underline" href={apiTokenLink()} target="_blank" rel="noreferrer">Buat token</a> dengan izin yang sudah diisi (Workers Scripts edit, Workers R2 Storage edit, Account Settings read), untuk satu akun, sebaiknya dengan tanggal kedaluwarsa. Token hanya dipakai di tab ini.</p>
      <div className="flex gap-2">
        <Input id="api-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} required minLength={20} />
        <Button type="submit" variant="outline">Pakai token</Button>
      </div>
    </form>}
  </CardContent>
}

export default function Installer() {
  const [config, setConfig] = useState<InstallerConfig | null>(null)
  // A refresh keeps the connection (and the chosen account) of this tab until it expires; read before anything can clear it.
  const [resumed] = useState(restoreConnection)
  const [connection, setConnection] = useState<Connection | null>(resumed?.connection ?? null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState(resumed?.accountId ?? '')
  const [releases, setReleases] = useState<Release[] | null>(null)
  const [picked, setPicked] = useState<Release | null>(null)
  const [bundle, setBundle] = useState<Bundle | null>(null)
  const [workerName, setWorkerName] = useState('')
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [secrets, setSecrets] = useState<Record<string, string> | null>(null)
  const [kitSaved, setKitSaved] = useState(false)
  const [steps, setSteps] = useState<Record<StepId, StepState>>(() => Object.fromEntries(STEPS.map(step => [step.id, { state: 'waiting' }])) as Record<StepId, StepState>)
  const [result, setResult] = useState<InstallResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ownScripts] = useState(() => new Set<string>())
  // A Worker with this name that the release would replace (an upgrade), or why it cannot (`nameProblem`).
  const [installed, setInstalled] = useState<Installed | null>(null)
  const [nameProblem, setNameProblem] = useState('')
  const [checking, setChecking] = useState(false)
  const [backedUp, setBackedUp] = useState(false)
  // The account's workers.dev subdomain, to show the address; undefined while unknown, null when the account has none yet.
  const [subdomain, setSubdomain] = useState<string | null | undefined>(undefined)
  const [wanted, setWanted] = useState<Wanted>(wantedFromUrl)
  // Why the finished install could not be added to "Aplikasi saya" (the app itself is fine).
  const [recordProblem, setRecordProblem] = useState('')

  const cf: Cf | null = useMemo(() => connection ? relayClient(connection.token) : null, [connection])
  // An upgrade keeps the secrets the app has, so a recovery kit is only for new ones; a backup comes first when the
  // new version adds database migrations.
  const kitNeeded = !installed || (!!secrets && Object.keys(secrets).length > 0)
  const ready = !!secrets && (kitSaved || !kitNeeded) && (!installed?.newMigrations.length || backedUp)
  const stage: Stage = !connection || !accountId ? 'connect' : !picked || !bundle ? 'choose' : !ready || (!busy && !result && steps.verify.state === 'waiting') ? 'configure' : 'install'

  useEffect(() => {
    getJson<InstallerConfig>('/api/installer/config').then(async loaded => {
      setConfig(loaded)
      const finished = loaded.oauthClientId ? await finishOAuth(loaded.oauthClientId).catch((reason: Error) => { setError(reason.message); return null }) : null
      if (finished) {
        setConnection(finished.connection)
        if (isWanted(finished.resume)) setWanted(finished.resume)
      }
    }, (reason: Error) => setError(reason.message))
    getJson<Catalog>('/api/releases').then(catalog => setReleases(catalog.releases), () => setReleases([]))
  }, [])

  useEffect(() => {
    if (connection) rememberConnection(connection, accountId)
    else forgetConnection()
  }, [connection, accountId])

  useEffect(() => {
    if (!cf) return
    setBusy(true)
    cf({ method: 'GET', path: '/accounts?per_page=50' }).then(response => {
      const list = ok<Account[]>(response, 'Membaca akun') ?? []
      if (!list.length) throw new Error('Token ini tidak punya akses ke akun mana pun.')
      setAccounts(list)
      if (list.length === 1) setAccountId(list[0]!.id)
      else if (!list.some(item => item.id === accountId)) setAccountId('') // a kept choice the token cannot reach
      setError('')
    }).catch((reason: Error) => { setError(reason.message); setConnection(null) }).finally(() => setBusy(false))
  }, [cf])

  useEffect(() => {
    setSubdomain(undefined)
    if (!cf || !accountId) return
    let current = true
    accountSubdomain(cf, accountId).then(found => { if (current) setSubdomain(found) }, () => {}) // only decoration: the install reads it again
    return () => { current = false }
  }, [cf, accountId])

  // Look at the name as it is typed: a Worker that is an older version of this app is upgraded, any other is refused.
  useEffect(() => {
    if (secrets) return // the choice is made; "Ubah" clears the secrets and looks again
    setInstalled(null)
    setNameProblem('')
    setBackedUp(false)
    if (!cf || !accountId || !bundle || !WORKER_NAME.test(workerName)) { setChecking(false); return }
    let current = true
    setChecking(true)
    const timer = setTimeout(() => {
      inspectInstalled(cf, accountId, workerName, bundle.release, host => getJson<Probe>(`/api/probe?host=${encodeURIComponent(host)}`))
        .then(found => { if (current) setInstalled(found) }, (reason: Error) => { if (current) setNameProblem(reason.message) })
        .finally(() => { if (current) setChecking(false) })
    }, 400)
    return () => { current = false; clearTimeout(timer) }
  }, [cf, accountId, bundle, workerName, secrets])

  // Open with the app asked for (an upgrade from "Aplikasi saya", a pick on the landing page) once an account is chosen.
  useEffect(() => {
    if (!wanted.app || !releases || picked || busy || !connection || !accountId) return
    const release = releases.find(entry => entry.usecase === wanted.app)
    setWanted(NOTHING_WANTED)
    if (release) void choose(release, wanted.worker)
    else setError('Aplikasi yang diminta tidak tersedia untuk dipasang.')
  }, [wanted, releases, picked, busy, connection, accountId])

  async function choose(release: Release, name = '') {
    setError('')
    setBusy(true)
    setPicked(release)
    setBundle(null)
    setSecrets(null)
    setKitSaved(false)
    setBackedUp(false)
    try {
      const response = await fetch(`/api/releases/${release.usecase}/${release.version}/zip`)
      if (!response.ok) throw new Error('Gagal mengunduh rilis. Coba lagi.')
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (await sha256Hex(bytes) !== response.headers.get('X-Release-Sha256')) throw new Error('Berkas rilis tidak cocok dengan checksum-nya. Coba lagi.')
      const loaded = readBundle(bytes)
      const unsupported = unsupportedBindings(loaded.wrangler)
      if (unsupported.length) throw new Error(`Aplikasi ini memakai binding yang belum didukung installer: ${unsupported.join(', ')}.`)
      setBundle(loaded)
      setWorkerName(WORKER_NAME.test(name) ? name : release.usecase)
    } catch (reason) {
      setPicked(null)
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (!cf || !bundle) return
    setError('')
    setBusy(true)
    try {
      if (!WORKER_NAME.test(workerName)) throw new Error('Nama Worker hanya boleh huruf kecil, angka, dan tanda hubung (maksimal 63 karakter).')
      if (nameProblem) throw new Error(nameProblem)
      setSecrets(makeSecrets(bundle.release, bundle.wrangler.secrets?.required ?? [], typed, installed?.secretNames))
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function downloadKit() {
    if (!bundle || !secrets) return
    download(`${workerName}-kit-pemulihan.txt`, recoveryKit({ release: bundle.release, workerName, accountId, url: null, createdAt: new Date() }, secrets))
  }

  async function run() {
    if (!cf || !bundle || !secrets) return
    setError('')
    setBusy(true)
    setResult(null)
    setRecordProblem('')
    setSteps(Object.fromEntries(STEPS.map(step => [step.id, { state: 'waiting' }])) as Record<StepId, StepState>)
    let current: StepId = 'verify'
    try {
      const done = await install(cf, { accountId, workerName, bundle, secrets, ownScripts, upgrade: installed, backedUp }, {
        step: (id, state, detail) => { current = id; setSteps(old => ({ ...old, [id]: { state, detail } })) },
        probe: host => getJson<Probe>(`/api/probe?host=${encodeURIComponent(host)}`),
      })
      if (!done.live) setSteps(old => ({ ...old, live: { state: 'done', detail: 'belum menjawab; alamat workers.dev baru bisa butuh beberapa menit' } }))
      setResult(done)
      setRecordProblem(await recordInstallation(connection!.token, { accountId, workerName, usecase: bundle.release.usecase, version: bundle.release.version }))
    } catch (reason) {
      setSteps(old => ({ ...old, [current]: { state: 'failed', detail: (reason as Error).message } }))
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const account = accounts.find(item => item.id === accountId)
  const kept = installed?.secretNames ?? []
  const typedList = bundle ? typedSecrets(bundle.release).filter(secret => !kept.includes(secret.name)) : []
  const generated = bundle ? [...bundle.release.secrets.filter(secret => secret.generate && !kept.includes(secret.name)).map(secret => secret.name), ...(installed ? [] : [SETUP_CODE])] : []
  const upgrading = !!installed

  return <div className="max-w-3xl space-y-6">
    <header className="space-y-2">
      <h1 className="text-3xl font-semibold tracking-tight">Pasang aplikasi ke akun Cloudflare Anda</h1>
      <p className="text-muted-foreground">Aplikasi berjalan di akun Anda sendiri, di paket gratis Workers. Installer tidak menyimpan token maupun rahasia aplikasi.</p>
    </header>

    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Ada masalah</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}

    <Section number={1} title="Hubungkan Cloudflare" active={stage === 'connect'}
      description={connection && account ? `Terhubung ke akun ${account.name}${connection.via === 'oauth' ? ' (berlaku sampai ' + new Date(connection.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ')' : ''}.` : undefined}>
      {!config ? <CardContent><Loader2 className="animate-spin" /></CardContent>
        : !connection ? <Connect config={config} onConnected={setConnection} busy={busy} setBusy={setBusy} resume={wanted} />
        : !accountId && accounts.length > 1 ? <CardContent className="space-y-2">
          <p className="text-sm">Pilih akun tempat aplikasi dipasang:</p>
          <div className="flex flex-wrap gap-2">{accounts.map(item => <Button key={item.id} variant="outline" onClick={() => setAccountId(item.id)}>{item.name}</Button>)}</div>
        </CardContent> : null}
      {connection && !busy && stage !== 'install' && <CardFooter><button type="button" className="text-sm underline" onClick={() => { setConnection(null); setAccounts([]); setAccountId('') }}>Ganti akun atau token</button></CardFooter>}
    </Section>

    <Section number={2} title="Pilih aplikasi" active={stage === 'choose'}>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {releases === null ? <Loader2 className="animate-spin" />
          : !releases.length ? <p className="text-sm text-muted-foreground">Belum ada aplikasi yang bisa dipasang.</p>
          : releases.map(release => {
            const selected = picked?.usecase === release.usecase
            return <button key={release.usecase} type="button" disabled={stage === 'connect' || stage === 'install' || busy} onClick={() => void choose(release)}
              className={`rounded-lg border p-4 text-left transition enabled:hover:border-primary disabled:cursor-not-allowed ${selected ? 'border-primary ring-2 ring-primary/30' : ''}`}>
              <span className="flex items-center justify-between gap-2"><span className="font-medium">{release.title}</span><Badge variant="secondary">v{release.version}</Badge></span>
              {release.description && <span className="mt-1 block text-sm text-muted-foreground">{release.description}</span>}
              <span className="mt-2 block text-xs text-muted-foreground">Worker {megabytes(release.worker.gzipBytes)} terkompresi{release.r2Buckets.length ? ' · memakai R2' : ''}</span>
              {selected && busy && !bundle && <span className="mt-2 flex items-center gap-2 text-xs"><Loader2 className="size-3 animate-spin" />Mengunduh…</span>}
            </button>
          })}
      </CardContent>
    </Section>

    <Section number={3} title="Atur dan simpan kit pemulihan" active={stage === 'configure'}>
      {bundle && stage !== 'install' && <CardContent className="space-y-5">
        <form className="space-y-4" onSubmit={prepare}>
          <fieldset disabled={busy || !!secrets} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="worker-name">Nama Worker</Label>
              <Input id="worker-name" value={workerName} onChange={event => setWorkerName(event.target.value.toLowerCase())} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" required maxLength={63} aria-describedby="worker-name-help" />
              {checking && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa nama…</p>}
              {nameProblem && <p className="text-xs text-destructive" role="alert">{nameProblem}</p>}
              <p id="worker-name-help" className="text-xs text-muted-foreground">Menjadi alamat <code>{workerName || 'nama'}.{subdomain ?? '<subdomain>'}.workers.dev</code>.{subdomain === null ? ' Akun ini belum punya subdomain workers.dev; dibuat otomatis saat dipasang.' : ''} Tidak bisa diganti setelah dipasang.{bundle.wrangler.r2_buckets?.length ? ` Bucket R2: ${workerName}-files.` : ''}</p>
            </div>
            {typedList.map(secret => {
              const value = typed[secret.name] ?? ''
              const problem = value ? secretProblem(secret, value) : null
              return <div key={secret.name} className="space-y-2">
                <Label htmlFor={`secret-${secret.name}`}>{secret.name}</Label>
                <Input id={`secret-${secret.name}`} type="password" autoComplete="off" value={value} required minLength={secret.min} aria-invalid={!!problem}
                  onChange={event => setTyped(old => ({ ...old, [secret.name]: event.target.value }))} />
                {secret.help && <p className="text-xs whitespace-pre-line text-muted-foreground">{secret.help}</p>}
                {problem && <p className="text-xs text-destructive">{problem}</p>}
              </div>
            })}
            {generated.length > 0 && <p className="text-sm text-muted-foreground">Dibuat otomatis di browser ini: {generated.join(', ')}.</p>}
            {installed && <Alert>
              <CheckCircle2 />
              <AlertTitle>{installed.host} akan diperbarui dari versi {installed.version} ke {bundle.release.version}</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>Akun, data, dan rahasia yang sudah ada dipertahankan. Hanya kode aplikasi yang diganti{generated.length || typedList.length ? ', ditambah rahasia baru yang dibutuhkan versi ini' : ''}.</p>
              </AlertDescription>
            </Alert>}
            {!secrets && <Button type="submit" disabled={checking || !!nameProblem}>{busy ? <Loader2 className="animate-spin" /> : null}Lanjut</Button>}
          </fieldset>
        </form>
        {secrets && <div className="space-y-3 rounded-lg border p-4">
          {installed && !!installed.newMigrations.length && <div className="space-y-2">
            <p className="text-sm">Versi {bundle.release.version} mengubah struktur database ({installed.newMigrations.join(', ')}). Perubahan ini tidak bisa dibatalkan, jadi buat backup dulu di <a className="underline" href={`https://${installed.host}/admin/backup`} target="_blank" rel="noreferrer">Admin &gt; Backup</a> aplikasi Anda.</p>
            <div className="flex items-center gap-2">
              <Checkbox id="backed-up" checked={backedUp} onCheckedChange={checked => setBackedUp(checked === true)} />
              <Label htmlFor="backed-up">Saya sudah membuat dan menyimpan backup</Label>
            </div>
          </div>}
          {kitNeeded && <>
            <p className="text-sm">{upgrading ? 'Versi ini menambah rahasia baru. Kit pemulihan berisi rahasia baru itu; rahasia lama tidak berubah dan tetap ada di kit yang Anda simpan saat memasang.' : 'Kit pemulihan berisi semua rahasia aplikasi dan kode setup admin pertama.'} Installer tidak menyimpannya: tanpa kit ini, data terenkripsi tidak bisa dipulihkan bila aplikasi dipindah akun.</p>
            <Button variant="outline" onClick={downloadKit}><Download />Unduh kit pemulihan</Button>
            <div className="flex items-center gap-2">
              <Checkbox id="kit-saved" checked={kitSaved} onCheckedChange={checked => setKitSaved(checked === true)} />
              <Label htmlFor="kit-saved">Saya sudah menyimpan kit pemulihan di tempat aman</Label>
            </div>
          </>}
          <div className="flex gap-2">
            <Button disabled={!ready || busy} onClick={() => void run()}>{upgrading ? 'Perbarui' : 'Pasang'} {bundle.release.title}</Button>
            <Button variant="ghost" onClick={() => { setSecrets(null); setKitSaved(false); setBackedUp(false) }}>Ubah</Button>
          </div>
        </div>}
      </CardContent>}
    </Section>

    <Section number={4} title={upgrading ? 'Perbarui' : 'Pasang'} active={stage === 'install'}>
      {stage === 'install' && <CardContent className="space-y-4">
        <ol className="space-y-2">{STEPS.map(step => {
          const state = steps[step.id]
          return <li key={step.id} className="flex items-start gap-3 text-sm">
            {state.state === 'done' ? <CheckCircle2 className="mt-0.5 size-4 text-primary" /> : state.state === 'running' ? <Loader2 className="mt-0.5 size-4 animate-spin" /> : state.state === 'failed' ? <CircleAlert className="mt-0.5 size-4 text-destructive" /> : <Circle className="mt-0.5 size-4 text-muted-foreground" />}
            <span>{step.label}{state.detail && <span className={`block text-xs ${state.state === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{state.detail}</span>}</span>
          </li>
        })}</ol>
        {!busy && !result && <Button onClick={() => void run()}>Coba lagi</Button>}
        {result && recordProblem && <Alert><CircleAlert /><AlertTitle>Belum tercatat di Aplikasi saya</AlertTitle><AlertDescription>{recordProblem} Aplikasinya sendiri sudah berjalan; memperbaruinya nanti akan mencatatnya.</AlertDescription></Alert>}
        {result && !recordProblem && <p className="text-sm text-muted-foreground">Tercatat di <Link className="underline" to="/app">Aplikasi saya</Link>.</p>}
        {result && secrets && installed && <Alert>
          <CheckCircle2 />
          <AlertTitle>{bundle?.release.title} diperbarui ke versi {bundle?.release.version} di {result.host}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Akun, data, dan rahasia Anda tidak berubah.</p>
            <Button asChild><a href={result.url} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi</a></Button>
          </AlertDescription>
        </Alert>}
        {result && secrets && !installed && <Alert>
          <CheckCircle2 />
          <AlertTitle>{bundle?.release.title} terpasang di {result.host}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Buat admin pertama sekarang. Kode setup sudah diisi otomatis; salinannya ada di kit pemulihan.</p>
            <Button asChild><a href={`${result.url}/setup#setup=${secrets[SETUP_CODE]}`} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi dan buat admin</a></Button>
          </AlertDescription>
        </Alert>}
      </CardContent>}
    </Section>
  </div>
}

/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, ChevronRight, CircleAlert, Download, ExternalLink, Globe, Loader2, Plus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { kitNamespaceTitle, releaseSize, type Catalog, type InstallerConfig, type MyInstallations, type Offer } from '../contract'
import { AppIcon } from './AppIcon'
import type { Bundle } from '../deploy/bundle'
import { relayClient, type Cf } from '../deploy/cloudflare'
import { accountSubdomain, inspectInstalled, install, VECTORIZE_PERMISSION, WORKER_NAME, type Installed, type InstallResult, type StepId } from '../deploy/install'
import { vectorizeIndexes } from '../deploy/script'
import { activeToken, connectionFor, isActive } from '../deploy/connections'
import { finishOAuth } from '../deploy/oauth'
import { Connect, download, getJson, isWanted, useAddToken, useConnections, useVault, type Wanted } from './Connect'
import { until } from './Accounts'
import { canVectorize, loadRelease, probeHost, recordInstallation, resourcesNote, StepList, waitingSteps } from './Upgrade'
import { kitData, makeSecrets, recoveryKit, secretProblem, SETUP_CODE, typedSecrets, type KitData } from '../deploy/secrets'
import { saveKit } from '../deploy/kit'

type Stage = 'connect' | 'choose' | 'configure' | 'install'
const NOTHING_WANTED: Wanted = { app: '', worker: '' }
function wantedFromUrl(): Wanted {
  const params = new URLSearchParams(location.search)
  return { app: params.get('app') ?? '', worker: params.get('worker') ?? '', account: params.get('account') ?? undefined }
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

/** The accounts this browser has an active token for, one card each: a click picks it. */
function AccountPicker({ accounts, onPick }: { accounts: { id: string; name: string }[]; onPick: (id: string) => void }) {
  const installations = useQuery<MyInstallations>({ queryKey: ['/api/installations'] })
  const vault = useVault()
  return <div className="space-y-2">
    <p className="text-sm font-medium">Pilih akun</p>
    <ul className="divide-y overflow-hidden rounded-lg border">{accounts.map(item => {
      const connection = connectionFor(item.id)
      const apps = installations.data?.installations.filter(app => app.account_id === item.id).length
      return <li key={item.id}><button type="button" onClick={() => onPick(item.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-muted">
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block truncate font-medium">{item.name}</span>
          <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-emerald-500" />Terhubung
            {connection && <><span>·</span>{until(connection, vault.state === 'open')}</>}
            {apps !== undefined && <><span>·</span>{apps} aplikasi</>}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button></li>
    })}</ul>
  </div>
}

export default function Installer() {
  const [config, setConfig] = useState<InstallerConfig | null>(null)
  // The member's connected accounts (deploy/connections.ts): one is picked, or a new token is added.
  const list = useConnections()
  const accounts = list.filter(entry => isActive(entry)).flatMap(entry => entry.accounts)
  const [connectingOther, setConnectingOther] = useState(false)
  const [accountId, setAccountId] = useState(() => {
    const asked = wantedFromUrl().account
    return asked && activeToken(asked) ? asked : accounts.length === 1 ? accounts[0]!.id : ''
  })
  const token = accountId ? activeToken(accountId) : null
  const connection = accountId ? connectionFor(accountId) : null
  const adding = useAddToken()
  const [releases, setReleases] = useState<Offer[] | null>(null)
  const [picked, setPicked] = useState<Offer | null>(null)
  const [bundle, setBundle] = useState<Bundle | null>(null)
  const [workerName, setWorkerName] = useState('')
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [secrets, setSecrets] = useState<Record<string, string> | null>(null)
  const [kitSaved, setKitSaved] = useState(false)
  // The kit kept in the account's KV (deploy/kit.ts), or why it could not be (the user downloads it instead).
  const [kitStored, setKitStored] = useState<KitData | null>(null)
  const [kitProblem, setKitProblem] = useState('')
  const navigate = useNavigate()
  const [steps, setSteps] = useState(waitingSteps)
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

  const cf: Cf | null = useMemo(() => token ? relayClient(token) : null, [token])
  // An upgrade keeps the secrets the app has, so a recovery kit is only for new ones; a backup comes first when the
  // new version adds database migrations.
  const kitNeeded = !installed || (!!secrets && Object.keys(secrets).length > 0)
  const ready = !!secrets && (kitSaved || !!kitStored || !kitNeeded) && (!installed?.newMigrations.length || backedUp)
  const stage: Stage = !cf ? 'connect' : !picked || !bundle ? 'choose' : !ready || (!busy && !result && steps.verify.state === 'waiting') ? 'configure' : 'install'

  // Closing the tab mid-install would leave Cloudflare half configured until the next retry.
  const installing = stage === 'install' && busy
  useEffect(() => {
    if (!installing) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [installing])

  useEffect(() => {
    getJson<InstallerConfig>('/api/installer/config').then(async loaded => {
      setConfig(loaded)
      const finished = loaded.oauthClientId ? await finishOAuth(loaded.oauthClientId).catch((reason: Error) => { setError(reason.message); return null }) : null
      if (finished) {
        const saved = await adding.add(finished.token)
        if (isWanted(finished.resume) && finished.resume.returnTo) navigate(finished.resume.returnTo, { replace: true })
        else {
          if (isWanted(finished.resume)) setWanted(finished.resume)
          if (saved) pickFrom(saved.accounts, isWanted(finished.resume) ? finished.resume.account : undefined)
        }
      }
    }, (reason: Error) => setError(reason.message))
    getJson<Catalog>('/api/releases').then(catalog => setReleases(catalog.releases), () => setReleases([]))
  }, [])

  /** After a token is added: its account when it reaches one (or the one an upgrade asked for). */
  function pickFrom(reached: { id: string }[], asked?: string) {
    if (asked && reached.some(item => item.id === asked)) setAccountId(asked)
    else if (reached.length === 1) setAccountId(reached[0]!.id)
  }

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
      inspectInstalled(cf, accountId, workerName, bundle.release, probeHost)
        .then(found => { if (current) setInstalled(found) }, (reason: Error) => { if (current) setNameProblem(reason.message) })
        .finally(() => { if (current) setChecking(false) })
    }, 400)
    return () => { current = false; clearTimeout(timer) }
  }, [cf, accountId, bundle, workerName, secrets])

  // Open with the app asked for (an upgrade from "Aplikasi saya", a pick on the landing page) once an account is chosen.
  useEffect(() => {
    if (!wanted.app || !releases || picked || busy || !cf) return
    const app = wanted.app
    setWanted(NOTHING_WANTED)
    // A hidden app is not in the catalog, but whoever runs it still upgrades to the version an admin offers.
    void choose(app, wanted.worker)
  }, [wanted, releases, picked, busy, cf])

  async function choose(usecase: string, name = '') {
    setError('')
    setBusy(true)
    setBundle(null)
    resetSecrets()
    try {
      const { offer: release, bundle: loaded } = await loadRelease(usecase)
      setPicked(release)
      setBundle(loaded)
      setWorkerName(WORKER_NAME.test(name) ? name : release.usecase)
    } catch (reason) {
      setPicked(null)
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function resetSecrets() {
    setSecrets(null)
    setKitSaved(false)
    setKitStored(null)
    setKitProblem('')
    setBackedUp(false)
  }

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (!cf || !bundle) return
    setError('')
    setBusy(true)
    try {
      if (!WORKER_NAME.test(workerName)) throw new Error('Nama Worker hanya boleh huruf kecil, angka, dan tanda hubung (maksimal 63 karakter).')
      if (nameProblem) throw new Error(nameProblem)
      if (vectorizeIndexes(bundle, workerName).length && !canVectorize(accountId)) throw new Error(VECTORIZE_PERMISSION)
      const made = makeSecrets(bundle.release, bundle.wrangler.secrets?.required ?? [], typed, installed?.secretNames)
      setSecrets(made)
      // Keep the kit in the account before anything is installed; a download is asked for only when that fails.
      if (!installed || Object.keys(made).length) {
        await saveKit(cf, accountId, kitData({ release: bundle.release, workerName, accountId, now: new Date() }, made), !!installed)
          .then(setKitStored, (reason: Error) => setKitProblem(reason.message))
      }
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function downloadKit() {
    if (!bundle || !secrets) return
    download(`${workerName}-kit-pemulihan.txt`, recoveryKit(kitStored ?? kitData({ release: bundle.release, workerName, accountId, now: new Date() }, secrets)))
  }

  async function run() {
    if (!cf || !bundle || !secrets) return
    setError('')
    setBusy(true)
    setResult(null)
    setRecordProblem('')
    setSteps(waitingSteps())
    let current: StepId = 'verify'
    try {
      const done = await install(cf, { accountId, workerName, bundle, secrets, ownScripts, upgrade: installed, backedUp }, {
        step: (id, state, detail) => { current = id; setSteps(old => ({ ...old, [id]: { state, detail } })) },
        probe: probeHost,
      })
      if (!done.live) setSteps(old => ({ ...old, live: { state: 'done', detail: 'belum menjawab; alamat workers.dev baru bisa butuh beberapa menit' } }))
      setResult(done)
      setRecordProblem(await recordInstallation(token!, { accountId, workerName, usecase: bundle.release.usecase, version: bundle.release.version }))
    } catch (reason) {
      setSteps(old => ({ ...old, [current]: { state: 'failed', detail: (reason as Error).message } }))
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const account = accounts.find(item => item.id === accountId)
  const connect = config && <Connect config={config} busy={busy || adding.busy} setBusy={setBusy} resume={wanted}
    onConnected={next => void adding.add(next).then(saved => { if (saved) pickFrom(saved.accounts, wanted.account) })} />
  const kept = installed?.secretNames ?? []
  const typedList = bundle ? typedSecrets(bundle.release).filter(secret => !kept.includes(secret.name)) : []
  const generated = bundle ? [...bundle.release.secrets.filter(secret => secret.generate && !kept.includes(secret.name)).map(secret => secret.name), ...(installed ? [] : [SETUP_CODE])] : []
  const upgrading = !!installed

  return <div className="max-w-3xl space-y-6">
    <header className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Pasang aplikasi ke akun Cloudflare Anda</h1>
      <p className="text-muted-foreground">Aplikasi berjalan di akun Anda sendiri, di paket gratis Workers. Websiap tidak menyimpan rahasia aplikasi, dan tidak bisa membaca token Anda.</p>
    </header>

    {(error || adding.error) && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Ada masalah</AlertTitle><AlertDescription>{error || adding.error}</AlertDescription></Alert>}
    {adding.dialog}

    <Section number={1} title="Hubungkan Cloudflare" active={stage === 'connect'}
      description={cf && connection && account ? `Terhubung ke akun ${account.name}${connection.via === 'oauth' ? ' (berlaku sampai ' + new Date(connection.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ')' : ''}.` : undefined}>
      {!config ? <CardContent><Loader2 className="animate-spin" /></CardContent>
        : !cf ? <CardContent className="space-y-5">
          {accounts.length > 0 ? <>
            <AccountPicker accounts={accounts} onPick={setAccountId} />
            {connectingOther ? <div className="space-y-3">
              <p className="text-sm font-medium">Hubungkan akun lain</p>
              {connect}
            </div> : <Button variant="ghost" size="sm" onClick={() => setConnectingOther(true)}><Plus />Hubungkan akun lain</Button>}
          </> : connect}
        </CardContent> : null}
      {cf && !busy && stage !== 'install' && <CardFooter><button type="button" className="text-sm underline" onClick={() => setAccountId('')}>Ganti akun atau token</button></CardFooter>}
    </Section>

    <Section number={2} title="Pilih aplikasi" active={stage === 'choose'}>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {releases === null ? <Loader2 className="animate-spin" />
          : !releases.length ? <p className="text-sm text-muted-foreground">Belum ada aplikasi yang bisa dipasang.</p>
          : releases.map(release => {
            const selected = picked?.usecase === release.usecase
            return <button key={release.usecase} type="button" disabled={stage === 'connect' || stage === 'install' || busy} onClick={() => void choose(release.usecase)}
              className={`rounded-lg border p-4 text-left transition enabled:hover:border-primary disabled:cursor-not-allowed ${selected ? 'border-primary ring-2 ring-primary/30' : ''}`}>
              <span className="flex items-center gap-3"><AppIcon icon={release.icon} className="size-9" /><span className="flex-1 font-medium">{release.title}</span><Badge variant="secondary">v{release.version}</Badge></span>
              {release.description && <span className="mt-1 block text-sm text-muted-foreground">{release.description}</span>}
              <span className="mt-2 block text-xs text-muted-foreground">{releaseSize(release)}{release.r2Buckets.length ? ' · memakai R2' : ''}{release.vectorize?.length ? ' · memakai Vectorize' : ''}</span>
              {selected && busy && !bundle && <span className="mt-2 flex items-center gap-2 text-xs"><Loader2 className="size-3 animate-spin" />Mengunduh…</span>}
            </button>
          })}
      </CardContent>
    </Section>

    <Section number={3} title="Atur aplikasi" active={stage === 'configure'}>
      {bundle && stage !== 'install' && <CardContent className="space-y-5">
        <form className="space-y-4" onSubmit={prepare}>
          <fieldset disabled={busy || !!secrets} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="worker-name">Nama Worker</Label>
              <Input id="worker-name" value={workerName} onChange={event => setWorkerName(event.target.value.toLowerCase())} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" required maxLength={63} aria-describedby="worker-name-help" />
              {checking && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa nama…</p>}
              {nameProblem && <p className="text-xs text-destructive" role="alert">{nameProblem}</p>}
              <p id="worker-name-help" className="text-xs text-muted-foreground">Menjadi alamat <code>{workerName || 'nama'}.{subdomain ?? '<subdomain>'}.workers.dev</code>.{subdomain === null ? ' Akun ini belum punya subdomain workers.dev; dibuat otomatis saat dipasang.' : ''} Tidak bisa diganti setelah dipasang.{WORKER_NAME.test(workerName) && resourcesNote(bundle, workerName) ? ` ${resourcesNote(bundle, workerName)}` : ''}</p>
            </div>
            {typedList.map(secret => {
              const value = typed[secret.name] ?? ''
              const problem = value ? secretProblem(secret, value) : null
              return <div key={secret.name} className="space-y-2">
                <Label htmlFor={`secret-${secret.name}`}>{secret.name}</Label>
                <PasswordInput id={`secret-${secret.name}`} autoComplete="off" value={value} required minLength={secret.min} aria-invalid={!!problem}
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
                {picked?.notes && <p className="whitespace-pre-line">Yang baru: {picked.notes}</p>}
              </AlertDescription>
            </Alert>}
            {!secrets && <Button type="submit" disabled={checking || !!nameProblem}>{busy ? <Loader2 className="animate-spin" /> : null}Lanjut</Button>}
            {!secrets && busy && <p className="text-xs text-muted-foreground">Menyimpan kit pemulihan ke akun Cloudflare Anda…</p>}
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
          {kitNeeded && kitStored && <div className="space-y-2">
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /><span>Kit pemulihan{upgrading ? ', ditambah rahasia baru versi ini,' : ''} tersimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(workerName)}</code>). Websiap tidak menyimpan salinannya. Anda bisa mengunduhnya kapan saja dari Aplikasi saya.</span></p>
            <Button variant="outline" size="sm" onClick={downloadKit}><Download />Unduh salinan</Button>
          </div>}
          {kitNeeded && !kitStored && <>
            <p className="text-sm">Kit pemulihan tidak bisa disimpan di akun Cloudflare Anda{kitProblem ? ` (${kitProblem})` : ''}, jadi unduh dan simpan sendiri. {upgrading ? 'Kit ini berisi rahasia baru versi ini; rahasia lama tidak berubah.' : 'Kit berisi semua rahasia aplikasi dan kode setup admin pertama.'} Websiap tidak menyimpannya: tanpa kit ini, data terenkripsi tidak bisa dipulihkan bila aplikasi dipindah akun.</p>
            <Button variant="outline" onClick={downloadKit}><Download />Unduh kit pemulihan</Button>
            <div className="flex items-center gap-2">
              <Checkbox id="kit-saved" checked={kitSaved} onCheckedChange={checked => setKitSaved(checked === true)} />
              <Label htmlFor="kit-saved">Saya sudah menyimpan kit pemulihan di tempat aman</Label>
            </div>
          </>}
          <div className="flex gap-2">
            <Button disabled={!ready || busy} onClick={() => void run()}>{upgrading ? 'Perbarui' : 'Pasang'} {bundle.release.title}</Button>
            <Button variant="ghost" onClick={resetSecrets}>Ubah</Button>
          </div>
        </div>}
      </CardContent>}
    </Section>

    <Section number={4} title={upgrading ? 'Perbarui' : 'Pasang'} active={stage === 'install'}>
      {stage === 'install' && <CardContent className="space-y-4">
        <StepList steps={steps} />
        {busy && <p className="text-xs text-muted-foreground">Jangan tutup halaman ini sampai selesai.</p>}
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
        {result && <Button asChild variant="outline">
          <Link to={`/app/domain?account=${accountId}&worker=${encodeURIComponent(workerName)}`}><Globe />Pasang domain sendiri</Link>
        </Button>}
      </CardContent>}
    </Section>
  </div>
}

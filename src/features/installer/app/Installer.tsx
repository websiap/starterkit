/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, CheckCircle2, ChevronRight, CircleAlert, Download, ExternalLink, Globe, Loader2, Plus, RefreshCw, Search, Sparkles } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { Skeleton } from '@/ui/components/skeleton'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { APP_CATEGORIES, R2_NOTICE, kitNamespaceTitle, releaseSize, type AppCategory, type Catalog, type InstallerConfig, type MyInstallations, type Offer } from '../contract'
import { AppIcon } from './AppIcon'
import type { Bundle } from '../deploy/bundle'
import { relayClient, type Cf } from '../deploy/cloudflare'
import { accountSubdomain, inspectInstalled, install, VECTORIZE_PERMISSION, WORKER_NAME, type Installed, type InstallResult, type StepId } from '../deploy/install'
import { vectorizeIndexes } from '../deploy/script'
import { activeToken, connectionFor, isActive } from '../deploy/connections'
import { finishOAuth } from '../deploy/oauth'
import { Connect, CopyButton, download, getJson, isWanted, useAddToken, useConnections, useVault, type Wanted } from './Connect'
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

function Section({ number, title, description, summary, action, children, active, done = false, sectionRef }: {
  number: number
  title: string
  description?: string
  summary?: ReactNode
  action?: ReactNode
  children?: ReactNode
  active: boolean
  done?: boolean
  sectionRef?: RefObject<HTMLDivElement | null>
}) {
  return <Card ref={sectionRef} className={`scroll-mt-20 transition-colors ${active ? 'border-primary/40 shadow-xs' : done ? 'bg-muted/20' : 'opacity-60'}`} aria-current={active ? 'step' : undefined}>
    <CardHeader className={done ? 'py-4' : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-medium ${done ? 'bg-primary/15 text-primary' : active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
            {done ? <CheckCircle2 className="size-4" /> : number}
          </span>
          <div className="min-w-0">
            <CardTitle className="text-base sm:text-lg">{title}</CardTitle>
            {done && summary && <div className="mt-0.5 text-sm text-muted-foreground">{summary}</div>}
          </div>
        </div>
        {action}
      </div>
      {!done && description && <CardDescription>{description}</CardDescription>}
    </CardHeader>
    {!done && children}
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
  const catalog = useQuery<Catalog>({ queryKey: ['/api/releases'] })
  const releases = catalog.data?.releases
  const [category, setCategory] = useState<AppCategory | null>(null)
  const [search, setSearch] = useState('')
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
  const stageRefs: Record<Stage, RefObject<HTMLDivElement | null>> = {
    connect: useRef<HTMLDivElement>(null),
    choose: useRef<HTMLDivElement>(null),
    configure: useRef<HTMLDivElement>(null),
    install: useRef<HTMLDivElement>(null),
  }
  const previousStage = useRef<Stage>(stage)
  useEffect(() => {
    const order: Stage[] = ['connect', 'choose', 'configure', 'install']
    if (order.indexOf(stage) > order.indexOf(previousStage.current)) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      stageRefs[stage].current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    }
    previousStage.current = stage
  }, [stage])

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
    if (!wanted.app || picked || busy || !cf) return
    const app = wanted.app
    setWanted(NOTHING_WANTED)
    // A hidden app is not in the catalog, but whoever runs it still upgrades to the version an admin offers.
    void choose(app, wanted.worker)
  }, [wanted, picked, busy, cf])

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
      if (!WORKER_NAME.test(workerName)) throw new Error('Nama alamat aplikasi hanya boleh berisi huruf kecil, angka, dan tanda hubung (maksimal 63 karakter).')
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
  const activeError = error || adding.error
  const categories = useMemo(() => (Object.keys(APP_CATEGORIES) as AppCategory[]).filter(key => releases?.some(entry => entry.category === key)), [releases])
  const filteredReleases = useMemo(() => {
    if (!releases) return []
    const needle = search.trim().toLowerCase()
    return releases.filter(entry => (!category || entry.category === category)
      && (!needle || entry.title.toLowerCase().includes(needle) || entry.usecase.toLowerCase().includes(needle) || (entry.description ?? '').toLowerCase().includes(needle)))
  }, [releases, category, search])
  const wantedOffer = wanted.app ? releases?.find(entry => entry.usecase === wanted.app) : null
  const needsStorage = wantedOffer ? wantedOffer.r2Buckets.length > 0 : !releases || !!wanted.app || releases.some(entry => entry.r2Buckets.length > 0)
  const showSearch = !!search || (releases?.length ?? 0) >= 4
  const showCategories = !!category || categories.length > 1
  const resourceText = bundle && WORKER_NAME.test(workerName) ? resourcesNote(bundle, workerName) : ''
  const errorBox = activeError && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Ada masalah</AlertTitle><AlertDescription>{activeError}</AlertDescription></Alert>

  return <div className="max-w-3xl space-y-5">
    <header className="space-y-1.5">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Pasang aplikasi ke akun Cloudflare Anda</h1>
      <p className="text-muted-foreground">Aplikasi dan datanya berada di akun Anda. Websiap menggunakan token untuk meneruskan permintaan Anda ke Cloudflare.</p>
    </header>

    {!cf && wanted.app && <Alert>
      <Sparkles />
      <AlertTitle>Anda akan memasang {wantedOffer?.title ?? wanted.app}</AlertTitle>
      <AlertDescription>Hubungkan akun Cloudflare Anda untuk membuka pengaturan aplikasi ini.</AlertDescription>
    </Alert>}

    {!config && activeError && errorBox}
    {adding.dialog}

    <Section number={1} title="Hubungkan Cloudflare" active={stage === 'connect'} done={!!cf} sectionRef={stageRefs.connect}
      summary={cf && connection && account ? <span>{account.name}{connection.via === 'oauth' ? ` · berlaku sampai ${new Date(connection.expiresAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : ''}</span> : undefined}
      action={cf && !busy && stage !== 'install' ? <Button type="button" variant="outline" size="sm" onClick={() => setAccountId('')}>Ganti akun</Button> : undefined}>
      {!config ? <CardContent><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memuat konfigurasi…</p></CardContent>
        : !cf ? <CardContent className="space-y-4">
          {activeError && errorBox}
          {needsStorage &&
            <p className="text-sm text-muted-foreground">{wantedOffer ? R2_NOTICE : 'Untuk aplikasi yang menyimpan berkas, Cloudflare meminta metode pembayaran saat Anda mengaktifkan penyimpanan R2.'}</p>}
          {accounts.length > 0 ? <>
            <AccountPicker accounts={accounts} onPick={setAccountId} />
            {connectingOther ? <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Hubungkan akun lain</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConnectingOther(false)}>Batal</Button>
              </div>
              {connect}
            </div> : <Button variant="outline" size="sm" onClick={() => setConnectingOther(true)}><Plus />Hubungkan akun lain</Button>}
          </> : connect}
        </CardContent> : null}
    </Section>

    <Section number={2} title="Pilih aplikasi" active={stage === 'choose'} done={!!picked && !!bundle} sectionRef={stageRefs.choose}
      summary={picked && <span className="flex items-center gap-2"><span className="font-medium text-foreground">{picked.title}</span><span>v{picked.version}</span></span>}
      action={picked && bundle && !busy && stage !== 'install' ? <Button type="button" variant="outline" size="sm" onClick={() => { setPicked(null); setBundle(null); resetSecrets(); setError('') }}>Ubah</Button> : undefined}>
      {stage === 'choose' && <CardContent className="space-y-4">
        {activeError && errorBox}
        {catalog.isError ? <>
          <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>Daftar aplikasi gagal dimuat.</AlertDescription></Alert>
          <Button variant="outline" disabled={catalog.isFetching} onClick={() => void catalog.refetch()}><RefreshCw />Coba lagi</Button>
        </> : !releases ? <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="space-y-3 rounded-lg border p-4">
            <div className="flex items-center gap-3"><Skeleton className="size-9 rounded-xl" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-5 w-12 rounded-full" /></div>
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>)}
        </div>
          : !releases.length ? <p className="text-sm text-muted-foreground">Belum ada aplikasi yang bisa dipasang.</p>
          : <>
            {(showSearch || showCategories) && <div className="space-y-3">
              {showSearch && <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari aplikasi…" aria-label="Cari aplikasi" className="pl-9" />
              </div>}
              {showCategories && <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <Button type="button" size="sm" variant={category === null ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setCategory(null)}>Semua</Button>
                {categories.map(key => <Button key={key} type="button" size="sm" variant={category === key ? 'default' : 'outline'} className="flex-none rounded-full" onClick={() => setCategory(key)}>{APP_CATEGORIES[key]}</Button>)}
              </div>}
            </div>}
            {!filteredReleases.length ? <div className="text-center text-sm text-muted-foreground">
              <p>Tidak ada aplikasi yang cocok.</p>
              <Button variant="link" onClick={() => { setCategory(null); setSearch('') }}>Hapus filter</Button>
            </div>
              : <div className="grid gap-3 sm:grid-cols-2">{filteredReleases.map(release => {
                const selected = picked?.usecase === release.usecase
                return <button key={release.usecase} type="button" disabled={busy} onClick={() => void choose(release.usecase)}
                  className={`flex flex-col rounded-lg border p-4 text-left transition enabled:hover:border-primary disabled:cursor-not-allowed ${selected ? 'border-primary ring-2 ring-primary/30' : ''}`}>
                  <span className="flex items-center gap-3"><AppIcon icon={release.icon} className="size-9" /><span className="min-w-0 flex-1 truncate font-medium">{release.title}</span><Badge variant="secondary">v{release.version}</Badge></span>
                  {release.description && <span className="mt-2 block text-sm text-muted-foreground">{release.description}</span>}
                  <span className="mt-3 flex flex-wrap items-center gap-1.5">
                    {release.category && <Badge variant="outline" className="text-[11px]">{APP_CATEGORIES[release.category]}</Badge>}
                    {(release.vectorize?.length ?? 0) > 0 && <Badge variant="outline" className="text-[11px]">Pakai AI · Vectorize</Badge>}
                  </span>
                  {release.r2Buckets.length > 0 && <span className="mt-2 block text-sm">{R2_NOTICE}</span>}
                  <span className="mt-2 block text-xs text-muted-foreground">{releaseSize(release)}</span>
                  {selected && busy && !bundle && <span className="mt-2 flex items-center gap-2 text-xs text-primary"><Loader2 className="size-3 animate-spin" />Mengunduh paket rilis…</span>}
                </button>
              })}</div>}
          </>}
      </CardContent>}
    </Section>

    <Section number={3} title="Atur aplikasi" active={stage === 'configure'} done={stage === 'install'} sectionRef={stageRefs.configure}
      summary={bundle && <span><code>{workerName}.{subdomain ?? '<subdomain>'}.workers.dev</code></span>}>
      {bundle && stage === 'configure' && <CardContent className="space-y-5">
        <form className="space-y-4" onSubmit={prepare}>
          <fieldset disabled={busy || !!secrets} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="worker-name">Nama alamat aplikasi</Label>
              <Input id="worker-name" value={workerName} onChange={event => setWorkerName(event.target.value.toLowerCase())} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" required maxLength={63} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" aria-describedby="worker-name-help" />
              {checking && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa ketersediaan nama…</p>}
              {nameProblem && <p className="text-xs text-destructive" role="alert">{nameProblem}</p>}
              <div id="worker-name-help" className="space-y-2">
                <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Alamat web: <code className="font-medium break-all text-foreground">https://{workerName || 'nama'}.{subdomain ?? '<subdomain>'}.workers.dev</code>{subdomain === null ? ' (subdomain dibuat otomatis saat dipasang).' : '.'} Tidak bisa diganti setelah dipasang.</p>
                {resourceText && <p className="rounded-md border bg-card px-3 py-2 text-xs text-muted-foreground">{resourceText}</p>}
              </div>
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
            {activeError && !secrets && errorBox}
            {!secrets && <Button type="submit" className="w-full sm:w-auto" disabled={checking || !!nameProblem}>{busy ? <Loader2 className="animate-spin" /> : null}Lanjut</Button>}
            {!secrets && busy && <p className="text-xs text-muted-foreground">Menyimpan kit pemulihan ke akun Cloudflare Anda…</p>}
          </fieldset>
        </form>
        {secrets && <div className="space-y-3 rounded-lg border p-4">
          {installed && !!installed.newMigrations.length && <div className="space-y-2">
            <p className="text-sm">Versi {bundle.release.version} mengubah struktur database ({installed.newMigrations.join(', ')}). Perubahan ini tidak bisa dibatalkan, jadi buat backup dulu di <a className="underline" href={`https://${installed.host}/admin/backup`} target="_blank" rel="noreferrer">Admin &gt; Backup</a> aplikasi Anda.</p>
            <div className="flex items-start gap-2">
              <Checkbox id="backed-up" className="mt-0.5" checked={backedUp} onCheckedChange={checked => setBackedUp(checked === true)} />
              <Label htmlFor="backed-up" className="font-normal">Saya sudah membuat dan menyimpan backup</Label>
            </div>
          </div>}
          {kitNeeded && kitStored && <div className="space-y-2">
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /><span>Kit pemulihan{upgrading ? ', ditambah rahasia baru versi ini,' : ''} tersimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(workerName)}</code>). Websiap tidak menyimpan salinannya. Anda bisa mengunduhnya kapan saja dari Aplikasi saya.</span></p>
            <Button variant="outline" size="sm" onClick={downloadKit}><Download />Unduh salinan</Button>
          </div>}
          {kitNeeded && !kitStored && <>
            <p className="text-sm">Kit pemulihan tidak bisa disimpan di akun Cloudflare Anda{kitProblem ? ` (${kitProblem})` : ''}, jadi unduh dan simpan sendiri. {upgrading ? 'Kit ini berisi rahasia baru versi ini; rahasia lama tidak berubah.' : 'Kit berisi semua rahasia aplikasi dan kode setup admin pertama.'} Websiap tidak menyimpannya: tanpa kit ini, data terenkripsi tidak bisa dipulihkan bila aplikasi dipindah akun.</p>
            <Button variant="outline" onClick={downloadKit}><Download />Unduh kit pemulihan</Button>
            <div className="flex items-start gap-2">
              <Checkbox id="kit-saved" className="mt-0.5" checked={kitSaved} onCheckedChange={checked => setKitSaved(checked === true)} />
              <Label htmlFor="kit-saved" className="font-normal">Saya sudah menyimpan kit pemulihan di tempat aman</Label>
            </div>
          </>}
          {activeError && errorBox}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button className="flex-1 sm:flex-none" disabled={!ready || busy} onClick={() => void run()}>{upgrading ? 'Perbarui' : 'Pasang'} {bundle.release.title}</Button>
            <Button variant="ghost" onClick={resetSecrets}>Ubah</Button>
          </div>
        </div>}
      </CardContent>}
    </Section>

    <Section number={4} title={upgrading ? 'Perbarui' : 'Pasang'} active={stage === 'install'} sectionRef={stageRefs.install}>
      {stage === 'install' && <CardContent className="space-y-4">
        <StepList steps={steps} />
        {busy && <p className="text-xs text-muted-foreground">Jangan tutup halaman ini sampai selesai.</p>}
        {activeError && errorBox}
        {!busy && !result && <Button onClick={() => void run()}>Coba lagi</Button>}
        {result && recordProblem && <Alert><CircleAlert /><AlertTitle>Belum tercatat di Aplikasi saya</AlertTitle><AlertDescription>{recordProblem} Aplikasinya sendiri sudah berjalan; memperbaruinya nanti akan mencatatnya.</AlertDescription></Alert>}
        {result && secrets && installed && <Alert>
          <CheckCircle2 />
          <AlertTitle>{bundle?.release.title} diperbarui ke versi {bundle?.release.version} di {result.host}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Akun, data, dan rahasia Anda tidak berubah.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild><a href={result.url} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi</a></Button>
              <CopyButton text={result.url} label="Salin alamat" toastMessage="Alamat aplikasi disalin." size="default" />
            </div>
          </AlertDescription>
        </Alert>}
        {result && secrets && !installed && <Alert>
          <CheckCircle2 />
          <AlertTitle>{bundle?.release.title} terpasang di {result.host}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Buat admin pertama sekarang. Kode setup sudah diisi otomatis; salinannya ada di kit pemulihan.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild><a href={`${result.url}/setup#setup=${secrets[SETUP_CODE]}`} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi dan buat admin</a></Button>
              <CopyButton text={result.url} label="Salin alamat" toastMessage="Alamat aplikasi disalin." size="default" />
            </div>
          </AlertDescription>
        </Alert>}
        {result && <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/app/domain?account=${accountId}&worker=${encodeURIComponent(workerName)}`}><Globe />Pasang domain sendiri</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/app"><ArrowLeft />Kembali ke Aplikasi saya</Link>
          </Button>
        </div>}
      </CardContent>}
    </Section>
  </div>
}

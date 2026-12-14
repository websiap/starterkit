/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, CheckCircle2, ChevronRight, CircleAlert, Download, ExternalLink, Globe, Loader2, Plus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { Link, useBeforeUnload, useBlocker, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { kitNamespaceTitle, type MyInstallations, type Offer } from '../contract'
import { AppCatalog, Requirements } from './Catalog'
import type { Bundle } from '../deploy/bundle'
import { relayClient } from '../deploy/cloudflare'
import { accountSubdomain, inspectInstalled, install, VECTORIZE_PERMISSION, WORKER_NAME, type Installed, type InstallResult, type StepId } from '../deploy/install'
import { vectorizeIndexes } from '../deploy/script'
import { activeToken, connectionFor, isActive, selectAccount } from '../deploy/connections'
import { finishOAuth } from '../deploy/oauth'
import { Connect, CopyButton, download, isWanted, useAddToken, useConnections, useVault, type Wanted } from './Connect'
import { until, useInstallerConfig } from './Accounts'
import { canVectorize, loadRelease, probeHost, recordInstallation, resourcesNote, StepList, waitingSteps } from './Upgrade'
import { kitData, makeSecrets, recoveryKit, secretProblem, SETUP_CODE, typedSecrets, type KitData } from '../deploy/secrets'
import { saveKit } from '../deploy/kit'

type Stage = 'configure' | 'install'

function Section({ number, title, summary, action, children, active, done = false, sectionRef }: {
  number: number
  title: string
  summary?: ReactNode
  action?: ReactNode
  children?: ReactNode
  active: boolean
  done?: boolean
  sectionRef?: RefObject<HTMLDivElement | null>
}) {
  return <Card ref={sectionRef} className={`scroll-mt-20 transition-colors ${active ? 'border-primary/40 shadow-xs' : done ? 'bg-muted/20' : 'opacity-60'}`} aria-current={active ? 'step' : undefined}>
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-medium ${done ? 'bg-success/15 text-success' : active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
            {done ? <CheckCircle2 className="size-4" /> : number}
          </span>
          <div className="min-w-0">
            <CardTitle className="text-base sm:text-lg">{title}</CardTitle>
            {done && summary && <div className="mt-0.5 text-sm wrap-anywhere text-muted-foreground">{summary}</div>}
          </div>
        </div>
        {action}
      </div>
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
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  const callback = params.has('state') || params.has('error')
  const [selection, setSelection] = useState<{ wanted: Wanted; offer: Offer; key: string } | null>(null)
  if (callback) return <OAuthReturn />
  if (selection?.key === location.key) return <InstallFlow wanted={selection.wanted} offer={selection.offer} onBack={() => navigate('/app/pasang', { replace: true })} />
  return <AppCatalog onInstall={(wanted, offer) => setSelection({ wanted, offer, key: location.key })} />
}

function OAuthReturn() {
  useConnections() // Open the member's token store before adding the returned token.
  const config = useInstallerConfig()
  const navigate = useNavigate()
  const adding = useAddToken()
  const [resume, setResume] = useState<Wanted | null>(null)
  const [error, setError] = useState('')
  const [connected, setConnected] = useState<string | null>(null)
  const started = useRef(false)
  const clientId = config.data?.oauthClientId
  useEffect(() => {
    if (!clientId || started.current) return
    started.current = true
    finishOAuth(clientId, value => { if (isWanted(value)) setResume(value) }).then(async finished => {
      if (!finished || !isWanted(finished.resume)) throw new Error('Sesi login kedaluwarsa. Hubungkan lagi.')
      const saved = await adding.add(finished.token)
      if (!saved) { setError('Koneksi dibatalkan.'); return }
      if (finished.resume.returnTo) navigate(finished.resume.returnTo, { replace: true })
      else if (finished.resume.app) setConnected(selectAccount(saved.accounts, finished.resume.account))
      else navigate('/app/pasang', { replace: true })
    }).catch((reason: Error) => setError(reason.message))
  }, [clientId])
  const message = adding.error || error || (config.error || (config.data && !clientId) ? 'Login Cloudflare tidak tersedia.' : '')
  if (connected !== null && resume?.app) return <InstallFlow wanted={resume} initialAccount={connected} onBack={() => navigate('/app/pasang', { replace: true })} />
  const search = new URLSearchParams()
  if (resume?.app) search.set('app', resume.app)
  if (resume?.account) search.set('account', resume.account)
  if (resume?.worker) search.set('worker', resume.worker)
  return <div className="max-w-xl space-y-4">
    {adding.dialog}
    {message ? <>
      <Alert variant="destructive"><CircleAlert /><AlertDescription>{message}</AlertDescription></Alert>
      <Button asChild><Link replace to={resume?.returnTo ?? ('/app/pasang?' + search)}>Kembali dan coba lagi</Link></Button>
    </> : <p role="status">Memeriksa koneksi Cloudflare…</p>}
  </div>
}

function InstallFlow({ wanted, offer, initialAccount, onBack }: { wanted: Wanted; offer?: Offer; initialAccount?: string; onBack: () => void }) {
  const list = useConnections()
  const [choice, setChoice] = useState(initialAccount)
  const [connectingOther, setConnectingOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [locked, setLocked] = useState(false)
  const vault = useVault()
  const accounts = list.filter(entry => isActive(entry)).flatMap(entry => entry.accounts)
  const accountId = choice ?? (vault.state === 'loading' ? '' : selectAccount(accounts, wanted.account))
  const account = accounts.find(item => item.id === accountId)
  const token = account && activeToken(account.id)
  const config = useInstallerConfig()
  const adding = useAddToken()
  const release = useQuery({
    queryKey: ['installer:bundle', wanted.app], enabled: !!token, gcTime: 0, staleTime: 'static',
    queryFn: () => loadRelease(wanted.app),
  })
  const picked = release.data?.offer ?? offer
  const permissions = connectionFor(accountId)?.can[accountId]
  const missing = picked?.r2Buckets.length && !permissions?.r2 ? 'penyimpanan berkas R2' : picked?.vectorize?.length && !permissions?.vectorize ? 'Vectorize' : null
  const connect = config.data && <Connect config={config.data} busy={busy || adding.busy} setBusy={setBusy} resume={wanted}
    onConnected={next => void adding.add(next).then(saved => {
      if (saved) { setChoice(selectAccount(saved.accounts, wanted.account)); setConnectingOther(false) }
    })} />
  const expired = list.some(entry => !isActive(entry) && entry.accounts.some(item => !wanted.account || item.id === wanted.account))
  useEffect(() => { window.scrollTo(0, 0) }, [])
  if (vault.state === 'loading' && !choice) return <p role="status">Memeriksa akun Cloudflare…</p>
  return <div className="max-w-3xl space-y-5">
    {adding.dialog}
    <header className="space-y-2">
      <Button variant="ghost" size="sm" disabled={busy || adding.busy} onClick={onBack}><ArrowLeft />Kembali ke katalog</Button>
      <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere sm:text-3xl">Pasang {picked?.title ?? wanted.app}</h1>
      {picked && <Requirements app={picked} />}
    </header>
    <Section number={1} title="Akun Cloudflare" active={!token} done={!!token}
      summary={account?.name} action={token && !busy && !locked && <Button variant="outline" size="sm" onClick={() => setChoice('')}>Ganti akun</Button>}>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">WebSIAP mengelola pemasangan. Aplikasi dan datanya berada di akun Cloudflare Anda.</p>
        {adding.error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{adding.error}</AlertDescription></Alert>}
        {expired && <p className="text-sm">Koneksi Cloudflare berakhir. Hubungkan lagi untuk melanjutkan.</p>}
        {wanted.account && !accounts.some(item => item.id === wanted.account) && <p role="alert" className="text-sm">Akun yang diminta belum terhubung. Hubungkan akun tersebut atau pilih akun lain secara manual.</p>}
        {config.error && <Button variant="outline" onClick={() => void config.refetch()}>Coba lagi memuat koneksi</Button>}
        {config.isPending && <p role="status">Memuat pilihan koneksi…</p>}
        {accounts.length > 0 ? <>
          <AccountPicker accounts={accounts} onPick={setChoice} />
          <Button variant="outline" size="sm" disabled={busy || adding.busy} onClick={() => setConnectingOther(!connectingOther)}>{connectingOther ? 'Batal' : <><Plus />Hubungkan akun lain</>}</Button>
          {connectingOther && connect}
        </> : connect}
      </CardContent>
    </Section>
    {account && token && (missing && !locked ? <Alert><CircleAlert /><AlertDescription>
      Akses {missing} belum tersedia. Periksa layanan dan izin di Cloudflare, lalu gunakan Ganti akun untuk menghubungkan ulang.
    </AlertDescription></Alert> : release.isError ? <div className="space-y-3">
      <Alert variant="destructive"><CircleAlert /><AlertDescription>{release.error.message}</AlertDescription></Alert>
      <Button variant="outline" onClick={() => void release.refetch()}>Coba lagi</Button>
    </div> : !release.data ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" />Menyiapkan aplikasi…</p>
      : <Configuration key={accountId} accountId={accountId} token={token} picked={release.data.offer} bundle={release.data.bundle} name={wanted.worker} busy={busy} setBusy={setBusy} onLock={setLocked} />)}
  </div>
}

function Configuration({ accountId, token, picked, bundle, name, busy, setBusy, onLock }: {
  accountId: string; token: string; picked: Offer; bundle: Bundle; name: string
  busy: boolean; setBusy: (busy: boolean) => void; onLock: (locked: boolean) => void
}) {
  const [workerName, setWorkerName] = useState(WORKER_NAME.test(name) ? name : picked.usecase)
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [secrets, setSecrets] = useState<Record<string, string> | null>(null)
  const [kitSaved, setKitSaved] = useState(false)
  // The kit kept in the account's KV (deploy/kit.ts), or why it could not be (the user downloads it instead).
  const [kitStored, setKitStored] = useState<KitData | null>(null)
  const [kitProblem, setKitProblem] = useState('')
  // Retry state and typed secrets are scoped to this account and app.
  const [steps, setSteps] = useState(waitingSteps)
  const [result, setResult] = useState<InstallResult | null>(null)
  const [error, setError] = useState('')
  const [ownScripts] = useState(() => new Set<string>())
  // A Worker with this name that the release would replace (an upgrade), or why it cannot (`nameProblem`).
  const [installed, setInstalled] = useState<Installed | null>(null)
  const [nameProblem, setNameProblem] = useState('')
  const [checking, setChecking] = useState(true)
  const [backedUp, setBackedUp] = useState(false)
  // The account's workers.dev subdomain, to show the address; undefined while unknown, null when the account has none yet.
  const [subdomain, setSubdomain] = useState<string | null | undefined>(undefined)
  // Why the finished install could not be added to "Aplikasi saya" (the app itself is fine).
  const [recordProblem, setRecordProblem] = useState('')

  const cf = useMemo(() => relayClient(token), [token])
  // An upgrade keeps the secrets the app has, so a recovery kit is only for new ones; a backup comes first when the
  // new version adds database migrations.
  const kitNeeded = !installed || (!!secrets && Object.keys(secrets).length > 0)
  const ready = !!secrets && (kitSaved || !!kitStored || !kitNeeded) && (!installed?.newMigrations.length || backedUp)
  const stage: Stage = result || steps.verify.state !== 'waiting' ? 'install' : 'configure'
  const installRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stage === 'install') installRef.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [stage])
  // Back to the catalog can change only the query; guard that as well as leaving the page.
  useBlocker(busy)
  useBeforeUnload(event => { if (busy) event.preventDefault() })

  useEffect(() => {
    setSubdomain(undefined)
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
    if (!WORKER_NAME.test(workerName)) { setChecking(false); return }
    let current = true
    setChecking(true)
    const timer = setTimeout(() => {
      inspectInstalled(cf, accountId, workerName, bundle.release, probeHost)
        .then(found => { if (current) setInstalled(found) }, (reason: Error) => { if (current) setNameProblem(reason.message) })
        .finally(() => { if (current) setChecking(false) })
    }, 400)
    return () => { current = false; clearTimeout(timer) }
  }, [cf, accountId, bundle, workerName, secrets])

  function resetSecrets() {
    setSecrets(null)
    setKitSaved(false)
    setKitStored(null)
    setKitProblem('')
    setBackedUp(false)
  }

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (checking || busy || secrets) return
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
    if (!secrets) return
    download(`${workerName}-kit-pemulihan.txt`, recoveryKit(kitStored ?? kitData({ release: bundle.release, workerName, accountId, now: new Date() }, secrets)))
  }

  async function run() {
    if (!ready || !secrets || busy) return
    onLock(true)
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
      setRecordProblem(await recordInstallation(token, { accountId, workerName, usecase: bundle.release.usecase, version: bundle.release.version }))
    } catch (reason) {
      setSteps(old => ({ ...old, [current]: { state: 'failed', detail: (reason as Error).message } }))
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const kept = installed?.secretNames ?? []
  const typedList = typedSecrets(bundle.release).filter(secret => !kept.includes(secret.name))
  const generated = [...bundle.release.secrets.filter(secret => secret.generate && !kept.includes(secret.name)).map(secret => secret.name), ...(installed ? [] : [SETUP_CODE])]
  const upgrading = !!installed
  const resourceText = WORKER_NAME.test(workerName) ? resourcesNote(bundle, workerName) : ''
  const errorBox = error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Ada masalah</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>

  return <>
    <Section number={2} title="Atur aplikasi" active={stage === 'configure'} done={stage === 'install'}
      summary={<code className="break-all">{workerName}.{subdomain ?? '<subdomain>'}.workers.dev</code>}>
      {stage === 'configure' && <CardContent className="space-y-5">
        <form className="space-y-4" onSubmit={prepare}>
          <fieldset disabled={busy || !!secrets} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="worker-name">Nama alamat aplikasi</Label>
              <Input id="worker-name" value={workerName} onChange={event => setWorkerName(event.target.value.toLowerCase())} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" required maxLength={63} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" aria-describedby="worker-name-help" />
              {checking && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />Memeriksa ketersediaan nama…</p>}
              {nameProblem && <p className="text-xs text-destructive" role="alert">{nameProblem}</p>}
              <div id="worker-name-help" className="space-y-2">
                <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Alamat web: <code className="font-medium break-all text-foreground">https://{workerName || 'nama'}.{subdomain ?? '<subdomain>'}.workers.dev</code>{subdomain === null ? ' (subdomain dibuat otomatis saat dipasang).' : '.'} Tidak bisa diganti setelah dipasang.</p>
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
            {(generated.length > 0 || resourceText) && <details className="space-y-2 text-sm text-muted-foreground">
              <summary className="cursor-pointer">Informasi teknis</summary>
              {resourceText && <p className="wrap-anywhere">{resourceText}</p>}
              {generated.length > 0 && <p className="wrap-anywhere">Dibuat otomatis di browser ini: {generated.join(', ')}.</p>}
            </details>}
            {installed && <Alert>
              <CheckCircle2 />
              <AlertTitle>{installed.host} akan diperbarui dari versi {installed.version} ke {bundle.release.version}</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>Akun, data, dan rahasia yang sudah ada dipertahankan. Hanya kode aplikasi yang diganti{generated.length || typedList.length ? ', ditambah rahasia baru yang dibutuhkan versi ini' : ''}.</p>
                {picked.notes && <p className="whitespace-pre-line">Yang baru: {picked.notes}</p>}
              </AlertDescription>
            </Alert>}
            {!secrets && errorBox}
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
            <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /><span>Kit pemulihan{upgrading ? ', ditambah rahasia baru versi ini,' : ''} tersimpan di akun Cloudflare Anda sendiri (Workers KV, namespace <code>{kitNamespaceTitle(workerName)}</code>). WebSIAP tidak menyimpan salinannya. Anda bisa mengunduhnya kapan saja dari Aplikasi saya.</span></p>
            <Button variant="outline" size="sm" onClick={downloadKit}><Download />Unduh salinan</Button>
          </div>}
          {kitNeeded && !kitStored && <>
            <p className="text-sm">Kit pemulihan tidak bisa disimpan di akun Cloudflare Anda{kitProblem ? ` (${kitProblem})` : ''}, jadi unduh dan simpan sendiri. {upgrading ? 'Kit ini berisi rahasia baru versi ini; rahasia lama tidak berubah.' : 'Kit berisi semua rahasia aplikasi dan kode setup admin pertama.'} WebSIAP tidak menyimpannya: tanpa kit ini, data terenkripsi tidak bisa dipulihkan bila aplikasi dipindah akun.</p>
            <Button variant="outline" onClick={downloadKit}><Download />Unduh kit pemulihan</Button>
            <div className="flex items-start gap-2">
              <Checkbox id="kit-saved" className="mt-0.5" checked={kitSaved} onCheckedChange={checked => setKitSaved(checked === true)} />
              <Label htmlFor="kit-saved" className="font-normal">Saya sudah menyimpan kit pemulihan di tempat aman</Label>
            </div>
          </>}
          {errorBox}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button className="h-auto min-h-11 w-full whitespace-normal sm:w-auto" disabled={!ready || busy} onClick={() => void run()}>{upgrading ? 'Perbarui' : 'Pasang'} {picked.title}</Button>
            <Button variant="ghost" disabled={busy} onClick={resetSecrets}>Ubah</Button>
          </div>
        </div>}
      </CardContent>}
    </Section>

    <Section number={3} title={upgrading ? 'Perbarui' : 'Pasang'} active={stage === 'install'} sectionRef={installRef}>
      {stage === 'install' && <CardContent className="space-y-4">
        <StepList steps={steps} />
        {busy && <p className="text-xs text-muted-foreground">Jangan tutup halaman ini sampai selesai.</p>}
        {errorBox}
        {!busy && !result && <Button onClick={() => void run()}>Coba lagi</Button>}
        {result && recordProblem && <Alert><CircleAlert /><AlertTitle>Belum tercatat di Aplikasi saya</AlertTitle><AlertDescription>{recordProblem} Aplikasinya sendiri sudah berjalan; memperbaruinya nanti akan mencatatnya.</AlertDescription></Alert>}
        {result && secrets && installed && <Alert>
          <CheckCircle2 />
          <AlertTitle>{picked.title} diperbarui ke versi {picked.version} di {result.host}</AlertTitle>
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
          <AlertTitle>{picked.title} terpasang di {result.host}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>Buat akun admin pertama untuk aplikasi ini. Akun ini terpisah dari WebSIAP dan Cloudflare. Kode pengaturan sudah diisi otomatis dan tersimpan di kit pemulihan.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild className="h-auto min-h-11 whitespace-normal"><a href={`${result.url}/setup#setup=${secrets[SETUP_CODE]}`} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi dan buat admin</a></Button>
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
  </>
}

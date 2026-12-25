/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Circle, CircleAlert, ExternalLink, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { date } from '@/ui/shared'
import { canExportBackup, type Installation, type InstallationInput, type OfferDetail, type Probe, changesSince, type ReleaseChange } from '../contract'
import { readBundle, sha256Hex, type Bundle } from '../deploy/bundle'
import { relayClient } from '../deploy/cloudflare'
import { activeToken, connectionFor } from '../deploy/connections'
import { inspectInstalled, install, STEPS, type Installed, type StepId } from '../deploy/install'
import { saveKit } from '../deploy/kit'
import { aiBinding, browserBinding, r2Buckets, unsupportedBindings, vectorizeIndexes } from '../deploy/script'
import { kitData, makeSecrets, secretProblem, typedSecrets } from '../deploy/secrets'
import { NeedsToken } from './Accounts'
import { BackupButton } from './Tabs'
import { getJson, useConnections } from './Connect'

// Shared by the installer (/app/pasang) and the upgrade tab of an app's sheet: loading a release, the install steps,
// and recording the result in "Aplikasi saya".

/** The version an admin offers now (a newer one may have arrived since the page loaded), checked against its checksum. */
export async function loadRelease(usecase: string): Promise<{ offer: OfferDetail; bundle: Bundle }> {
  const offer = await getJson<OfferDetail>(`/api/releases/${encodeURIComponent(usecase)}`)
  const response = await fetch(`/api/releases/${offer.usecase}/${offer.version}/zip`)
  if (!response.ok) throw new Error('Gagal mengunduh rilis. Coba lagi.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (await sha256Hex(bytes) !== response.headers.get('X-Release-Sha256')) throw new Error('Berkas rilis tidak cocok dengan checksum-nya. Coba lagi.')
  const bundle = readBundle(bytes)
  const unsupported = unsupportedBindings(bundle.wrangler)
  if (unsupported.length) throw new Error(`Aplikasi ini memakai binding yang belum didukung installer: ${unsupported.join(', ')}.`)
  vectorizeIndexes(bundle, offer.usecase) // throws when release.json lacks an index's shape
  return { offer, bundle }
}

/** The notes of every version an upgrade passes, newest first; nothing when none has any. */
export function UpgradeNotes({ changes, running }: { changes: ReleaseChange[]; running: string }) {
  const passed = changesSince(changes, running)
  const noted = passed.filter(change => change.notes)
  if (!noted.length) return null
  const silent = passed.filter(change => !change.notes)
  return <section className="space-y-3" aria-label="Yang baru">
    <p className="text-sm font-medium">Yang baru sejak versi {running}</p>
    <ul className="max-h-80 space-y-3 overflow-y-auto rounded-lg border p-3" tabIndex={0} aria-label="Catatan tiap versi">
      {noted.map(change => <li key={change.version} className="space-y-1 text-sm">
        <p className="font-medium">Versi {change.version}{change.date && <span className="ml-2 font-normal text-muted-foreground">{date.format(new Date(change.date))}</span>}</p>
        <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">{change.notes}</p>
      </li>)}
    </ul>
    {silent.length > 0 && <p className="text-xs text-muted-foreground">Belum ada catatan untuk versi: {silent.map(change => change.version).join(', ')}.</p>}
  </section>
}

/** What the release sets up in the member's account besides the Worker, in Indonesian; '' when nothing. */
export function resourcesNote(bundle: Bundle, workerName: string) {
  const notes: string[] = []
  const buckets = r2Buckets(bundle, workerName).map(bucket => bucket.name)
  if (buckets.length) notes.push(`Bucket R2: ${buckets.join(', ')}.`)
  const indexes = vectorizeIndexes(bundle, workerName).map(index => index.name)
  if (indexes.length) notes.push(`Indeks Vectorize: ${indexes.join(', ')} (dibuat bila belum ada).`)
  if (aiBinding(bundle.wrangler)) notes.push('Memakai Workers AI.')
  if (indexes.length || aiBinding(bundle.wrangler)) notes.push('Workers AI dan Vectorize punya jatah gratis di paket Workers Free.')
  if (browserBinding(bundle.wrangler)) notes.push('Bisa memakai browser Cloudflare (Browser Run), dengan jatah gratis 10 menit per hari di paket Workers Free.')
  return notes.join(' ')
}

/** Whether the account's token was found able to use Vectorize (unknown for one tested before Vectorize: no). */
export const canVectorize = (accountId: string) => connectionFor(accountId)?.can[accountId]?.vectorize === true

/** Adds the finished install to "Aplikasi saya": '' when recorded, otherwise why not. */
export async function recordInstallation(token: string, input: InstallationInput): Promise<string> {
  const response = await fetch('/api/installations', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(input),
  }).catch(() => null)
  if (response?.ok) return ''
  const body = await response?.json<{ error?: string }>().catch(() => null)
  return body?.error ?? 'Gagal menghubungi WebSIAP.'
}

export const probeHost = (host: string) => getJson<Probe>(`/api/probe?host=${encodeURIComponent(host)}`)

export type StepState = { state: 'waiting' | 'running' | 'done' | 'failed'; detail?: string }
export const waitingSteps = () => Object.fromEntries(STEPS.map(step => [step.id, { state: 'waiting' }])) as Record<StepId, StepState>

/** Extracts a determinate upload ratio when `detail` reports `done/total berkas`. */
function uploadProgress(detail?: string): { done: number; total: number; percent: number } | null {
  const match = detail?.match(/^(\d+)\/(\d+)\s+berkas$/)
  if (!match) return null
  const done = Number(match[1])
  const total = Number(match[2])
  if (!total || done > total) return null
  return { done, total, percent: Math.round((done / total) * 100) }
}

export function StepList({ steps }: { steps: Record<StepId, StepState> }) {
  return <ol className="space-y-2.5">{STEPS.map(step => {
    const state = steps[step.id]
    const progress = state.state === 'running' ? uploadProgress(state.detail) : null
    return <li key={step.id} className="flex items-start gap-3 text-sm">
      {state.state === 'done' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : state.state === 'running' ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" /> : state.state === 'failed' ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <div className="min-w-0 flex-1 space-y-1">
        <span>{step.label}</span>
        {state.detail && <span className={`block text-xs ${state.state === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{state.detail}{progress ? ` (${progress.percent}%)` : ''}</span>}
        {progress && <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={step.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-200 ease-out" style={{ width: `${progress.percent}%` }} />
        </div>}
      </div>
    </li>
  })}</ol>
}

/**
 * The "Perbarui" tab: the offered version replaces the running one in place. Data, accounts, and secrets stay; only
 * what the new version adds is asked (a backup first when it changes the database, secrets it needs typed).
 * `onBusy` locks the sheet while Cloudflare is being changed.
 */
export function UpgradeTab({ installation, probe, onBusy }: { installation: Installation; probe: Probe | undefined; onBusy: (busy: boolean) => void }) {
  return <NeedsToken accountId={installation.account_id} accountName={installation.account_name} returnTo={`/app?view=${installation.id}&tab=perbarui`}>
    <UpgradeFlow installation={installation} canBackup={!!probe && canExportBackup(probe, installation.usecase)} onBusy={onBusy} />
  </NeedsToken>
}

function UpgradeFlow({ installation, canBackup, onBusy }: { installation: Installation; canBackup: boolean; onBusy: (busy: boolean) => void }) {
  const { account_id: accountId, worker_name: workerName } = installation
  useConnections()
  const token = activeToken(accountId)!
  const cf = useMemo(() => relayClient(token), [token])
  const queryClient = useQueryClient()
  const [plan, setPlan] = useState<{ offer: OfferDetail; bundle: Bundle; installed: Installed } | null>(null)
  const [problem, setProblem] = useState('')
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [backedUp, setBackedUp] = useState(false)
  // New secrets, once made, are kept: a retry sends the same values.
  const [secrets, setSecrets] = useState<Record<string, string> | null>(null)
  const [steps, setSteps] = useState(waitingSteps)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ url: string; recordProblem: string } | null>(null)
  const [ownScripts] = useState(() => new Set<string>())

  useEffect(() => {
    let current = true
    loadRelease(installation.usecase)
      .then(async ({ offer, bundle }) => {
        const installed = await inspectInstalled(cf, accountId, workerName, bundle.release, probeHost)
        if (!installed) throw new Error(`Worker "${workerName}" tidak ditemukan di akun ${installation.account_name}. Bila sudah dihapus, pasang ulang dari Pasang aplikasi.`)
        if (current) setPlan({ offer, bundle, installed })
      })
      .catch((reason: Error) => { if (current) setProblem(reason.message) })
    return () => { current = false }
  }, [cf, accountId, workerName, installation.usecase])

  // Closing the tab mid-upgrade would leave Cloudflare half changed until the next try.
  useEffect(() => {
    onBusy(running)
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [running])

  if (problem) return <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Belum bisa diperbarui</AlertTitle><AlertDescription>{problem}</AlertDescription></Alert>
  if (!plan) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Menyiapkan versi baru…</p>

  const { offer, bundle, installed } = plan
  const release = bundle.release
  // Stopped before anything changes when the new version needs Vectorize and the token was not found able to use it.
  const needsVectorize = vectorizeIndexes(bundle, workerName).length > 0
  if (needsVectorize && !canVectorize(accountId)) return <NeedsToken accountId={accountId} accountName={installation.account_name} need="vectorize" returnTo={`/app?view=${installation.id}&tab=perbarui`}>{null}</NeedsToken>
  const resources = resourcesNote(bundle, workerName)
  const toType = typedSecrets(release).filter(secret => !installed.secretNames.includes(secret.name))
  const migrations = installed.newMigrations
  const typedReady = toType.every(secret => !secretProblem(secret, typed[secret.name] ?? ''))
  const ready = typedReady && (!migrations.length || backedUp)

  async function run(event: FormEvent) {
    event.preventDefault()
    if (!ready || running) return
    setRunning(true)
    setError('')
    let made = secrets
    try {
      if (!made) {
        made = makeSecrets(release, bundle.wrangler.secrets?.required ?? [], typed, installed.secretNames)
        // The kit goes to the account's KV first; a failure stops here, before anything changes, and a retry saves it again.
        if (Object.keys(made).length) await saveKit(cf, accountId, kitData({ release, workerName, accountId, now: new Date() }, made), true)
        setSecrets(made)
      }
      setSteps(waitingSteps())
      let current: StepId = 'verify'
      try {
        const result = await install(cf, { accountId, workerName, bundle, secrets: made, ownScripts, upgrade: installed, backedUp }, {
          step: (id, state, detail) => { current = id; setSteps(old => ({ ...old, [id]: { state, detail } })) },
          probe: probeHost,
        })
        if (!result.live) setSteps(old => ({ ...old, live: { state: 'done', detail: 'belum menjawab; perubahan di Cloudflare bisa butuh beberapa menit' } }))
        const recordProblem = await recordInstallation(token, { accountId, workerName, usecase: release.usecase, version: release.version })
        setDone({ url: `https://${installation.custom_domain ?? result.host}`, recordProblem })
        void queryClient.invalidateQueries({ queryKey: ['/api/installations'] })
        void queryClient.invalidateQueries({ queryKey: [`/api/probe?host=${encodeURIComponent(installation.host)}&setup=1`] })
      } catch (reason) {
        setSteps(old => ({ ...old, [current]: { state: 'failed', detail: (reason as Error).message } }))
        throw reason
      }
    } catch (reason) {
      setError((reason as Error).message)
    } finally { setRunning(false) }
  }

  if (done) return <div className="space-y-4">
    <Alert><CheckCircle2 /><AlertTitle>{release.title ?? release.usecase} diperbarui ke versi {release.version}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>Akun, data, dan rahasia Anda tidak berubah.</p>
        <Button asChild size="sm"><a href={done.url} target="_blank" rel="noreferrer"><ExternalLink />Buka aplikasi</a></Button>
      </AlertDescription>
    </Alert>
    {done.recordProblem && <Alert><CircleAlert /><AlertTitle>Versi baru belum tercatat</AlertTitle><AlertDescription>{done.recordProblem} Aplikasinya sendiri sudah berjalan.</AlertDescription></Alert>}
    <StepList steps={steps} />
  </div>

  const started = Object.values(steps).some(step => step.state !== 'waiting')
  return <form className="space-y-5" onSubmit={run}>
    <div className="flex items-center gap-3 text-lg font-medium"><span>v{installed.version}</span><ArrowRight className="size-4 text-muted-foreground" /><span>v{release.version}</span></div>
    <UpgradeNotes changes={offer.changes} running={installed.version} />
    <p className="text-sm text-muted-foreground">Akun, data, dan rahasia yang sudah ada dipertahankan. Hanya kode aplikasi yang diganti{toType.length ? ', ditambah rahasia baru yang dibutuhkan versi ini' : ''}.</p>
    {resources && <p className="text-sm text-muted-foreground">{resources}</p>}

    <fieldset disabled={running || !!secrets} className="space-y-4">
      {toType.map(secret => {
        const value = typed[secret.name] ?? ''
        const issue = value ? secretProblem(secret, value) : null
        return <div key={secret.name} className="space-y-2">
          <Label htmlFor={`upgrade-${secret.name}`}>{secret.name}</Label>
          <PasswordInput id={`upgrade-${secret.name}`} autoComplete="off" value={value} required minLength={secret.min} aria-invalid={!!issue}
            onChange={event => setTyped(old => ({ ...old, [secret.name]: event.target.value }))} />
          {secret.help && <p className="text-xs whitespace-pre-line text-muted-foreground">{secret.help}</p>}
          {issue && <p className="text-xs text-destructive">{issue}</p>}
        </div>
      })}
    </fieldset>

    {migrations.length > 0 && <div className="space-y-2 rounded-lg border p-4">
      <p className="text-sm">Versi ini mengubah struktur database ({migrations.join(', ')}). Perubahan ini tidak bisa dibatalkan, jadi buat backup dulu{canBackup ? '' : <> di <a className="underline" href={`https://${installed.host}/admin/backup`} target="_blank" rel="noreferrer">Admin &gt; Backup</a> aplikasi Anda</>}.</p>
      {canBackup && !running && <BackupButton installation={installation} />}
      <div className="flex items-center gap-2">
        <Checkbox id="upgrade-backed-up" checked={backedUp} disabled={running} onCheckedChange={checked => setBackedUp(checked === true)} />
        <Label htmlFor="upgrade-backed-up">Saya sudah membuat dan menyimpan backup</Label>
      </div>
    </div>}

    {error && <Alert variant="destructive" role="alert"><CircleAlert /><AlertTitle>Pembaruan gagal</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
    {started && <StepList steps={steps} />}
    <div className="space-y-2">
      <Button type="submit" disabled={!ready || running}>{running ? <Loader2 className="animate-spin" /> : null}{started && !running ? 'Coba lagi' : `Perbarui ke ${release.version}`}</Button>
      {running && <p className="text-xs text-muted-foreground">Jangan tutup halaman ini sampai selesai.</p>}
    </div>
  </form>
}

/** @jsxImportSource react */
// /app/import: brings passwords from another app in. The file is read and encrypted here; the server gets EncStrings only.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, FileUp } from 'lucide-react'
import { MAX_FOLDERS, MAX_ITEMS } from '@/features/vaultkit/contract'
import { RequestError, useUnsaved } from '@/ui/shared'
import { PageHeader } from '@/ui/page'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { amount, Gate, Lines, message, StepTitle, typeCounts } from './Gate'
import { chosen, decodeFile, planImport, readImport, sealImport, type Parsed, type Plan, type Protected } from './import-file'
import { typeLabel } from './plain'
import { reload, sendImport, type OpenVault } from './session'
import { MasterForm } from './Unlock'

export default function ImportPage() {
  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Impor data" description="Masukkan kata sandi dari Bitwarden, Chrome, atau browser lain ke brankas ini." />
    <Gate>{vault => <Importer vault={vault} />}</Gate>
  </div>
}

type Step = { at: 'choose' } | { at: 'password'; file: Protected } | { at: 'preview'; plan: Plan; notice?: string } | { at: 'done'; items: number; folders: number }

function Importer({ vault }: { vault: OpenVault }) {
  const [step, setStep] = useState<Step>({ at: 'choose' })
  const preview = async (file: Parsed) => setStep({ at: 'preview', plan: await planImport(file, await reload()) })

  if (step.at === 'password') return <Card>
    <CardHeader><StepTitle>File ini dilindungi kata sandi</StepTitle><CardDescription>Isi kata sandi yang dibuat saat file diekspor. Ini bukan master password, kecuali Anda memakai yang sama.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <MasterForm id="file-password" label="Kata sandi file" submit="Buka file" busyLabel="Membuka…" onPassword={async password => preview(await step.file.open(password))} />
      <Button type="button" variant="ghost" onClick={() => setStep({ at: 'choose' })}>Pilih file lain</Button>
    </CardContent>
  </Card>
  if (step.at === 'preview') return <Preview vault={vault} plan={step.plan} notice={step.notice} onCancel={() => setStep({ at: 'choose' })} onDone={(items, folders) => setStep({ at: 'done', items, folders })}
    onUnknown={async () => {
      const plan = await planImport(step.plan.file, await reload())
      setStep({ at: 'preview', plan, notice: 'Koneksi terputus sebelum ada jawaban. Isi brankas sudah dibandingkan lagi: item yang sempat masuk sekarang terhitung sudah ada, jadi tidak akan masuk dua kali.' })
    }} />
  if (step.at === 'done') return <Card>
    <CardHeader>
      <StepTitle><span className="flex items-center gap-2"><CircleCheck className="size-5 text-success" aria-hidden /> {amount(step.items)} item masuk ke brankas</span></StepTitle>
      {step.folders > 0 && <CardDescription>{amount(step.folders)} folder baru dibuat.</CardDescription>}
    </CardHeader>
    <CardContent className="space-y-4">
      <Alert role="note"><AlertDescription><p><strong>Hapus file impornya sekarang.</strong> Kalau file itu tidak dilindungi kata sandi, siapa pun yang membukanya bisa membaca semua kata sandi Anda. Kosongkan juga keranjang sampah komputer, dan hapus salinannya di email atau chat.</p></AlertDescription></Alert>
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link to="/app">Lihat brankas</Link></Button>
        <Button type="button" variant="outline" onClick={() => setStep({ at: 'choose' })}>Impor file lain</Button>
      </div>
    </CardContent>
  </Card>
  return <Choose onFile={async file => { const read = readImport(decodeFile(new Uint8Array(await file.arrayBuffer()))); if ('open' in read) setStep({ at: 'password', file: read }); else await preview(read) }} />
}

function Choose({ onFile }: { onFile: (file: File) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file) return
    setBusy(true)
    setError('')
    try { await onFile(file) } catch (problem) { setError(message(problem)); setBusy(false) }
    input.value = '' // the same file can be chosen again
  }
  return <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2"><FileUp className="size-5" aria-hidden /> Pilih file</CardTitle>
      <CardDescription>File dibaca dan dienkripsi di browser ini. Isinya tidak pernah dikirim ke server dalam bentuk yang bisa dibaca.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="import-file">File ekspor (.json atau .csv, paling besar 20 MB)</Label>
        <Input id="import-file" type="file" accept=".json,.csv,.txt,application/json,text/csv" disabled={busy} onChange={event => void choose(event.currentTarget)} aria-invalid={error !== ''} aria-describedby={error ? 'import-error' : undefined} />
      </div>
      {busy && <p role="status" className="text-sm text-muted-foreground">Membaca file…</p>}
      {error && <Alert variant="destructive" role="alert" id="import-error"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="space-y-1 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Cara mendapatkan filenya</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Chrome:</strong> Setelan, Pengelola Sandi Google, Setelan, lalu Ekspor sandi.</li>
          <li><strong>Edge, Firefox, dan browser lain:</strong> cari menu ekspor kata sandi ke CSV.</li>
          <li><strong>Bitwarden:</strong> Pengaturan, Ekspor brankas. Pilih JSON, dengan atau tanpa kata sandi. JSON membawa lebih banyak isi daripada CSV.</li>
        </ul>
      </div>
      <p className="text-sm text-muted-foreground">Belum ada yang disimpan sampai Anda menyetujui ringkasannya.</p>
    </CardContent>
  </Card>
}

function Preview({ vault, plan, notice, onCancel, onDone, onUnknown }: {
  vault: OpenVault; plan: Plan; notice?: string; onCancel: () => void; onDone: (items: number, folders: number) => void; onUnknown: () => Promise<void>
}) {
  const [skip, setSkip] = useState(true)
  const [done, setDone] = useState<number | null>(null) // encrypted so far, while the import runs
  const [error, setError] = useState('')
  const busy = done !== null
  useUnsaved(false, busy)
  const { file, folders } = plan
  const { items, folders: created } = chosen(plan, skip)
  const duplicates = plan.items.filter(item => item.duplicate).length
  const full = vault.items.length + items.length > MAX_ITEMS || vault.folders.length + created.length > MAX_FOLDERS
  const empty = items.length === 0 && created.length === 0

  async function run() {
    setError('')
    setDone(0)
    try {
      const result = await sendImport(await sealImport(plan, skip, vault.key, setDone), vault)
      await reload().catch(() => { /* saved; the vault page loads the list again */ })
      return onDone(result.ciphers, result.folders)
    } catch (problem) {
      // Without an answer nobody knows whether it was saved: compare with the vault as it is now.
      const unknown = problem instanceof TypeError || problem instanceof RequestError && problem.status >= 500
      if (unknown) try { await onUnknown(); return setDone(null) } catch { return stop('Koneksi terputus sebelum ada jawaban, jadi belum pasti apakah item sudah masuk. Periksa brankas setelah internet tersambung, sebelum mengimpor lagi.') }
      stop(message(problem))
    }
  }
  const stop = (text: string) => { setError(text); setDone(null) }

  return <Card>
    <CardHeader>
      <StepTitle>Periksa sebelum mengimpor</StepTitle>
      <CardDescription>{file.source}: {amount(plan.items.length)} item bisa dibaca. Belum ada yang disimpan.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      {notice && <Alert role="alert"><AlertDescription>{notice}</AlertDescription></Alert>}
      {plan.items.length > 0 && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {typeCounts(plan.items.map(({ item }) => typeLabel(item.type))).map(([label, n]) => <div key={label} className="rounded-md border px-3 py-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{amount(n)}</dd></div>)}
      </dl>}
      {duplicates > 0 && <div className="flex items-start gap-2">
        <Checkbox id="skip" checked={skip} onCheckedChange={value => setSkip(value === true)} disabled={busy} />
        <div className="space-y-1">
          <Label htmlFor="skip" className="leading-snug">Lewati {amount(duplicates)} item yang sudah ada</Label>
          <p className="text-sm text-muted-foreground">Isinya sama persis dengan item di brankas atau di file ini. Item dengan nama sama tetapi kata sandi berbeda tetap masuk.</p>
        </div>
      </div>}
      {folders.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-medium">Folder ({amount(folders.length)})</h3>
        <Lines label="Folder" lines={folders.map(({ name, id }, at) => ({ name, reason: id ? 'sudah ada, dipakai lagi' : created.some(folder => folder.at === at) ? 'baru' : 'tidak dibuat, semua isinya dilewati' }))} />
      </section>}
      {file.problems.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-medium">Tidak ikut diimpor ({amount(file.problems.length)})</h3>
        <p className="text-sm text-muted-foreground">Catat yang penting, lalu tambahkan sendiri di brankas.</p>
        <Lines label="Tidak ikut diimpor" lines={file.problems.map(({ where, reason }) => ({ name: `${where}:`, reason }))} />
      </section>}
      {file.unknown.length > 0 && <p className="text-sm text-muted-foreground">File ini punya {amount(file.unknown.length)} jenis isian yang tidak disimpan VaultKit: <span className="break-words">{file.unknown.slice(0, 10).map(name => name.slice(0, 40)).join(', ')}{file.unknown.length > 10 && ', …'}</span>.</p>}
      {full && <Alert variant="destructive" role="alert"><AlertDescription>Brankas tidak cukup: paling banyak {amount(MAX_ITEMS)} item (sampah ikut dihitung) dan {amount(MAX_FOLDERS)} folder.</AlertDescription></Alert>}
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{busy ? done < items.length ? `Mengenkripsi ${amount(done)} dari ${amount(items.length)} item…` : 'Menyimpan…' : empty ? 'Tidak ada item baru untuk diimpor.' : ''}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void run()} disabled={busy || full || empty}>{busy ? 'Mengimpor…' : `Impor ${amount(items.length)} item`}</Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Batal</Button>
      </div>
    </CardContent>
  </Card>
}

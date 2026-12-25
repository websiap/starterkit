/** @jsxImportSource react */
// /app/export: the vault as a file, made in this browser after the master password was asked again.
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Download, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { PasswordInput } from '@/ui/PasswordInput'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { makeExport, type ExportFile, type Format } from './export-file'
import { amount, Gate, Lines, message, StepTitle } from './Gate'
import { openFresh } from './session'

const FILE_MIN = 12
const FORMATS: { value: Format; label: string; hint: string }[] = [
  { value: 'protected', label: 'JSON dengan kata sandi file (disarankan)', hint: 'Isinya terkunci. Bisa diimpor lagi di sini dan di aplikasi Bitwarden.' },
  { value: 'json', label: 'JSON biasa, tidak terkunci', hint: 'Berisi semuanya, dan bisa dibaca siapa pun yang memegang filenya.' },
  { value: 'csv', label: 'CSV, tidak terkunci', hint: 'Untuk pindah ke aplikasi lain. Hanya login dan catatan yang ikut.' },
]

export default function ExportPage() {
  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Ekspor data" description="Simpan salinan isi brankas sebagai file, untuk cadangan atau pindah ke aplikasi lain." />
    <Gate>{() => <Exporter />}</Gate>
  </div>
}

type Made = { file: ExportFile; format: Format }
function Exporter() {
  const [made, setMade] = useState<Made | null>(null)
  return made ? <Result {...made} onAgain={() => setMade(null)} /> : <Choose onMade={setMade} />
}

function Choose({ onMade }: { onMade: (made: Made) => void }) {
  const [format, setFormat] = useState<Format>('protected')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [master, setMaster] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = format === 'protected'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (locked && password.length < FILE_MIN) return setError(`Kata sandi file minimal ${FILE_MIN} karakter.`)
    if (locked && password !== confirm) return setError('Kedua kata sandi file tidak sama.')
    if (!locked && !understood) return setError('Centang dulu bahwa Anda mengerti file ini tidak terkunci.')
    if (!master) return setError('Isi master password.')
    setBusy(true)
    try {
      const vault = await openFresh(master)
      const file = await makeExport(vault, vault.key, format, password)
      onMade({ file, format })
    } catch (problem) {
      setError(message(problem))
      setMaster('')
      setBusy(false)
    }
  }

  return <Card>
    <CardHeader><CardTitle>Pilih bentuk file</CardTitle><CardDescription>File dibuat di browser ini. Server tidak pernah melihat isinya.</CardDescription></CardHeader>
    <CardContent>
      <form className="space-y-5" onSubmit={submit} noValidate>
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="sr-only">Bentuk file</legend>
          {FORMATS.map(({ value, label, hint }) => <label key={value} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <input type="radio" name="format" value={value} checked={format === value} onChange={() => { setFormat(value); setError('') }} className="mt-1 accent-primary outline-none" />
            <span className="space-y-0.5 text-sm"><span className="block font-medium">{label}</span><span className="block text-muted-foreground">{hint}</span></span>
          </label>)}
        </fieldset>
        {locked ? <>
          <div className="space-y-2">
            <Label htmlFor="file-password">Kata sandi file</Label>
            <NewPasswordField id="file-password" value={password} onChange={event => setPassword(event.target.value)} disabled={busy} hint="Catat di tempat aman: tanpa kata sandi ini, filenya tidak bisa dibuka siapa pun." />
          </div>
          <div className="space-y-2">
            <Label htmlFor="file-confirm">Ulangi kata sandi file</Label>
            <PasswordInput id="file-confirm" value={confirm} onChange={event => setConfirm(event.target.value)} autoComplete="new-password" disabled={busy} />
          </div>
        </> : <Alert variant="destructive" role="note">
          <TriangleAlert aria-hidden />
          <AlertDescription className="space-y-3">
            <p>File ini memuat semua kata sandi Anda sebagai teks biasa. Siapa pun yang mendapat filenya, juga lewat email, cloud, atau komputer yang dipakai bersama, bisa membaca semuanya.</p>
            <div className="flex items-start gap-2"><Checkbox id="plain" checked={understood} onCheckedChange={value => setUnderstood(value === true)} disabled={busy} /><Label htmlFor="plain" className="font-normal leading-snug">Saya mengerti, dan akan menghapus file ini setelah dipakai.</Label></div>
          </AlertDescription>
        </Alert>}
        <div className="space-y-2">
          <Label htmlFor="export-master">Master password</Label>
          <PasswordInput id="export-master" value={master} onChange={event => setMaster(event.target.value)} autoComplete="off" disabled={busy} />
          <p className="text-xs text-muted-foreground">Diminta lagi supaya orang lain yang memakai perangkat ini tidak bisa mengekspor.</p>
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button type="submit" disabled={busy}>{busy ? 'Membuat file…' : 'Buat file'}</Button>
      </form>
    </CardContent>
  </Card>
}

function Result({ file, format, onAgain }: Made & { onAgain: () => void }) {
  const [saved, setSaved] = useState(false)
  function download() {
    const url = URL.createObjectURL(new Blob([file.content], { type: format === 'csv' ? 'text/csv' : 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `vaultkit_${format === 'protected' ? 'terkunci' : 'ekspor'}_${new Date().toLocaleDateString('sv')}.${format === 'csv' ? 'csv' : 'json'}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setSaved(true)
  }
  return <Card>
    <CardHeader>
      <StepTitle>File siap: {amount(file.items)} item</StepTitle>
      <CardDescription>{file.missing.length ? 'Ada yang tidak ikut atau tidak utuh. Baca dulu sebelum mengunduh.' : 'Semua isi brankas ada di file ini.'}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {file.missing.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-medium">Tidak ikut atau tidak utuh ({amount(file.missing.length)})</h3>
        <Lines label="Tidak ikut atau tidak utuh" lines={file.missing.map(({ name, reason }) => ({ name: `${name}:`, reason }))} />
      </section>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={download}><Download /> Unduh file</Button>
        <Button type="button" variant="outline" onClick={onAgain}>Buat file lain</Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{!saved ? '' : format === 'protected' ? 'File diunduh. Simpan kata sandi filenya terpisah dari file ini.' : 'File diunduh. Hapus setelah dipakai, juga dari keranjang sampah.'}</p>
      {saved && format === 'protected' && <p className="text-sm text-muted-foreground">Untuk memastikan cadangan ini berfungsi, buka di halaman <Link className="underline" to="/app/import">Impor data</Link> sampai ringkasannya muncul, lalu batalkan.</p>}
    </CardContent>
  </Card>
}

/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { AlertCircle, Check, CheckCircle2, ClipboardPaste, Copy, KeyRound, Loader2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { EXPORT_NEEDS_PASSWORD, parseTokenInput, type ExportTokenRow, type ExportTokensResult, type TokenResult } from '@/features/cf/contract'
import { decryptPortableTokens, isEncryptedToken, PASSPHRASE_MAX, PASSPHRASE_MIN } from '@/features/cf/portable'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { guessMapping, type ImportField } from '@/ui/paste/mapping'
import { parsePaste, toTsv } from '@/ui/paste/parse'
import { PasswordInput } from '@/ui/PasswordInput'
import { queryClient, request, RequestError, type Workspace } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { shortAccountName } from './shared'

const FIELDS: ImportField[] = [
  { id: 'label', label: 'Label', required: true, aliases: ['nama', 'name', 'akun', 'account', 'klien'], hint: 'nama pengenal token (maks. 80 karakter)' },
  { id: 'token', label: 'Token', required: true, aliases: ['api token', 'apitoken', 'api_token', 'token terenkripsi', 'secret'], hint: 'API Token Cloudflare atau format cfm1: dari Ekspor' },
]

const EXAMPLE = [
  ['Label', 'Token'],
  ['Pribadi', 'tempel_api_token_cloudflare_atau_cfm1_di_sini'],
  ['Klien Toko', 'tempel_api_token_lainnya_di_sini'],
]

const NONE = '__none__'

function buildExportTsv(rows: ExportTokenRow[]): string {
  return toTsv([
    ['Label', 'Akun', '4 karakter terakhir', 'Token'],
    ...rows.map((r) => [r.label, r.accounts.map((a) => shortAccountName(a, r.label)).join(', '), r.last4, r.token]),
  ])
}

/**
 * Copy/paste encrypted TSV export dialog. The server checks the admin's own password first. Tokens are re-encrypted inside the Durable Object under the admin's
 * passphrase (`cfm1:...`) before reaching the browser; nothing is written to disk.
 */
export function ExportTokensDialog({ open, onOpenChange, totalTokens }: { open: boolean; onOpenChange: (open: boolean) => void; totalTokens: number }) {
  const { user } = useOutletContext<Workspace>()
  const [password, setPassword] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [tsv, setTsv] = useState('')
  const [count, setCount] = useState(0)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) {
      setPassword('')
      setPassphrase('')
      setConfirm('')
      setTsv('')
      setCount(0)
      setCopied(false)
      setError('')
    }
  }, [open])

  const generate = useMutation({
    mutationFn: () => request<ExportTokensResult>('/api/admin/cf/tokens/export', 'POST', { password, passphrase }),
    onSuccess: ({ rows }) => {
      setPassword('')
      if (!rows.length) {
        setError('Belum ada token untuk diekspor.')
        return
      }
      setTsv(buildExportTsv(rows))
      setCount(rows.length)
      setError('')
      setPassphrase('')
      setConfirm('')
    },
    onError: (e) => setError(e.message),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (passphrase.length < PASSPHRASE_MIN || passphrase.length > PASSPHRASE_MAX) {
      setError(`Passphrase harus ${PASSPHRASE_MIN}–${PASSPHRASE_MAX} karakter.`)
      return
    }
    if (passphrase !== confirm) {
      setError('Konfirmasi passphrase tidak sama.')
      return
    }
    setError('')
    generate.mutate()
  }

  async function copyTsv() {
    try {
      await navigator.clipboard.writeText(tsv)
      setCopied(true)
      toast.success(`${count} token disalin sebagai TSV. Tempel di Excel, Google Sheets, atau Impor massal.`)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error('Gagal menyalin otomatis. Pilih semua teks di kotak lalu tekan Ctrl/⌘+C.')
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!generate.isPending) onOpenChange(next) }}>
    <DialogContent className="sm:max-w-xl">
      {!tsv ? <form onSubmit={submit} className="min-w-0 space-y-4">
        <DialogHeader>
          <DialogTitle>Ekspor token (TSV terenkripsi)</DialogTitle>
          <DialogDescription>
            {totalTokens} token akan dienkripsi ulang dengan passphrase ini di server (format <code className="font-mono text-xs">cfm1:</code>) sebelum disalin ke papan klip. Bisa ditempel ke Excel, Google Sheets, atau langsung ke Impor massal di instance CF Manager lain.
          </DialogDescription>
        </DialogHeader>
        {user.has_password === false ? <Alert><AlertCircle /><AlertDescription>{EXPORT_NEEDS_PASSWORD}</AlertDescription></Alert> : <>
        <div className="space-y-2">
          <Label htmlFor="export-password">Kata sandi Anda</Label>
          <PasswordInput id="export-password" name="password" autoComplete="current-password" required maxLength={128} autoFocus
            value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} />
          <p className="text-xs text-muted-foreground">Kata sandi untuk masuk ke aplikasi ini, untuk memastikan ini Anda.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="export-pass">Passphrase ekspor</Label>
          <Input id="export-pass" type="password" autoComplete="new-password" value={passphrase} placeholder="Minimal 8 karakter" onChange={(e) => setPassphrase(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="export-pass-confirm">Ulangi passphrase</Label>
          <Input id="export-pass-confirm" type="password" autoComplete="new-password" value={confirm} placeholder="Ketik ulang passphrase" onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          Simpan passphrase secara terpisah dari data TSV. Tanpa passphrase yang sama, token terenkripsi tidak bisa didekripsi saat impor. Aktivitas ekspor dicatat di halaman Aktivitas.
        </div>
        </>}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={generate.isPending} onClick={() => onOpenChange(false)}>Batal</Button>
          <Button type="submit" disabled={generate.isPending || !password || passphrase.length < PASSPHRASE_MIN || !confirm}>
            {generate.isPending ? <><Loader2 className="animate-spin" />Menyiapkan…</> : <><Lock />Siapkan TSV terenkripsi</>}
          </Button>
        </DialogFooter>
      </form>
      : <div className="min-w-0 space-y-4">
        <DialogHeader>
          <DialogTitle>TSV terenkripsi siap disalin</DialogTitle>
          <DialogDescription>{count} token terenkripsi dengan prefix <code className="font-mono text-xs">cfm1:</code>. Tempel di spreadsheet atau langsung ke dialog Impor massal.</DialogDescription>
        </DialogHeader>
        <Textarea value={tsv} readOnly rows={8} spellCheck={false} className="field-sizing-fixed max-h-64 w-full min-w-0 overflow-auto font-mono text-xs whitespace-pre" onFocus={(e) => e.currentTarget.select()} />
        <p className="text-xs text-muted-foreground">Passphrase tidak disertakan dalam teks ini. Tutup dialog setelah selesai menyalin.</p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Tutup</Button>
          <Button type="button" onClick={() => void copyTsv()}>{copied ? <><Check />Tersalin</> : <><Copy />Salin TSV</>}</Button>
        </DialogFooter>
      </div>}
    </DialogContent>
  </Dialog>
}

type PreparedRow = {
  row: number
  label: string
  token: string
  last4: string
  wasEncrypted: boolean
  issue: string | null
}

type ImportOutcome = {
  row: number
  label: string
  last4: string
  status: 'pending' | 'running' | 'added' | 'present' | 'error'
  detail: string
}

/**
 * Bulk copy/paste token import sheet. Runs parsing, passphrase decryption (`cfm1:`), and format validation in the
 * browser, then saves rows one by one via `POST /api/admin/cf/tokens` so even 20–50 tokens never exceed Workers'
 * 50-subrequest limit.
 */
export function ImportTokensSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [step, setStep] = useState<'paste' | 'preview' | 'run'>('paste')
  const [text, setText] = useState('')
  const [hasHeader, setHasHeader] = useState(true)
  const [mapping, setMapping] = useState<Record<string, number | null>>({ label: null, token: null })
  const [passphrase, setPassphrase] = useState('')
  const [prepared, setPrepared] = useState<PreparedRow[]>([])
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [outcomes, setOutcomes] = useState<ImportOutcome[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const cells = useMemo(() => parsePaste(text), [text])
  const width = Math.max(0, ...cells.map((row) => row.length))
  const headers = useMemo(
    () => (hasHeader && cells[0] ? Array.from({ length: width }, (_, i) => cells[0]![i] || `Kolom ${i + 1}`) : Array.from({ length: width }, (_, i) => `Kolom ${i + 1}`)),
    [cells, hasHeader, width],
  )
  const body = useMemo(() => (hasHeader ? cells.slice(1) : cells), [cells, hasHeader])

  // Auto-guess column mapping whenever pasted data or header toggle changes.
  useEffect(() => {
    if (!cells.length) { setMapping({ label: null, token: null }); return }
    const guessed = hasHeader ? guessMapping(FIELDS, headers) : { label: null, token: null }
    // Fallback for headerless 2-column paste ("Label\tToken") or undetected token column (find column with cfm1: or token-like strings).
    if (guessed.token === null) {
      const sample = body.slice(0, 10)
      const byEncrypted = Array.from({ length: width }, (_, i) => i).find((i) => sample.some((r) => isEncryptedToken(r[i] ?? '')))
      if (byEncrypted !== undefined) guessed.token = byEncrypted
      else if (width >= 2) guessed.token = width - 1
    }
    if (guessed.label === null) {
      const firstFree = Array.from({ length: width }, (_, i) => i).find((i) => i !== guessed.token)
      if (firstFree !== undefined) guessed.label = firstFree
    }
    setMapping(guessed)
  }, [cells.length, hasHeader, headers.join('\0'), width]) // eslint-disable-line react-hooks/exhaustive-deps

  const encryptedCount = useMemo(() => {
    const tokenCol = mapping.token
    if (tokenCol === null || tokenCol === undefined) return 0
    return body.filter((r) => isEncryptedToken(r[tokenCol] ?? '')).length
  }, [body, mapping.token])

  function reset() {
    setStep('paste')
    setText('')
    setHasHeader(true)
    setMapping({ label: null, token: null })
    setPassphrase('')
    setPrepared([])
    setExcluded(new Set())
    setOutcomes([])
    setProgress(null)
    setBusy(false)
    setError('')
  }

  function close(next: boolean) {
    if (busy) return
    onOpenChange(next)
    if (!next) window.setTimeout(reset, 250)
  }

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(toTsv(EXAMPLE))
      toast.success('Contoh TSV disalin. Tempel di Excel atau Google Sheets, isi, lalu salin kembali ke sini.')
    } catch {
      toast.error('Gagal menyalin contoh.')
    }
  }

  async function preparePreview() {
    if (!body.length) return setError('Tidak ada baris data. Tempel data TSV terlebih dahulu.')
    if (body.length > 200) return setError(`Maksimal 200 token sekali impor; yang ditempel ${body.length}. Bagi menjadi beberapa tahap.`)
    if (mapping.label === null || mapping.label === undefined || mapping.token === null || mapping.token === undefined) {
      return setError('Pilih kolom Label dan kolom Token terlebih dahulu.')
    }
    if (mapping.label === mapping.token) return setError('Kolom Label dan kolom Token tidak boleh sama.')
    if (encryptedCount > 0 && !passphrase) return setError('Masukkan passphrase yang dipakai saat ekspor untuk mendekripsi token cfm1:.')

    setBusy(true)
    setError('')
    try {
      const labelIdx = mapping.label
      const tokenIdx = mapping.token
      const rawRows = body.map((r, row) => ({
        row,
        label: (r[labelIdx] ?? '').trim(),
        rawToken: (r[tokenIdx] ?? '').trim(),
      }))

      // Decrypt any `cfm1:` rows in the browser (PBKDF2 key is cached per salt).
      const encryptedRows = rawRows.filter((r) => isEncryptedToken(r.rawToken))
      const decryptedByRow = new Map<number, string>()
      if (encryptedRows.length) {
        const plaintexts = await decryptPortableTokens(passphrase, encryptedRows.map((r) => r.rawToken))
        encryptedRows.forEach((r, i) => decryptedByRow.set(r.row, plaintexts[i]!))
      }

      const seenTokens = new Set<string>()
      const nextPrepared: PreparedRow[] = rawRows.map((r) => {
        const wasEncrypted = decryptedByRow.has(r.row)
        const tokenValue = wasEncrypted ? decryptedByRow.get(r.row)! : r.rawToken
        const parsed = parseTokenInput({ label: r.label, token: tokenValue }, true)
        let issue: string | null = typeof parsed === 'string' ? parsed : null
        if (!issue && seenTokens.has(tokenValue)) issue = 'Token duplikat di dalam daftar tempelan ini.'
        if (!issue) seenTokens.add(tokenValue)
        const last4 = tokenValue.length >= 4 ? tokenValue.slice(-4) : '••••'
        return { row: r.row, label: r.label, token: tokenValue, last4, wasEncrypted, issue }
      })

      setPrepared(nextPrepared)
      setExcluded(new Set())
      setStep('preview')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca data tempelan.')
    } finally {
      setBusy(false)
    }
  }

  const included = prepared.filter((r) => !excluded.has(r.row))
  const blocking = included.filter((r) => r.issue !== null)

  async function runImport() {
    if (!included.length || blocking.length) return
    setBusy(true)
    setError('')
    const initial: ImportOutcome[] = included.map((r) => ({
      row: r.row,
      label: r.label,
      last4: r.last4,
      status: 'pending',
      detail: 'Menunggu…',
    }))
    setOutcomes(initial)
    setStep('run')

    const total = included.length
    for (let i = 0; i < total; i++) {
      const item = included[i]!
      setProgress({ done: i, total, current: item.label })
      setOutcomes((prev) => prev.map((o) => (o.row === item.row ? { ...o, status: 'running', detail: 'Memeriksa ke Cloudflare…' } : o)))
      try {
        const res = await request<TokenResult>('/api/admin/cf/tokens', 'POST', { label: item.label, token: item.token })
        const skippedNote = res.skipped.length ? ` (${res.skipped.length} akun sudah di token lain)` : ''
        setOutcomes((prev) => prev.map((o) => (o.row === item.row
          ? { ...o, status: 'added', detail: `Ditambahkan · ${res.token.accounts.length} akun${skippedNote}` }
          : o)))
      } catch (e) {
        const isPresent = e instanceof RequestError && e.status === 409
        const message = e instanceof Error ? e.message : 'Permintaan gagal.'
        setOutcomes((prev) => prev.map((o) => (o.row === item.row
          ? { ...o, status: isPresent ? 'present' : 'error', detail: message }
          : o)))
      }
      setProgress({ done: i + 1, total, current: item.label })
    }

    // Clear sensitive values from memory once import finishes.
    setPrepared([])
    setPassphrase('')
    setText('')
    setBusy(false)
    void queryClient.invalidateQueries({ queryKey: ['/api/admin/cf/tokens'] })
    void queryClient.invalidateQueries({ queryKey: ['/api/admin/cf/overview'] })
  }

  const summary = useMemo(() => ({
    added: outcomes.filter((o) => o.status === 'added').length,
    present: outcomes.filter((o) => o.status === 'present').length,
    error: outcomes.filter((o) => o.status === 'error').length,
  }), [outcomes])

  return <Sheet open={open} onOpenChange={close}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-4xl">
      <SheetHeader className="border-b">
        <SheetTitle>Impor massal token</SheetTitle>
        <SheetDescription>Tempel tabel TSV dari fitur Ekspor (<code className="font-mono text-xs">cfm1:</code>) atau dari Excel / Google Sheets (<code className="font-mono text-xs">Label</code> dan <code className="font-mono text-xs">Token</code>). Diproses di browser satu per satu.</SheetDescription>
        <ol className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs">
          {(['paste', 'preview', 'run'] as const).map((id, index) => <li key={id} className={cn('text-muted-foreground', step === id && 'font-medium text-foreground')}>
            {index + 1}. {{ paste: 'Tempel', preview: 'Periksa', run: 'Simpan' }[id]}
          </li>)}
        </ol>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}

        {step === 'paste' && <>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            autoFocus
            spellCheck={false}
            placeholder={'Tempel data TSV di sini (Ctrl/⌘+V).\n\nContoh:\nLabel\tToken\nPribadi\tcfm1:...'}
            className="field-sizing-fixed max-h-72 w-full min-w-0 overflow-auto font-mono text-xs whitespace-pre"
          />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={hasHeader} onCheckedChange={(v) => setHasHeader(v === true)} />Baris pertama adalah judul kolom</label>
            <div className="flex items-center gap-3">
              <span className="text-muted-foreground tabular-nums">{cells.length ? `${body.length} baris, ${width} kolom` : 'Belum ada data'}</span>
              <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => void copyExample()}><Copy />Salin contoh</Button>
            </div>
          </div>

          {cells.length > 0 && <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
            {FIELDS.map((field) => <div key={field.id} className="space-y-1.5">
              <Label className="text-xs">{field.label} <span className="text-destructive">*</span></Label>
              <Select
                value={mapping[field.id] === null || mapping[field.id] === undefined ? NONE : String(mapping[field.id])}
                onValueChange={(v) => setMapping({ ...mapping, [field.id]: v === NONE ? null : Number(v) })}
              >
                <SelectTrigger className="w-full bg-background" aria-label={`Kolom ${field.label}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>— Pilih kolom —</SelectItem>
                  {headers.map((h, i) => <SelectItem key={i} value={String(i)}>
                    {h}{body[0]?.[i] ? <span className="text-muted-foreground"> · {body[0][i]!.slice(0, 24)}{body[0][i]!.length > 24 ? '…' : ''}</span> : null}
                  </SelectItem>)}
                </SelectContent>
              </Select>
            </div>)}
          </div>}

          {encryptedCount > 0 && <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
            <div className="flex items-center gap-2 text-sm font-medium"><Lock className="size-4 text-primary" />Terdeteksi {encryptedCount} token terenkripsi (<code className="font-mono text-xs">cfm1:</code>)</div>
            <Label htmlFor="import-pass" className="text-xs text-muted-foreground">Masukkan passphrase yang digunakan saat ekspor. Dekripsi dilakukan langsung di browser Anda.</Label>
            <Input id="import-pass" type="password" autoComplete="off" value={passphrase} placeholder="Passphrase ekspor" onChange={(e) => setPassphrase(e.target.value)} />
          </div>}
        </>}

        {step === 'preview' && <div className="space-y-3">
          {blocking.length
            ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{blocking.length} baris bermasalah. Perbaiki lalu tempel ulang, atau lewati baris bermasalah.</AlertDescription></Alert>
            : <Alert><CheckCircle2 /><AlertDescription>{included.length} token valid dan siap diperiksa ke Cloudflare lalu disimpan.</AlertDescription></Alert>}
          <ul role="list" className="divide-y rounded-lg border sm:hidden">
            {prepared.map((r) => {
              const skip = excluded.has(r.row)
              return <li key={r.row} className={cn('space-y-1.5 p-3 text-sm', skip && 'opacity-40', r.issue && !skip && 'bg-destructive/5')}>
                <div className="flex items-start justify-between gap-2">
                  <label className="flex min-w-0 flex-1 items-start gap-2.5">
                    <Checkbox className="mt-0.5" checked={!skip} aria-label={`Ikutkan baris ${r.row + 1}`} onCheckedChange={(v) => {
                      const next = new Set(excluded)
                      if (v === true) next.delete(r.row); else next.add(r.row)
                      setExcluded(next)
                    }} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-all font-medium">{r.label || <span className="text-muted-foreground">—</span>}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">#{r.row + 1}</span>
                        <span>·</span>
                        <span className="font-mono">••••{r.last4}</span>
                        {r.wasEncrypted && <Badge variant="secondary" className="text-[11px]"><Lock className="size-3" />terdekripsi</Badge>}
                      </span>
                    </span>
                  </label>
                  <div className="shrink-0">
                    {!r.issue && <Badge variant="success">siap</Badge>}
                  </div>
                </div>
                {r.issue && <p className="pl-6 text-xs break-words text-destructive">{r.issue}</p>}
              </li>
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border sm:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 p-2 text-left">Ikut</th>
                  <th className="w-10 p-2 text-right">#</th>
                  <th className="p-2 text-left font-medium">Label</th>
                  <th className="p-2 text-left font-medium">Token</th>
                  <th className="p-2 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {prepared.map((r) => {
                  const skip = excluded.has(r.row)
                  return <tr key={r.row} className={cn('border-t align-middle', skip && 'opacity-40', r.issue && !skip && 'bg-destructive/5')}>
                    <td className="p-2"><Checkbox checked={!skip} aria-label={`Ikutkan baris ${r.row + 1}`} onCheckedChange={(v) => {
                      const next = new Set(excluded)
                      if (v === true) next.delete(r.row); else next.add(r.row)
                      setExcluded(next)
                    }} /></td>
                    <td className="p-2 text-right text-muted-foreground tabular-nums">{r.row + 1}</td>
                    <td className="p-2 font-medium">{r.label || <span className="text-muted-foreground">—</span>}</td>
                    <td className="p-2">
                      <span className="font-mono text-xs text-muted-foreground">••••{r.last4}</span>
                      {r.wasEncrypted && <Badge variant="secondary" className="ml-1.5 text-[11px]"><Lock className="size-3" />terdekripsi</Badge>}
                    </td>
                    <td className="p-2 text-xs">
                      {r.issue ? <span className="text-destructive">{r.issue}</span> : <Badge variant="success">siap</Badge>}
                    </td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
        </div>}

        {step === 'run' && <div className="space-y-4">
          {busy && progress && <Alert>
            <Loader2 className="animate-spin" />
            <AlertDescription><span>Memeriksa &amp; menyimpan {progress.done + 1 <= progress.total ? progress.done + 1 : progress.total} dari {progress.total}: <b>{progress.current}</b>…</span></AlertDescription>
          </Alert>}
          {!busy && <Alert>
            <CheckCircle2 />
            <AlertDescription><span>
              Selesai: <b>{summary.added} ditambahkan</b>, {summary.present} sudah ada, {summary.error} gagal. Akun baru otomatis masuk antrean sinkron.
            </span></AlertDescription>
          </Alert>}
          <ul role="list" className="divide-y rounded-lg border sm:hidden">
            {outcomes.map((o, idx) => <li key={o.row} className="space-y-1.5 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="break-all font-medium">{o.label}</div>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="tabular-nums">#{idx + 1}</span>
                    <span>·</span>
                    <span className="font-mono">••••{o.last4}</span>
                  </div>
                </div>
                <div className="shrink-0">
                  {o.status === 'pending' && <Badge variant="outline">menunggu</Badge>}
                  {o.status === 'running' && <Badge variant="secondary"><Loader2 className="size-3 animate-spin" />memeriksa</Badge>}
                  {o.status === 'added' && <Badge variant="success">ditambahkan</Badge>}
                  {o.status === 'present' && <Badge variant="secondary">sudah ada</Badge>}
                  {o.status === 'error' && <Badge variant="destructive">gagal</Badge>}
                </div>
              </div>
              <p className="text-xs break-words text-muted-foreground">{o.detail}</p>
            </li>)}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border sm:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 p-2 text-right">#</th>
                  <th className="p-2 text-left font-medium">Label</th>
                  <th className="p-2 text-left font-medium">Token</th>
                  <th className="p-2 text-left font-medium">Hasil</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.map((o, idx) => <tr key={o.row} className="border-t align-middle">
                  <td className="p-2 text-right text-muted-foreground tabular-nums">{idx + 1}</td>
                  <td className="p-2 font-medium">{o.label}</td>
                  <td className="p-2 font-mono text-xs text-muted-foreground">••••{o.last4}</td>
                  <td className="p-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {o.status === 'pending' && <Badge variant="outline">menunggu</Badge>}
                      {o.status === 'running' && <Badge variant="secondary"><Loader2 className="size-3 animate-spin" />memeriksa</Badge>}
                      {o.status === 'added' && <Badge variant="success">ditambahkan</Badge>}
                      {o.status === 'present' && <Badge variant="secondary">sudah ada</Badge>}
                      {o.status === 'error' && <Badge variant="destructive">gagal</Badge>}
                      <span className="text-muted-foreground">{o.detail}</span>
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>}
      </div>

      <SheetFooter className="flex-row flex-wrap items-center justify-between gap-2 border-t">
        <div>
          {step === 'preview' && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setError(''); setStep('paste') }}>Kembali</Button>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {step !== 'run' && <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>Batal</Button>}
          {step === 'paste' && <Button type="button" disabled={busy || !body.length} onClick={() => void preparePreview()}>
            {busy ? <><Loader2 className="animate-spin" />Mendekripsi…</> : <><ClipboardPaste />Periksa</>}
          </Button>}
          {step === 'preview' && <>
            {blocking.length > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setExcluded((prev) => new Set([...prev, ...blocking.map((r) => r.row)]))
            }}>Lewati baris bermasalah</Button>}
            <Button type="button" disabled={busy || blocking.length > 0 || !included.length} onClick={() => void runImport()}>
              <KeyRound />Impor {included.length} token
            </Button>
          </>}
          {step === 'run' && <>
            <Button type="button" variant="outline" disabled={busy} onClick={reset}>Impor lagi</Button>
            <Button type="button" disabled={busy} onClick={() => close(false)}>Tutup</Button>
          </>}
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>
}

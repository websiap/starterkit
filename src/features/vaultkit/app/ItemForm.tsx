/** @jsxImportSource react */
import { useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormSheet } from '@/ui/FormSheet'
import { PasswordInput } from '@/ui/PasswordInput'
import { RequestError, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { DEFAULT_OPTIONS, generatePassword, MAX_LENGTH, MIN_LENGTH, type GeneratorOptions, type Kind } from './generator'
import { emptyForm, KINDS, LOGIN, type Folder, type Form, type Item, type RawCipher } from './items'
import { saveItem } from './session'
import { parseTotp } from './totp'

const NO_FOLDER = 'none'

/** Creates an item (`raw` null) or edits the opened one. `onReload` opens the newest version after a refused save. */
export function ItemForm({ raw, initial, folders, passkeysOrFields, onClose, onSaved, onReload }: {
  raw: RawCipher | null
  initial: Form
  folders: Folder[]
  /** The item holds passkeys or custom fields, which this form does not show. */
  passkeysOrFields: boolean
  onClose: () => void
  onSaved: (item: Item) => void
  onReload: () => Promise<void>
}) {
  const [form, setForm] = useState(initial)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const kind = KINDS[form.type]!
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  useUnsaved(dirty, busy)
  const set = (change: Partial<Form>) => setForm(current => ({ ...current, ...change }))
  const setValue = (key: string, value: string) => setForm(current => ({ ...current, values: { ...current.values, [key]: value } }))

  async function submit() {
    if (!form.name.trim()) { setError('Isi nama item.'); document.getElementById('item-name')?.focus(); return }
    if (form.type === LOGIN && form.values.totp && form.values.totp !== initial.values.totp && !parseTotp(form.values.totp)) {
      setError('Kunci autentikator tidak dikenali. Tempel kode rahasia dari situsnya (huruf A–Z dan angka 2–7) atau alamat otpauth://.')
      document.getElementById('item-totp')?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const item = await saveItem(raw, raw && initial, { ...form, name: form.name.trim() })
      toast.success(raw ? 'Perubahan disimpan.' : 'Item ditambahkan.')
      onSaved(item)
    } catch (problem) {
      setStale(problem instanceof RequestError && problem.status === 409)
      setError(problem instanceof Error ? problem.message : 'Gagal menyimpan. Coba lagi.')
      setBusy(false)
    }
  }

  async function takeNewest() {
    setBusy(true)
    try { await onReload() } catch (problem) { setError(problem instanceof Error ? problem.message : 'Gagal memuat. Coba lagi.') }
    setBusy(false)
  }

  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={raw ? `Edit ${kind.label[0]!.toLowerCase()}${kind.label.slice(1)}` : `${kind.label} baru`}
    description="Dienkripsi di browser ini sebelum dikirim." dirty={dirty} busy={busy} onSubmit={() => void submit()} submitLabel={busy ? 'Menyimpan…' : 'Simpan'}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription className="space-y-2">
      <p>{error}</p>
      {stale && <>
        <p>Salin dulu yang masih Anda perlukan dari formulir ini, lalu muat versi terbaru dan ulangi perubahan Anda.</p>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void takeNewest()}><RefreshCw /> Muat versi terbaru</Button>
      </>}
    </AlertDescription></Alert>}
    <div className="space-y-2">
      <Label htmlFor="item-name">Nama</Label>
      <Input id="item-name" value={form.name} onChange={event => set({ name: event.target.value })} maxLength={500} autoComplete="off" autoFocus={!raw} disabled={busy} required placeholder={form.type === LOGIN ? 'Misalnya: Email kantor' : undefined} />
    </div>
    {kind.editable && kind.fields.map(({ key, label, secret, inputMode }) => <div key={key} className="space-y-2">
      <Label htmlFor={`item-${key}`}>{label}</Label>
      {secret
        ? <PasswordInput id={`item-${key}`} value={form.values[key]} onChange={event => setValue(key, event.target.value)} autoComplete="off" data-1p-ignore data-bwignore inputMode={inputMode} maxLength={5000} disabled={busy} className="font-mono" />
        : <Input id={`item-${key}`} value={form.values[key]} onChange={event => setValue(key, event.target.value)} autoComplete="off" data-1p-ignore data-bwignore inputMode={inputMode} maxLength={1000} disabled={busy} />}
      {form.type === LOGIN && key === 'password' && <Generator disabled={busy} onUse={password => setValue('password', password)} />}
      {key === 'totp' && <p className="text-xs text-muted-foreground">Kode rahasia dari pengaturan verifikasi dua langkah di situsnya. Setelah disimpan, item ini menampilkan kodenya.</p>}
    </div>)}
    {!kind.editable && <p className="text-sm text-muted-foreground">Kunci SSH hanya bisa diganti dari aplikasi Bitwarden. Nama, folder, dan catatannya bisa diedit di sini.</p>}
    {form.type === LOGIN && <fieldset className="space-y-2" disabled={busy}>
      <legend className="mb-2 text-sm font-medium">Situs web</legend>
      {form.websites.map((site, index) => <div key={index} className="flex gap-2">
        <Input aria-label={`Situs web ${index + 1}`} value={site.uri} inputMode="url" autoCapitalize="none" autoComplete="off" maxLength={5000} placeholder="https://contoh.com"
          onChange={event => set({ websites: form.websites.map((other, i) => i === index ? { ...other, uri: event.target.value } : other) })} />
        <Button type="button" variant="ghost" size="icon" aria-label={`Hapus situs web ${index + 1}`} onClick={() => set({ websites: form.websites.filter((_, i) => i !== index) })}><Trash2 /></Button>
      </div>)}
      <Button type="button" variant="outline" size="sm" onClick={() => set({ websites: [...form.websites, { from: null, uri: '' }] })}><Plus /> Tambah situs web</Button>
    </fieldset>}
    <div className="space-y-2">
      <Label htmlFor="item-notes">Catatan</Label>
      <Textarea id="item-notes" value={form.notes} onChange={event => set({ notes: event.target.value })} rows={form.type === 2 ? 10 : 4} maxLength={50_000} disabled={busy} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="item-folder">Folder</Label>
      <Select value={form.folderId ?? NO_FOLDER} onValueChange={value => set({ folderId: value === NO_FOLDER ? null : value })} disabled={busy}>
        <SelectTrigger id="item-folder" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={NO_FOLDER}>Tanpa folder</SelectItem>{folders.map(folder => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="flex items-center gap-2">
      <Checkbox id="item-favorite" checked={form.favorite} onCheckedChange={value => set({ favorite: value === true })} disabled={busy} />
      <Label htmlFor="item-favorite" className="font-normal">Favorit</Label>
    </div>
    {passkeysOrFields && <p className="text-xs text-muted-foreground">Passkey dan isian tambahan item ini tidak diubah oleh formulir ini.</p>}
  </FormSheet>
}

const KIND_LABELS: Record<Kind, string> = { upper: 'Huruf besar', lower: 'Huruf kecil', digits: 'Angka', symbols: 'Simbol' }

function Generator({ disabled, onUse }: { disabled: boolean; onUse: (password: string) => void }) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<GeneratorOptions>(DEFAULT_OPTIONS)
  const [password, setPassword] = useState('')
  const make = (next: GeneratorOptions) => { setOptions(next); setPassword(generatePassword(next)) }
  if (!open) return <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => { make(options); setOpen(true) }}><RefreshCw /> Buat kata sandi acak</Button>
  const chosen = (Object.keys(KIND_LABELS) as Kind[]).filter(kind => options[kind])
  return <div className="space-y-3 rounded-md border p-3" role="group" aria-label="Pembuat kata sandi">
    <output className="block font-mono text-sm break-all" aria-live="polite">{password}</output>
    <div className="space-y-1">
      <Label htmlFor="generator-length" className="font-normal">Panjang: {options.length} karakter</Label>
      <input id="generator-length" type="range" min={MIN_LENGTH} max={MAX_LENGTH} value={options.length} onChange={event => make({ ...options, length: Number(event.target.value) })} className="w-full accent-primary" />
    </div>
    <div className="grid grid-cols-2 gap-2">
      {(Object.keys(KIND_LABELS) as Kind[]).map(kind => <div key={kind} className="flex items-center gap-2">
        <Checkbox id={`generator-${kind}`} checked={options[kind]} disabled={chosen.length === 1 && options[kind]} onCheckedChange={value => make({ ...options, [kind]: value === true })} />
        <Label htmlFor={`generator-${kind}`} className="font-normal">{KIND_LABELS[kind]}</Label>
      </div>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" onClick={() => { onUse(password); setOpen(false) }}>Pakai</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => make(options)}><RefreshCw /> Acak lagi</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Tutup</Button>
    </div>
  </div>
}

export const newForm = (type: number, folder: string | null): Form => ({ ...emptyForm(type), folderId: folder })

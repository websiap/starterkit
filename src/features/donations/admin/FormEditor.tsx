/** @jsxImportSource react */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ArrowDown, ArrowUp, Beef, Boxes, Calculator, Eye, LayoutGrid, List, Package, PencilLine, Plus, Trash2, Wheat,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { displayAmount } from '@/features/donations/money'
import {
  DEFAULT_TEXTS, FIELD_TYPE_LABELS, FORM_ALLOCS, FORM_DEFAULTS, FORM_TYPE_META, FORM_TYPES,
  PAKET_UNITS, QURBAN_SHARES, ZAKAT_KIND_META, ZAKAT_KINDS, evalFormula, fieldKey,
  type FormAlloc, type FormConfig, type FormDonor, type FormField, type FormSpec, type FormTexts, type FormType,
  type QurbanShare,
} from '@/features/donations/form-meta'
import { FormView } from '@/features/donations/admin/form-view'
import type { CampaignDetail, CampaignForm } from '@/features/donations/contract'

// The workspace's "Formulir donasi" section (the prototype's four steps and its preview). The editor edits a local
// copy of the stored form; Simpan validates it against the server's allowlist, which stores it as a new
// immutable version — donations already made keep the version they were made under. The preview never submits;
// the server recomputes every total (DESIGN §3, §9).

const TYPE_ICONS: Record<FormType, typeof LayoutGrid> = {
  'preset-card': LayoutGrid, 'preset-list': List, bebas: PencilLine, paket: Package, multi: Boxes, qurban: Beef, zakat: Calculator, fitrah: Wheat,
}
const SHARE_LABELS: Record<QurbanShare, string> = { '1': '1 ekor', '1/7': '1/7 bagian', '1/9': '1/9 bagian', '1/10': '1/10 bagian' }

/** Reads a typed money/count field as an integer of stored units: digits only. */
const digits = (value: string) => {
  const n = Number(value.replace(/\D+/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const rp = (n: number, currency: 'IDR' | 'MYR') => displayAmount(BigInt(Math.trunc(n)), currency)

/** One editable money/count cell. */
function MoneyCell({ value, onChange, label, currency, placeholder = 'Rp' }: {
  value: number | null; onChange: (n: number | null) => void; label: string; currency: 'IDR' | 'MYR'; placeholder?: string
}) {
  return <Input inputMode="numeric" className="tabular-nums" aria-label={label} placeholder={placeholder}
    value={value ? rp(value, currency) : ''}
    onChange={e => onChange(digits(e.target.value) || null)} />
}

/** One add/remove/reorder row list with typed cells (the prototype's `rows`). */
function RowsEditor<T extends object>({ rows, cols, blank, addLabel, currency, onChange }: {
  rows: T[]
  cols: { key: keyof T & string; label: string; kind: 'money' | 'text' | 'pop' | 'share'; width: string }[]
  blank: () => T
  addLabel: string
  currency: 'IDR' | 'MYR'
  onChange: (rows: T[]) => void
}) {
  const move = (i: number, by: -1 | 1) => {
    const next = [...rows]
    const [row] = next.splice(i, 1)
    next.splice(i + by, 0, row)
    onChange(next)
  }
  return <div className="space-y-2">
    <div className="hidden gap-2 px-1 text-xs text-muted-foreground sm:flex">{cols.map(col => <span key={col.key} className={col.width}>{col.label}</span>)}</div>
    {rows.map((row, i) => <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 sm:flex-nowrap sm:border-0 sm:p-0">
      {cols.map(col => {
        const value = row[col.key]
        const set = (v: unknown) => { const next = [...rows]; (next[i] as Record<string, unknown>)[col.key] = v; onChange(next) }
        if (col.kind === 'money') return <div key={col.key} className={col.width}><MoneyCell value={(value as number | null) ?? null} onChange={set} label={col.label} currency={currency} /></div>
        if (col.kind === 'pop') return <label key={col.key} className="flex h-9 items-center gap-1.5 whitespace-nowrap text-xs">
          <Checkbox checked={value === true} onCheckedChange={v => set(v === true)} />Sering dipilih</label>
        if (col.kind === 'share') return <Select key={col.key} value={value as string} onValueChange={set}>
          <SelectTrigger className={col.width} aria-label={col.label}><SelectValue /></SelectTrigger>
          <SelectContent>{QURBAN_SHARES.map(s => <SelectItem key={s} value={s}>{SHARE_LABELS[s]}</SelectItem>)}</SelectContent>
        </Select>
        return <Input key={col.key} className={col.width} aria-label={col.label} placeholder={col.label} value={(value as string) ?? ''} onChange={e => set(e.target.value)} />
      })}
      <div className="ml-auto flex shrink-0">
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Naikkan" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Turunkan" disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Hapus" disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
      </div>
    </div>)}
    <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, blank()])}><Plus />{addLabel}</Button>
  </div>
}

/** The per-variant configuration editor (the prototype's step 2). */
function ConfigEditor({ type, config, currency, onChange }: { type: FormType; config: FormConfig; currency: 'IDR' | 'MYR'; onChange: (config: FormConfig) => void }) {
  const grid = (...cells: ReactNode[]) => <div className="grid gap-4 sm:grid-cols-2">{cells.map((cell, index) => <Fragment key={index}>{cell}</Fragment>)}</div>
  const field = (key: string) => (config as unknown as Record<string, unknown>)[key]
  const patch = (key: string, value: unknown) => onChange({ ...config, [key]: value } as unknown as FormConfig)
  const money = (key: string, label: string, hint = '') => {
    const value = field(key) as number | null | undefined
    return <div className="space-y-2"><Label>{label}</Label>
      <MoneyCell value={value ?? null} onChange={n => patch(key, n)} label={label} currency={currency} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
  }
  const count = money
  const text = (key: string, label: string) =>
    <div className="space-y-2"><Label>{label}</Label><Input value={(field(key) as string) ?? ''} aria-label={label} onChange={e => patch(key, e.target.value)} /></div>
  const check = (key: string, label: string) =>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={field(key) === true} onCheckedChange={v => patch(key, v === true)} />{label}</label>

  switch (type) {
    case 'preset-card': case 'preset-list': {
      const c = config as Extract<FormConfig, { kind: 'preset-card' | 'preset-list' }>
      return <div className="space-y-4">
        {c.kind === 'preset-card'
          ? <RowsEditor rows={c.amounts} cols={[{ key: 'n', label: 'Nominal', kind: 'money', width: 'w-full sm:w-48' }, { key: 'pop', label: '', kind: 'pop', width: '' }]}
            blank={() => ({ n: 0, pop: false })} addLabel="Tambah nominal" currency={currency} onChange={amounts => onChange({ ...c, amounts })} />
          : <RowsEditor rows={c.amounts} cols={[{ key: 'l', label: 'Label', kind: 'text', width: 'w-full sm:flex-1' }, { key: 'n', label: 'Nominal', kind: 'money', width: 'w-full sm:w-40' }, { key: 'pop', label: '', kind: 'pop', width: '' }]}
            blank={() => ({ n: 0, l: '', pop: false })} addLabel="Tambah pilihan" currency={currency} onChange={amounts => onChange({ ...c, amounts })} />}
        <div className="space-y-3 border-t pt-4">
          {check('other', 'Izinkan nominal lain')}
          {grid(money('min', 'Minimal'), money('max', 'Maksimal'))}
        </div>
      </div>
    }
    case 'bebas': {
      const c = config as Extract<FormConfig, { kind: 'bebas' }>
      return grid(money('min', 'Minimal'), money('max', 'Maksimal'), money('suggest', 'Nominal awal', 'Terisi saat formulir dibuka.'))
    }
    case 'paket': {
      const c = config as Extract<FormConfig, { kind: 'paket' }>
      return <div className="space-y-4">
        {grid(text('name', 'Nama paket'), money('price', 'Harga per satuan'),
          <div className="space-y-2"><Label>Satuan</Label>
            <Select value={c.unit} onValueChange={v => onChange({ ...c, unit: v as (typeof PAKET_UNITS)[number] })}>
              <SelectTrigger aria-label="Satuan"><SelectValue /></SelectTrigger>
              <SelectContent>{PAKET_UNITS.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
            </Select></div>, count('max', 'Jumlah maksimal per donasi'))}
      </div>
    }
    case 'multi': {
      const c = config as Extract<FormConfig, { kind: 'multi' }>
      return <div className="space-y-4">
        <RowsEditor rows={c.items} cols={[{ key: 'l', label: 'Nama paket', kind: 'text', width: 'w-full sm:flex-1' }, { key: 'n', label: 'Harga', kind: 'money', width: 'w-full sm:w-40' }]}
          blank={() => ({ l: '', n: 0 })} addLabel="Tambah paket" currency={currency} onChange={items => onChange({ ...c, items })} />
        <div className="border-t pt-4">{count('max', 'Jumlah maksimal per paket')}</div>
      </div>
    }
    case 'qurban': {
      const c = config as Extract<FormConfig, { kind: 'qurban' }>
      return <div className="space-y-4">
        <RowsEditor rows={c.animals} cols={[{ key: 'l', label: 'Hewan', kind: 'text', width: 'w-full sm:flex-1' }, { key: 'share', label: 'Bagian', kind: 'share', width: 'w-full sm:w-36' }, { key: 'n', label: 'Harga per bagian', kind: 'money', width: 'w-full sm:w-40' }]}
          blank={() => ({ l: '', share: '1' as QurbanShare, n: 0 })} addLabel="Tambah hewan" currency={currency} onChange={animals => onChange({ ...c, animals })} />
        <p className="text-xs text-muted-foreground">Donatur mengisi satu nama pequrban per bagian.</p>
      </div>
    }
    case 'zakat': {
      const c = config as Extract<FormConfig, { kind: 'zakat' }>
      return <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-medium">Jenis zakat yang ditawarkan</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {ZAKAT_KINDS.map(k => <label key={k} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <Checkbox checked={c.kinds.includes(k)} onCheckedChange={v => onChange({ ...c, kinds: v === true ? [...c.kinds, k] : c.kinds.filter(x => x !== k) })} />
              {ZAKAT_KIND_META[k].label}
            </label>)}
          </div>
        </div>
        {grid(money('gold', 'Harga emas per gram', 'Nisab = 85 g emas. Perbarui berkala.'), money('grain', 'Harga gabah per kg', 'Untuk zakat pertanian (nisab 653 kg).'))}
      </div>
    }
    case 'fitrah': {
      const c = config as Extract<FormConfig, { kind: 'fitrah' }>
      return grid(money('price', 'Nilai per jiwa', 'Sesuai ketetapan BAZNAS/daerah tahun ini.'), count('max', 'Jumlah jiwa maksimal'))
    }
  }
}

/** The donor options, extra fields and the total formula (the prototype's step 3). */
function DonorEditor({ donor, fields, formula, currency, previewTotal, samples, onSample, onChange }: {
  donor: FormDonor
  fields: FormField[]
  formula: { on: boolean; expr: string } | null
  currency: 'IDR' | 'MYR'
  previewTotal: number
  samples: Record<string, number>
  onSample: (key: string, n: number) => void
  onChange: (parts: { donor?: FormDonor; fields?: FormField[]; formula?: { on: boolean; expr: string } | null }) => void
}) {
  const exprRef = useRef<HTMLInputElement>(null)
  const names = useMemo(() => fields.filter(f => f.type === 'angka' && fieldKey(f.label)).map(f => fieldKey(f.label)), [fields])
  const expr = formula?.on ? formula.expr : ''
  const evaluated = useMemo(() => (expr ? evalFormula(expr, Object.fromEntries([['total', BigInt(previewTotal)], ...names.map(k => [k, BigInt(samples[k] ?? 0)])] as [string, bigint][])) : null), [expr, names, samples, previewTotal])
  const error = typeof evaluated === 'string' ? evaluated : ''
  const value = typeof evaluated === 'bigint' ? evaluated : null

  const move = (i: number, by: -1 | 1) => {
    const next = [...fields]
    const [row] = next.splice(i, 1)
    next.splice(i + by, 0, row)
    onChange({ fields: next })
  }
  return <div className="space-y-4">
    <label className="flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={donor.sapaan} onCheckedChange={v => onChange({ donor: { ...donor, sapaan: v === true } })} />
      <span className="flex-1">Sapaan<span className="block text-xs text-muted-foreground">Pilihan dipisah koma, tampil sebelum nama.</span>
        {donor.sapaan && <Input className="mt-2" value={donor.sapaanOptions} aria-label="Pilihan sapaan" onChange={e => onChange({ donor: { ...donor, sapaanOptions: e.target.value } })} />}
      </span>
    </label>
    <label className="flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={donor.anonim} onCheckedChange={v => onChange({ donor: { ...donor, anonim: v === true } })} />
      <span className="flex-1">Boleh sembunyikan nama<span className="block text-xs text-muted-foreground">Nama yang tampil di daftar donatur:</span>
        {donor.anonim && <Input className="mt-2" value={donor.anonimLabel} aria-label="Label anonim" onChange={e => onChange({ donor: { ...donor, anonimLabel: e.target.value } })} />}
      </span>
    </label>
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={donor.doa} onCheckedChange={v => onChange({ donor: { ...donor, doa: v === true } })} />Kolom doa (tampil publik setelah donasi lunas)</label>
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={donor.email} onCheckedChange={v => onChange({ donor: { ...donor, email: v === true } })} />Email (opsional, hanya disimpan)</label>

    <div className="space-y-3 border-t pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium">Field tambahan</p>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange({ fields: [...fields, { label: '', type: 'teks', req: false, options: [] }] })}><Plus />Tambah field</Button>
      </div>
      <div className="space-y-2">
        {fields.map((f, i) => <div key={i} className="space-y-2 rounded-lg border p-3">
          <Input value={f.label} placeholder="Pertanyaan, misal: Jumlah anak yang disantuni" aria-label="Label field"
            onChange={e => onChange({ fields: fields.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Select value={f.type} onValueChange={v => onChange({ fields: fields.map((x, j) => j === i ? { ...x, type: v as FormField['type'], options: [] } : x) })}>
              <SelectTrigger className="h-8 w-28" aria-label="Tipe field"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(FIELD_TYPE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <label className="flex items-center gap-1.5 text-xs">
              <Checkbox checked={f.req} onCheckedChange={v => onChange({ fields: fields.map((x, j) => j === i ? { ...x, req: v === true } : x) })} />Wajib</label>
            {f.type === 'angka' && <span className="text-xs text-muted-foreground">Nama di rumus: <code className="rounded bg-muted px-1.5 py-0.5">{fieldKey(f.label) || '—'}</code></span>}
            <Button type="button" variant="ghost" size="icon" className="ml-auto size-8" aria-label="Hapus field" onClick={() => onChange({ fields: fields.filter((_, j) => j !== i) })}><Trash2 /></Button>
          </div>
        </div>)}
        {fields.length === 0 && <p className="text-sm text-muted-foreground">Belum ada field tambahan.</p>}
      </div>

      <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={formula?.on === true} onCheckedChange={v => onChange({ formula: v === true ? { on: true, expr: formula?.expr || 'total' } : { on: false, expr: formula?.expr || '' } })} />
          <span><span className="font-medium">Hitung total bayar dari isian donatur</span>
            <span className="block text-xs text-muted-foreground">Pakai kalau total bergantung pada jawaban donatur, misalnya Rp 50.000 untuk setiap anak yang disantuni. Tanpa ini, total bayar sama dengan total donasi di langkah 2.</span>
          </span>
        </label>
        {formula?.on && <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Sisipkan:</span>
            {['total', ...names].map(n => <button key={n} type="button"
              className="rounded border bg-background px-1.5 py-0.5 font-mono hover:bg-accent"
              title={n === 'total' ? 'Total donasi dari langkah 2' : 'Jawaban donatur'}
              onClick={() => { const input = exprRef.current; if (!input) return; const at = input.selectionStart ?? input.value.length; input.value = input.value.slice(0, at) + n + input.value.slice(input.selectionEnd ?? at); input.focus(); onChange({ formula: { on: true, expr: input.value } }) }}>{n}</button>)}
            <span className="ml-1 text-muted-foreground">tanda: + − × ÷ ( )</span>
          </div>
          <Input ref={exprRef} className="font-mono" autoComplete="off" aria-label="Rumus total bayar" value={formula.expr}
            onChange={e => onChange({ formula: { on: true, expr: e.target.value } })} />
          {expr.trim() && (error
            ? <p className="text-xs text-destructive">{error}</p>
            : <p className="text-xs text-emerald-600">Rumus bisa dipakai.</p>)}
          {value !== null && !error && <p className="text-xs text-muted-foreground">Dengan isian di pratinjau: total {rp(previewTotal, currency)} = {displayAmount(value, currency)}. Ini yang dibayar donatur.</p>}
          {value !== null && !error && <div className="flex items-center justify-between gap-3 rounded-md bg-muted px-3 py-2">
            <span className="text-sm text-muted-foreground">Total bayar</span>
            <span className="font-semibold tabular-nums">{displayAmount(value, currency)}</span>
          </div>}
        </div>}
      </div>
    </div>
  </div>
}

/** The form texts (the prototype's step 4); empty falls back to the built-in defaults at render time. */
function TextsEditor({ texts, onChange }: { texts: FormTexts; onChange: (texts: FormTexts) => void }) {
  const set = (key: keyof FormTexts, value: string) => onChange({ ...texts, [key]: value })
  return <div className="grid gap-4 sm:grid-cols-2">
    <div className="space-y-2"><Label>Judul formulir</Label><Input value={texts.title} aria-label="Judul formulir" onChange={e => set('title', e.target.value)} /></div>
    <div className="space-y-2"><Label>Judul alokasi</Label>
      <Select value={texts.alloc} onValueChange={v => onChange({ ...texts, alloc: v as FormAlloc })}>
        <SelectTrigger aria-label="Judul alokasi"><SelectValue /></SelectTrigger>
        <SelectContent>{FORM_ALLOCS.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
      </Select></div>
    <div className="space-y-2 sm:col-span-2"><Label>Teks pengantar</Label><Textarea value={texts.intro} aria-label="Teks pengantar" onChange={e => set('intro', e.target.value)} /></div>
    <div className="space-y-2 sm:col-span-2"><Label>Info tambahan (popup)</Label><Textarea value={texts.info} aria-label="Info tambahan (popup)" placeholder="Misal: cara penyaluran atau ketentuan qurban" onChange={e => set('info', e.target.value)} /></div>
    <div className="space-y-2"><Label>Teks tombol</Label><Input value={texts.button} aria-label="Teks tombol" onChange={e => set('button', e.target.value)} /></div>
  </div>
}

/** The donor side of the preview, with sample extra-field answers feeding the formula. */
function DonorPreview({ donor, fields, samples, onSample }: {
  donor: FormDonor; fields: FormField[]; samples: Record<string, number>; onSample: (key: string, n: number) => void
}) {
  const sapaan = donor.sapaanOptions.split(',').map(s => s.trim()).filter(Boolean)
  return <div className="space-y-3 border-t pt-4">
    <div className="flex gap-2">
      {donor.sapaan && sapaan.length > 0 && <select className="input h-9 w-28 shrink-0 rounded-md border bg-transparent px-3 text-sm" aria-label="Sapaan">
        {sapaan.map(s => <option key={s}>{s}</option>)}</select>}
      <Input placeholder="Nama lengkap" aria-label="Nama" />
    </div>
    <Input placeholder="Nomor WhatsApp" inputMode="tel" aria-label="Nomor WhatsApp" />
    {donor.email && <Input placeholder="Email (opsional)" aria-label="Email" />}
    {fields.filter(f => f.label).map((f, i) => {
      const key = fieldKey(f.label)
      return <div key={i} className="space-y-1.5">
        <Label>{f.label}{f.req ? '' : <span className="font-normal text-muted-foreground"> (opsional)</span>}</Label>
        {f.type === 'pilihan'
          ? <select className="input h-9 w-full rounded-md border bg-transparent px-3 text-sm" aria-label={f.label}>
            {(f.options.length ? f.options : ['Pilihan 1', 'Pilihan 2']).map(o => <option key={o}>{o}</option>)}</select>
          : f.type === 'angka'
            ? <Input className="tabular-nums" inputMode="numeric" aria-label={f.label} value={samples[key] ?? ''} onChange={e => onSample(key, Number(e.target.value.replace(/\D+/g, '')) || 0)} />
            : <Input aria-label={f.label} />}
      </div>
    })}
    {donor.anonim && <label className="flex items-center gap-2 text-sm"><Checkbox />Tampilkan sebagai “{donor.anonimLabel || 'Hamba Allah'}”</label>}
    {donor.doa && <Textarea placeholder="Tulis doa atau dukungan (opsional)" aria-label="Doa" />}
  </div>
}

/** The live preview of the box, as the donor will see it. Never submits. */
function Preview({ spec, currency, samples, onSample, onTotal }: {
  spec: FormSpec; currency: 'IDR' | 'MYR'; samples: Record<string, number>
  onSample: (key: string, n: number) => void; onTotal: (total: number) => void
}) {
  return <div className="rounded-xl border bg-muted/40 p-4"><div className="space-y-4 rounded-xl border bg-background p-4">
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2"><p className="font-semibold">{spec.texts.title || DEFAULT_TEXTS.title}</p><span className="rounded-full border px-2.5 py-0.5 text-xs">{spec.texts.alloc}</span></div>
      {spec.texts.intro && <p className="text-sm text-muted-foreground">{spec.texts.intro}</p>}
      {spec.texts.info && <p className="text-xs text-primary underline-offset-4 hover:underline" role="button" tabIndex={0}>Info selengkapnya</p>}
    </div>
    <FormView type={spec.type} config={spec.config} currency={currency} onTotal={onTotal} />
    <DonorPreview donor={spec.donor} fields={spec.fields} samples={samples} onSample={onSample} />
    <Button type="button" className="w-full">{spec.texts.button || DEFAULT_TEXTS.button}</Button>
  </div></div>
}

/** The chosen variant as one row, with the full grid only while the type is being changed: a running campaign rarely
 *  changes its type, so the eight cards need not fill the page every time. */
function TypePicker({ type, onChange }: { type: FormType; onChange: (type: FormType) => void }) {
  const [open, setOpen] = useState(false)
  const Current = TYPE_ICONS[type]
  if (!open) {
    return <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div className="flex min-w-0 items-start gap-3 text-sm">
        <Current className="mt-0.5 size-4 shrink-0 text-primary" />
        <span><span className="block font-medium">{FORM_TYPE_META[type].label}</span><span className="block text-xs text-muted-foreground">{FORM_TYPE_META[type].desc}</span></span>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Ganti jenis</Button>
    </div>
  }
  return <div className="space-y-2">
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Jenis formulir">
      {FORM_TYPES.map(t => {
        const Icon = TYPE_ICONS[t]
        return <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => { onChange(t); setOpen(false) }}
          className="flex items-start gap-3 rounded-lg border p-3 text-left text-sm hover:bg-accent aria-checked:border-primary aria-checked:bg-primary/5 aria-checked:ring-1 aria-checked:ring-primary">
          <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
          <span><span className="block font-medium">{FORM_TYPE_META[t].label}</span><span className="block text-xs text-muted-foreground">{FORM_TYPE_META[t].desc}</span></span>
        </button>
      })}
    </div>
    <p className="text-xs text-muted-foreground">Mengganti jenis mengatur ulang nominal di langkah 2 ke contoh bawaan jenis itu.</p>
  </div>
}

const specOf = (form: CampaignForm): FormSpec =>
  ({ type: form.type, config: form.config, donor: form.donor, fields: form.fields, formula: form.formula, texts: form.texts })

export function FormEditor({ campaign }: { campaign: CampaignDetail }) {
  const FORM_URL = `/api/admin/kampanye/${campaign.id}/formulir`
  const client = useQueryClient()
  const { data } = useQuery<{ form: CampaignForm }>({ queryKey: [FORM_URL] })
  const stored = data?.form ?? null
  const [spec, setSpec] = useState<FormSpec | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [previewTotal, setPreviewTotal] = useState(0)
  const [samples, setSamples] = useState<Record<string, number>>({})
  const [previewOpen, setPreviewOpen] = useState(false)

  // Editing works on a local copy, reseeded when the server's version changes (a save, or another editor).
  useEffect(() => {
    if (!stored) return
    setSpec(specOf(stored))
  }, [stored])
  const dirty = useMemo(() => !!stored && !!spec && JSON.stringify(spec) !== JSON.stringify(specOf(stored)), [stored, spec])
  if (!spec) return <Card><CardContent className="text-sm text-muted-foreground">Memuat…</CardContent></Card>

  const currency = campaign.currency as 'IDR' | 'MYR'
  const changeType = (type: FormType) => setSpec(s => s && (s.type === type ? s : { ...s, type, config: FORM_DEFAULTS[type] }))
  const onSample = (key: string, n: number) => setSamples(s => ({ ...s, [key]: n }))
  const save = async () => {
    setBusy(true); setError('')
    try {
      const response = await fetch(FORM_URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(spec) })
      const body = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Gagal menyimpan.')
      client.invalidateQueries({ queryKey: [FORM_URL] })
      toast.success(`Formulir disimpan sebagai versi ${(body as { form?: CampaignForm }).form?.version ?? '?'}.`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Gagal menyimpan.') }
    setBusy(false)
  }

  const step = (n: number, title: string, hint: string) => <div className="flex items-center gap-3">
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{n}</span>
    <div><h3 className="font-semibold">{title}</h3><p className="text-sm text-muted-foreground">{hint}</p></div>
  </div>
  const preview = <Preview spec={spec} currency={currency} samples={samples} onSample={onSample} onTotal={setPreviewTotal} />

  // On a wide screen the preview stays beside the editor and sticks while the steps scroll (scrolling inside itself when
  // it is taller than the window). "Wide" is the width of this section (48rem, a 1440px window), not of the window,
  // because the app sidebar and the workspace navigation already take part of the screen. Narrower, a button opens it.
  return <div className="@container space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Formulir donasi</h2>
        <p className="text-sm text-muted-foreground">Yang diisi donatur di halaman kampanye. Server tetap menghitung ulang setiap total.</p>
      </div>
      <div className="flex items-center gap-2">
        {stored && <span className="rounded-full border px-2.5 py-0.5 text-xs">Versi {stored.version} · sejak {stored.since ? new Date(stored.since).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span>}
        <Button type="button" variant="outline" size="sm" className="@3xl:hidden" onClick={() => setPreviewOpen(true)}><Eye />Pratinjau</Button>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        <Card className="gap-4 py-5">
          <CardHeader className="px-5">{step(1, 'Jenis formulir', 'Donasi lama tetap memakai versi formulir saat donasi dibuat.')}</CardHeader>
          <CardContent className="px-5"><TypePicker type={spec.type} onChange={changeType} /></CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="px-5">{step(2, FORM_TYPE_META[spec.type].label === 'Nominal bebas' ? 'Nominal' : FORM_TYPE_META[spec.type].label, currency === 'MYR' ? 'Nilai dalam Ringgit. Urutan di sini sama dengan urutan di halaman.' : 'Nilai dalam Rupiah. Urutan di sini sama dengan urutan di halaman.')}</CardHeader>
          <CardContent className="px-5"><ConfigEditor type={spec.type} config={spec.config} currency={currency} onChange={config => setSpec(s => s && { ...s, config })} /></CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="px-5">{step(3, 'Isian donatur', 'Nama dan nomor WhatsApp selalu diminta.')}</CardHeader>
          <CardContent className="px-5">
            <DonorEditor donor={spec.donor} fields={spec.fields} formula={spec.formula} currency={currency} previewTotal={previewTotal}
              samples={samples} onSample={onSample}
              onChange={parts => setSpec(s => s && { ...s, ...parts })} />
          </CardContent>
        </Card>

        <Card className="gap-4 py-5">
          <CardHeader className="px-5">{step(4, 'Teks formulir', 'Kosongkan untuk memakai teks bawaan.')}</CardHeader>
          <CardContent className="px-5"><TextsEditor texts={spec.texts} onChange={texts => setSpec(s => s && { ...s, texts })} /></CardContent>
        </Card>

        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        {/* Always within reach: the bar stays at the bottom of the screen while the steps scroll under it. */}
        <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-2 border-t bg-background px-1 py-3">
          <p className="mr-auto text-sm text-muted-foreground" aria-live="polite">{dirty ? 'Belum disimpan.' : 'Tersimpan.'}</p>
          <Button variant="outline" disabled={!dirty || busy} onClick={() => { if (stored) setSpec(specOf(stored)) }}>Batal</Button>
          <Button onClick={save} disabled={!dirty || busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>

      <div className="hidden @3xl:block @3xl:sticky @3xl:top-4 @3xl:self-start @3xl:max-h-[calc(100vh-2rem)] @3xl:overflow-y-auto">
        <p className="mb-2 text-sm font-medium">Pratinjau</p>
        {/* Drawn at 85% so the donor's box (laid out for a ~23rem column) fits the 20rem side column whole. */}
        <div className="[zoom:0.85]">{preview}</div>
      </div>
    </div>
    <Sheet open={previewOpen} onOpenChange={setPreviewOpen}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader><SheetTitle>Pratinjau</SheetTitle><SheetDescription>Tidak mengirim donasi.</SheetDescription></SheetHeader>
        <div className="px-4 pb-4">{preview}</div>
      </SheetContent>
    </Sheet>
  </div>
}

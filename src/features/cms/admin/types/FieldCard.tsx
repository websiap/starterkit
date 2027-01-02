/** @jsxImportSource react */
// One field of the type form: its header with the move, copy, and remove buttons, and its settings when opened.
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, Trash2 } from 'lucide-react'
import { LIMITS, type ContentTypeSummary, type FieldType } from '@/features/cms/content-types/contract'
import { KINDS } from '@/features/cms/content-types/form'
import { converterFor } from '@/features/cms/migrations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { conditionSources, optionsOf, startInside, type Draft, type Row } from './draft'
import { InsideFields } from './InsideFields'

export const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive'

export function Setting({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    {error && <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p>}
  </div>
}

export function Check({ id, checked, disabled, onChange, title, about }: { id: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; title: string; about?: string }) {
  return <label className="flex items-start gap-3 text-sm" htmlFor={id}>
    <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    <span><span className="font-medium">{title}</span>{about && <span className="block text-xs text-muted-foreground">{about}</span>}</span>
  </label>
}

type Props = {
  row: Row
  draft: Draft
  index: number
  open: boolean
  /** A shipped field of a built-in type. */
  locked: boolean
  builtin: boolean
  /** Whether the type has pages on the site. */
  pages: boolean
  /** How many entries hold a value in it. */
  filled: number
  /** The same for a field inside it, by stored name. */
  subFilled: (name: string) => number
  /** How many entries the type has. */
  entries: number
  types: ContentTypeSummary[]
  errors: Record<string, string>
  onToggle: () => void
  onChange: (change: Partial<Row>) => void
  onTitle: () => void
  onMove: (to: number) => void
  onDrag: (from: string | null) => void
  onDrop: () => void
  onCopy: () => void
  onRemove: () => void
}

export function FieldCard({ row, draft, index, open, locked, builtin, pages, filled, subFilled, entries, types, errors, onToggle, onChange, onTitle, onMove, onDrag, onDrop, onCopy, onRemove }: Props) {
  const id = `row-${row.key}`
  const name = row.label.trim() || 'Isian tanpa nama'
  const isTitle = row.key === draft.titleKey
  const error = (setting: string) => errors[`${row.key}.${setting}`]
  const invalid = (setting: string) => ({ 'aria-invalid': !!error(setting), 'aria-describedby': error(setting) ? `${id}-${setting}-error` : undefined })
  const sources = conditionSources(draft, row)
  const source = row.showIf ? sources.find(candidate => candidate.key === row.showIf!.source) : undefined
  // A saved field with values may only become a kind that can read them.
  const saved = row.stored?.type
  const allowed = (kind: FieldType) => !saved || kind === saved || !filled || !!converterFor(saved, kind)
  const fixedTarget = !!row.stored && filled > 0

  return <Card className="py-0" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); onDrop() }}>
    <CardContent className="space-y-4 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Dragging is an extra for a mouse: "Naik" and "Turun" do the same. */}
        <span draggable aria-hidden="true" title="Seret untuk memindahkan" className="cursor-grab text-muted-foreground"
          onDragStart={event => { event.dataTransfer.setData('text/plain', row.key); onDrag(row.key) }} onDragEnd={() => onDrag(null)}><GripVertical className="size-4" /></span>
        <button type="button" id={`${id}-open`} aria-expanded={open} className="flex min-w-40 flex-1 flex-wrap items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={onToggle}>
          <ChevronDown className={`size-4 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
          <span className="font-medium break-all">{name}</span>
          <Badge variant="secondary">{KINDS[row.type].label}</Badge>
          {isTitle && <Badge variant="outline">Judul</Badge>}
          {row.required && <Badge variant="outline">Wajib</Badge>}
          {locked && <Badge variant="outline">Bawaan</Badge>}
          {Object.keys(errors).some(key => key.startsWith(`${row.key}.`)) && <Badge variant="destructive">Periksa</Badge>}
        </button>
        <span className="flex">
          <Button type="button" variant="ghost" size="icon" className="size-8" id={`${id}-up`} disabled={!index} aria-label={`Naik, ${name}`} title="Naik" onClick={() => onMove(index - 1)}><ArrowUp /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-8" id={`${id}-down`} disabled={index === draft.rows.length - 1} aria-label={`Turun, ${name}`} title="Turun" onClick={() => onMove(index + 1)}><ArrowDown /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Duplikat ${name}`} title="Duplikat" onClick={onCopy}><Copy /></Button>
          <Button type="button" variant="ghost" size="icon" className="size-8 text-destructive" disabled={locked || isTitle} aria-label={`Hapus ${name}`}
            title={locked ? 'Isian bawaan tidak bisa dihapus' : isTitle ? 'Pilih judul lain dulu' : 'Hapus'} onClick={onRemove}><Trash2 /></Button>
        </span>
      </div>

      {open && <div className="space-y-4 border-t pt-4">
        <Setting id={`${id}-label`} label="Nama isian" error={error('label')}>
          <Input id={`${id}-label`} value={row.label} maxLength={LIMITS.labelLength} {...invalid('label')} onChange={event => onChange({ label: event.target.value })} />
        </Setting>
        <Setting id={`${id}-type`} label="Jenis isian" hint={locked ? 'Isian bawaan: jenis dan wajibnya tetap, karena situs memakainya.' : saved && filled ? 'Sudah ada isinya: hanya jenis yang bisa menerima isi lama yang bisa dipilih.' : KINDS[row.type].about}>
          <select id={`${id}-type`} className={selectClass} value={row.type} disabled={locked || isTitle}
            onChange={event => {
              const type = event.target.value as FieldType
              onChange({ type, initial: '', maxLength: '', min: '', max: '', rupiah: false, ...(row.inside.length ? {} : { inside: startInside(type, row.public) }) })
            }}>
            {(Object.keys(KINDS) as FieldType[]).map(kind => <option key={kind} value={kind} disabled={!allowed(kind)}>{KINDS[kind].label}{allowed(kind) ? '' : ' (isi lama tidak bisa dipindah)'}</option>)}
          </select>
        </Setting>
        {row.type === 'select' && <Setting id={`${id}-options`} label="Pilihan" hint="Satu pilihan per baris." error={error('options')}>
          <Textarea id={`${id}-options`} className="min-h-24" value={row.options} disabled={locked} {...invalid('options')} onChange={event => onChange({ options: event.target.value })} />
        </Setting>}
        {(row.type === 'relation' || row.type === 'relations') && <>
          <Setting id={`${id}-target`} label="Ambil dari" error={error('target')}>
            <select id={`${id}-target`} className={selectClass} value={row.target} disabled={locked || fixedTarget} {...invalid('target')} onChange={event => onChange({ target: event.target.value })}>
              <option value="">Pilih jenis konten…</option>
              {types.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
            </select>
          </Setting>
          <fieldset className="space-y-2 text-sm">
            <legend className="font-medium">Kalau yang dipilih dihapus</legend>
            <label className="flex gap-2"><input type="radio" name={`${id}-delete`} checked={row.onDelete === 'restrict'} disabled={locked} onChange={() => onChange({ onDelete: 'restrict' })} /><span>Cegah. Tidak bisa dihapus selama masih dipilih di sini.</span></label>
            <label className="flex gap-2"><input type="radio" name={`${id}-delete`} checked={row.onDelete === 'clear'} disabled={locked || row.required} onChange={() => onChange({ onDelete: 'clear' })} /><span>Boleh, isian ini jadi kosong.{row.required && <span className="text-muted-foreground"> Tidak bisa untuk isian wajib.</span>}</span></label>
          </fieldset>
        </>}
        {(row.type === 'group' || row.type === 'repeater') && <InsideFields row={row} errors={errors} shown={pages} filled={subFilled} onChange={onChange} />}
        {row.type === 'integer' && <Check id={`${id}-rupiah`} checked={row.rupiah} disabled={locked} onChange={rupiah => onChange({ rupiah })} title="Tampilkan sebagai rupiah" about="Angka 85000 tampil sebagai “Rp 85.000”." />}
        <Setting id={`${id}-help`} label="Petunjuk pengisian" hint="Tampil di bawah isian pada formulir. Boleh kosong.">
          <Input id={`${id}-help`} value={row.help} maxLength={LIMITS.helpLength} onChange={event => onChange({ help: event.target.value })} />
        </Setting>
        <Check id={`${id}-required`} checked={row.required} disabled={isTitle || locked} title="Wajib diisi"
          onChange={required => onChange({ required, ...(required && row.onDelete === 'clear' ? { onDelete: 'restrict' as const } : {}) })} />
        <Check id={`${id}-public`} checked={row.public} disabled={locked || (isTitle && pages && row.public)} title="Tampilkan di situs"
          about={isTitle && pages ? 'Judul tampil di halaman situs.' : row.public ? 'Boleh dilihat pengunjung.' : 'Hanya terlihat di admin.'} onChange={value => onChange({ public: value })} />
        {row.type === 'text' && <Check id={`${id}-title`} checked={isTitle} disabled={isTitle || builtin} title="Jadikan judul"
          about={isTitle ? 'Dipakai di daftar dan sebagai judul halaman. Untuk menggantinya, nyalakan di isian teks pendek lain.' : 'Dipakai di daftar dan sebagai judul halaman.'} onChange={onTitle} />}
        {!isTitle && !locked && <div className="space-y-2">
          <Check id={`${id}-if`} checked={!!row.showIf} disabled={!sources.length && !row.showIf} title="Tampilkan hanya jika…"
            about={sources.length || row.showIf ? 'Isian ini muncul hanya untuk jawaban tertentu. Saat tersembunyi, tidak wajib dan tidak tampil di situs.' : 'Perlu isian “Pilihan” atau “Ya atau tidak” di atasnya.'}
            onChange={on => onChange({ showIf: on ? { source: sources[0]!.key, value: sources[0]!.type === 'boolean' ? true : optionsOf(sources[0]!)[0] ?? '' } : null })} />
          {row.showIf && <div className="grid gap-2 sm:grid-cols-2">
            <Setting id={`${id}-source`} label="Isian syarat">
              <select id={`${id}-source`} className={selectClass} value={row.showIf.source} {...invalid('showIf')}
                onChange={event => { const next = sources.find(candidate => candidate.key === event.target.value)!; onChange({ showIf: { source: next.key, value: next.type === 'boolean' ? true : optionsOf(next)[0] ?? '' } }) }}>
                {!source && <option value={row.showIf.source}>Pilih isian…</option>}
                {sources.map(candidate => <option key={candidate.key} value={candidate.key}>{candidate.label.trim() || 'Isian tanpa nama'}</option>)}
              </select>
            </Setting>
            <Setting id={`${id}-value`} label="Berisi">
              <select id={`${id}-value`} className={selectClass} value={String(row.showIf.value)}
                onChange={event => onChange({ showIf: { source: row.showIf!.source, value: source?.type === 'boolean' ? event.target.value === 'true' : event.target.value } })}>
                {source?.type === 'boolean' ? <><option value="true">Ya</option><option value="false">Tidak</option></>
                  : <>{!source || !optionsOf(source).includes(String(row.showIf.value)) ? <option value={String(row.showIf.value)}>Pilih jawaban…</option> : null}
                    {source && optionsOf(source).map(option => <option key={option} value={option}>{option}</option>)}</>}
              </select>
            </Setting>
          </div>}
          {error('showIf') && <p className="text-sm text-destructive" id={`${id}-showIf-error`}>{error('showIf')}</p>}
        </div>}
        {!['image', 'relation', 'relations', 'link', 'email', 'group', 'repeater', 'gallery'].includes(row.type) && <details open={!!error('limits') || undefined}>
          <summary className="cursor-pointer text-sm font-medium">Batas dan isi awal</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {['text', 'textarea', 'markdown'].includes(row.type) && <Setting id={`${id}-max-length`} label="Paling banyak huruf">
              <Input id={`${id}-max-length`} inputMode="numeric" value={row.maxLength} disabled={locked} {...invalid('limits')} onChange={event => onChange({ maxLength: event.target.value })} />
            </Setting>}
            {row.type === 'integer' && <>
              <Setting id={`${id}-min`} label="Paling kecil"><Input id={`${id}-min`} inputMode="numeric" value={row.min} disabled={locked} {...invalid('limits')} onChange={event => onChange({ min: event.target.value })} /></Setting>
              <Setting id={`${id}-max`} label="Paling besar"><Input id={`${id}-max`} inputMode="numeric" value={row.max} disabled={locked} {...invalid('limits')} onChange={event => onChange({ max: event.target.value })} /></Setting>
            </>}
            {row.type !== 'markdown' && <Setting id={`${id}-initial`} label="Isi awal" hint={entries ? 'Untuk isi yang dibuat setelah ini.' : undefined}>
              {row.type === 'select' || row.type === 'boolean'
                ? <select id={`${id}-initial`} className={selectClass} value={row.initial} disabled={locked} onChange={event => onChange({ initial: event.target.value })}>
                    <option value="">(kosong)</option>
                    {row.type === 'boolean' ? <><option value="true">Ya</option><option value="false">Tidak</option></> : optionsOf(row).map(option => <option key={option} value={option}>{option}</option>)}
                  </select>
                : <Input id={`${id}-initial`} type={row.type === 'date' ? 'date' : 'text'} inputMode={row.type === 'integer' ? 'numeric' : undefined} value={row.initial} disabled={locked} {...invalid('limits')} onChange={event => onChange({ initial: event.target.value })} />}
            </Setting>}
          </div>
          {error('limits') && <p className="mt-2 text-sm text-destructive" id={`${id}-limits-error`}>{error('limits')}</p>}
        </details>}
      </div>}
    </CardContent>
  </Card>
}

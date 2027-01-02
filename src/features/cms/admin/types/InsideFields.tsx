/** @jsxImportSource react */
// The fields inside a group or a row (SPEC §7.4): one level, with the plain kinds and fewer settings. A field of another
// kind, which only a JSON file can make, keeps its settings and can be renamed, moved, or deleted.
import type { FieldType } from '@/features/cms/content-types/contract'
import { KINDS } from '@/features/cms/content-types/form'
import { converterFor } from '@/features/cms/migrations/contract'
import { AddButton, Rows } from '@/features/cms/admin/entries/Rows'
import { LIMITS } from '@/features/cms/content-types/contract'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Check, Setting, selectClass } from './FieldCard'
import { INSIDE, fromFile, newKey, newRow, type Row } from './draft'

type Props = {
  row: Row
  errors: Record<string, string>
  /** Whether the type has pages: a new field is then on the site. */
  shown: boolean
  /** How many entries hold a value in the sub-field with this stored name. */
  filled: (name: string) => number
  onChange: (part: Partial<Row>) => void
}

export function InsideFields({ row, errors, shown, filled, onChange }: Props) {
  const id = `row-${row.key}`
  const rows = row.type === 'repeater'
  const noun = (row.noun.trim() || row.label.trim() || 'baris').toLowerCase()
  return <>
    {rows && <Setting id={`${id}-noun`} label="Sebutan untuk satu baris" hint={`Tombolnya berbunyi “Tambah ${noun}”.`}>
      <Input id={`${id}-noun`} value={row.noun} maxLength={LIMITS.labelLength} placeholder={row.label.trim().toLowerCase()} onChange={event => onChange({ noun: event.target.value })} />
    </Setting>}
    <div className="space-y-2" role="group" aria-labelledby={`${id}-inside`}>
      <p className="text-sm font-medium" id={`${id}-inside`}>{rows ? 'Isian di tiap baris' : 'Isian di dalam kelompok'}</p>
      {errors[`${row.key}.inside`] && <p className="text-sm text-destructive">{errors[`${row.key}.inside`]}</p>}
      <Rows items={row.inside} onChange={inside => onChange({ inside })} noun="isian" max={LIMITS.subFields} disabled={false}
        kept={inner => !!inner.label.trim() || !!inner.stored} named={inner => inner.label.trim()}
        // A copy is a new field; one from a file keeps what the form cannot make.
        clone={inner => ({ ...inner, key: newKey(), stored: fromFile(inner) ? inner.stored : null, label: `${inner.label} (salinan)`.slice(0, LIMITS.labelLength) })}
        adder={(add, props) => <AddButton label="Tambah isian di dalamnya" {...props} onClick={() => add([{ ...newRow('text'), public: shown }])} />}
        render={(inner, _, set) => <SubField row={inner} saved={inner.stored ? filled(inner.stored.name) : 0} error={setting => errors[`${row.key}.inside.${inner.key}.${setting}`]} onChange={part => set({ ...inner, ...part })} />} />
    </div>
  </>
}

function SubField({ row, saved, error, onChange }: { row: Row; saved: number; error: (setting: string) => string | undefined; onChange: (part: Partial<Row>) => void }) {
  const id = `row-${row.key}`
  const locked = fromFile(row)
  const stored = row.stored?.type
  const allowed = (kind: FieldType) => !stored || kind === stored || !saved || !!converterFor(stored, kind)
  const kinds = locked ? [row.type] : INSIDE.includes(row.type) ? INSIDE : [row.type, ...INSIDE]
  return <div className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <Setting id={`${id}-label`} label="Nama isian" error={error('label')}>
        <Input id={`${id}-label`} value={row.label} maxLength={LIMITS.labelLength} aria-invalid={!!error('label')} onChange={event => onChange({ label: event.target.value })} />
      </Setting>
      <Setting id={`${id}-type`} label="Jenis isian" hint={locked ? 'Jenis ini hanya bisa diubah lewat berkas JSON.' : saved ? 'Sudah ada isinya: hanya jenis yang bisa menerima isi lama yang bisa dipilih.' : undefined}>
        <select id={`${id}-type`} className={selectClass} value={row.type} disabled={locked} onChange={event => onChange({ type: event.target.value as FieldType, initial: '', maxLength: '', min: '', max: '', rupiah: false })}>
          {kinds.map(kind => <option key={kind} value={kind} disabled={!allowed(kind)}>{KINDS[kind].label}{allowed(kind) ? '' : ' (isi lama tidak bisa dipindah)'}</option>)}
        </select>
      </Setting>
    </div>
    {row.type === 'select' && <Setting id={`${id}-options`} label="Pilihan" hint="Satu pilihan per baris." error={error('options')}>
      <Textarea id={`${id}-options`} className="min-h-24" value={row.options} aria-invalid={!!error('options')} onChange={event => onChange({ options: event.target.value })} />
    </Setting>}
    {row.type === 'integer' && <Check id={`${id}-rupiah`} checked={row.rupiah} onChange={rupiah => onChange({ rupiah })} title="Tampilkan sebagai rupiah" />}
    <div className="flex flex-wrap gap-x-6 gap-y-2">
      <Check id={`${id}-required`} checked={row.required} onChange={required => onChange({ required })} title="Wajib diisi" />
      <Check id={`${id}-public`} checked={row.public} onChange={shown => onChange({ public: shown })} title="Tampilkan di situs" />
    </div>
  </div>
}

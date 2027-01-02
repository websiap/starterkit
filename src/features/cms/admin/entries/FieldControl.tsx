/** @jsxImportSource react */
// The control for one field of the generated form: a value, a group of fields, rows of them, or a gallery.
import { Suspense, lazy, useState, type ReactNode } from 'react'
import { maxLengthOf, rupiah, type Field } from '@/features/cms/content-types/contract'
import type { FieldErrors } from '@/features/cms/entries/contract'
import { mediaUrl } from '@/features/cms/admin/media/upload'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { EntryPicker, GalleryAdder, ImagePicker, EntriesAdder, EntryName } from './pickers'
import { AddButton, Rows } from './Rows'
import { filled, formValue, type Value, type Values } from './values'

// The visual editor is large: only an entry screen with a Markdown field downloads it.
const MarkdownEditor = lazy(() => import('./MarkdownEditor'))

export function Row({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2">
    <Label htmlFor={id} id={`${id}-label`}>{label}</Label>
    {children}
    {error ? <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

/** The label and message of a list of rows, which has no single control to point at. */
function ListFrame({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-2" role="group" aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-error` : undefined}
    tabIndex={-1} data-invalid={error ? '' : undefined}>
    <p className="text-sm leading-none font-medium" id={`${id}-label`}>{label}</p>
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    {error && <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p>}
    {children}
  </div>
}

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive'

/** The control for one field type. */
export function FieldControl({ field, value, path = field.name, errors = {}, disabled, onChange }: {
  field: Field; value: Value
  /** Where the value is: `varian.1.harga` inside rows. Errors are keyed by it. */
  path?: string; errors?: FieldErrors; disabled: boolean; onChange: (value: Value) => void
}) {
  const id = `field-${path}`
  const error = errors[path]
  const inner = { errors, disabled }
  const label = <>{field.label}{field.required && <span className="text-destructive"> *</span>}{!field.public && <span className="ml-2 text-xs font-normal text-muted-foreground">privat</span>}</>
  const common = { id, disabled, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined }
  const text = typeof value === 'string' ? value : ''
  // The owner's hint comes first; the rule Ruang adds (a limit, a count) stays after it.
  const hint = (rule?: string) => [field.help, rule].filter(Boolean).join(' ') || undefined
  switch (field.type) {
    case 'text':
      return <Row id={id} label={label} error={error} hint={hint(`Paling panjang ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`)}><Input {...common} value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'textarea':
      return <Row id={id} label={label} error={error} hint={hint(`${text.length.toLocaleString('id-ID')} / ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`)}>
        <Textarea {...common} className="min-h-28" value={text} onChange={event => onChange(event.target.value)} />
      </Row>
    case 'markdown':
      return <Row id={id} label={label} error={error} hint={hint(`${text.length.toLocaleString('id-ID')} / ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`)}>
        <Suspense fallback={<div role="status" className="min-h-64 rounded-md border border-input p-3 text-sm text-muted-foreground">Memuat editor…</div>}>
          <MarkdownEditor id={id} value={text} disabled={disabled} invalid={!!error} describedBy={common['aria-describedby']} onChange={onChange} />
        </Suspense>
      </Row>
    case 'integer': {
      const bounds = [field.min !== undefined && `min ${field.min.toLocaleString('id-ID')}`, field.max !== undefined && `maks ${field.max.toLocaleString('id-ID')}`].filter(Boolean).join(', ')
      if (field.format !== 'rupiah') {
        return <Row id={id} label={label} error={error} hint={hint(bounds || (field.help ? undefined : 'Bilangan bulat.'))}>
          <Input {...common} inputMode="numeric" value={text} onChange={event => onChange(event.target.value)} />
        </Row>
      }
      // Typed with or without dots and “Rp”; shown grouped, stored as a plain whole number.
      return <Row id={id} label={label} error={error} hint={hint(bounds || (field.help ? undefined : `Tampil sebagai ${rupiah(/^-?\d+$/.test(text) ? Number(text) : 85000)}.`))}>
        <div className="flex items-center gap-2"><span className="text-sm text-muted-foreground" aria-hidden="true">Rp</span>
          <Input {...common} inputMode="numeric" value={/^-?\d+$/.test(text) ? Number(text).toLocaleString('id-ID') : text} onChange={event => onChange(event.target.value.replace(/^\s*rp\.?\s*|[.\s]/gi, ''))} /></div>
      </Row>
    }
    case 'boolean':
      return <div className="space-y-2">
        <div className="flex items-center gap-3"><Switch {...common} checked={value === true} onCheckedChange={checked => onChange(checked)} /><Label htmlFor={id}>{label}</Label></div>
        {error ? <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p> : field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
      </div>
    case 'date':
      return <Row id={id} label={label} error={error} hint={field.help}><Input {...common} type="date" value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'select':
      return <Row id={id} label={label} error={error} hint={field.help}>
        <select {...common} className={selectClass} value={text} onChange={event => onChange(event.target.value)}>
          <option value="">{field.required ? 'Pilih…' : '(kosong)'}</option>
          {field.options.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </Row>
    case 'link':
      return <Row id={id} label={label} error={error} hint={field.help}><Input {...common} inputMode="url" autoCapitalize="off" spellCheck={false} maxLength={2000} placeholder="https://… atau /nama-halaman" value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'email':
      return <Row id={id} label={label} error={error} hint={field.help}><Input {...common} type="email" autoCapitalize="off" spellCheck={false} maxLength={254} value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'relations': {
      const chosen = (Array.isArray(value) ? value : []) as number[]
      return <ListFrame id={id} label={label} error={error} hint={field.help}>
        <Rows items={chosen} onChange={onChange} noun="pilihan" compact copy={false} disabled={disabled} kept={() => true}
          adder={(add, props) => <EntriesAdder {...props} typeId={field.target} chosen={chosen} onAdd={add} />}
          render={entry => <EntryName typeId={field.target} id={entry} />} />
      </ListFrame>
    }
    case 'relation':
      return <Row id={id} label={label} error={error} hint={field.help}><EntryPicker id={id} typeId={field.target} value={typeof value === 'number' ? value : null} invalid={!!error} disabled={disabled} onChange={onChange} /></Row>
    case 'image':
      return <Row id={id} label={label} error={error} hint={field.help}><ImagePicker id={id} value={typeof value === 'number' ? value : null} invalid={!!error} disabled={disabled} onChange={onChange} /></Row>
    case 'group': {
      const values = (value ?? formValue(field, undefined, true)) as Values
      return <fieldset className="min-w-0 space-y-2" aria-describedby={common['aria-describedby']}>
        <legend className="text-sm leading-none font-medium">{label}</legend>
        {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
        {error && <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p>}
        <div className="space-y-4 rounded-md border p-3" tabIndex={-1} data-invalid={error ? '' : undefined}>
          {field.fields.map(sub => <FieldControl key={sub.name} {...inner} field={sub} path={`${path}.${sub.name}`} value={values[sub.name] ?? null}
            onChange={next => onChange({ ...values, [sub.name]: next })} />)}
        </div>
      </fieldset>
    }
    case 'repeater': {
      const rows = (Array.isArray(value) ? value : []) as Values[]
      const noun = (field.singular ?? field.label).toLowerCase()
      return <ListFrame id={id} label={label} error={error} hint={field.help}>
        <Rows items={rows} onChange={onChange} noun={noun} disabled={disabled} kept={filled}
          named={row => { const text = field.fields.map(sub => row[sub.name]).find(part => typeof part === 'string' && part); return typeof text === 'string' ? text.slice(0, 40) : '' }}
          adder={(add, props) => <AddButton label={`Tambah ${noun}`} {...props} onClick={() => add([formValue({ ...field, type: 'group' }, undefined, true) as Values])} />}
          render={(row, index, set) => <>
            {errors[`${path}.${index}`] && <p className="text-sm text-destructive">{errors[`${path}.${index}`]}</p>}
            {field.fields.map(sub => <FieldControl key={sub.name} {...inner} field={sub} path={`${path}.${index}.${sub.name}`} value={row[sub.name] ?? null}
              onChange={next => set({ ...row, [sub.name]: next })} />)}
          </>} />
      </ListFrame>
    }
    case 'gallery': {
      const pictures = (Array.isArray(value) ? value : []) as number[]
      return <ListFrame id={id} label={label} error={error} hint={field.help}>
        <Rows items={pictures} onChange={onChange} noun="gambar" compact copy={false} disabled={disabled} kept={() => true}
          adder={(add, props) => <GalleryAdder {...props} onAdd={add} />}
          render={(picture, index) => <div className="flex items-center gap-3">
            <img src={mediaUrl(picture)} alt={`Gambar ${index + 1}`} className="size-16 shrink-0 rounded bg-muted object-cover" />
            <span className="min-w-0 text-sm">
              Gambar {index + 1}
              {errors[`${path}.${index}`] && <span className="block text-destructive">{errors[`${path}.${index}`]}</span>}
            </span>
          </div>} />
      </ListFrame>
    }
  }
}

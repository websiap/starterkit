/** @jsxImportSource react */
import { useState } from 'react'
import type { SecretState, SettingState } from '@/features/settings/contract'
import type { SecretSetting, SettingDefinition } from '@/features/settings/define'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { date } from '@/ui/shared'
import { t } from '@/locale'
import { rich } from '@/ui/rich'

const when = (state: { updated_at: string | null; updated_by: string | null }) =>
  state.updated_at ? `${date.format(new Date(state.updated_at))}${state.updated_by ? ` ${t('oleh {author}', { author: state.updated_by })}` : ''}` : null

type FieldShellProps = {
  id: string
  definition: SettingDefinition
  error?: string
  meta?: string | null
  /** Shown as "Kembalikan ke bawaan" when set. */
  onReset?: () => void
  /** The control sits to the right of the label (switches). */
  inline?: boolean
  children: React.ReactNode
}

function FieldShell({ id, definition, error, meta, onReset, inline, children }: FieldShellProps) {
  const text = <div className="space-y-1">
    <Label htmlFor={id}>{definition.label}</Label>
    {definition.description && <p id={`${id}-help`} className="text-sm text-muted-foreground">{definition.description}</p>}
  </div>
  return <div className="space-y-2">
    {inline
      ? <div className="flex items-start justify-between gap-4">{text}{children}</div>
      : <>{text}{children}</>}
    {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
      {meta && <span>{t('Diubah {meta}', { meta })}</span>}
      {onReset && <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onReset}>{t('Kembalikan ke bawaan')}</Button>}
    </div>
  </div>
}

type FieldProps = {
  id: string
  definition: Exclude<SettingDefinition, SecretSetting>
  state: SettingState
  /** What the form shows: the pending edit, or the saved value. */
  value: unknown
  /** True when the shown value is the default (a pending reset counts). */
  isDefault: boolean
  /** True when this field has an unsaved edit. */
  edited: boolean
  error?: string
  onChange: (value: unknown) => void
  onReset: () => void
}

export function SettingField({ id, definition, state, value, isDefault, edited, error, onChange, onReset }: FieldProps) {
  const described = [definition.description && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  const common = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': described }
  let control: React.ReactNode
  switch (definition.type) {
    case 'text':
      control = <Input {...common} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
      break
    case 'textarea':
      control = <Textarea {...common} rows={4} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
      break
    case 'number':
      control = <Input {...common} type="number" className="w-40" min={definition.min} max={definition.max} step={definition.step ?? (definition.integer ? 1 : 'any')}
        value={typeof value === 'number' ? value : ''} onChange={(event) => onChange(event.target.value === '' ? '' : Number(event.target.value))} />
      break
    case 'time':
      control = <Input {...common} type="time" className="w-40" min={definition.min} max={definition.max} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} />
      break
    case 'boolean':
      control = <Switch {...common} checked={value === true} onCheckedChange={onChange} />
      break
    case 'select':
      control = <Select value={String(value ?? '')} onValueChange={onChange}>
        <SelectTrigger {...common} className="w-full sm:w-72"><SelectValue /></SelectTrigger>
        <SelectContent>{definition.options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
      </Select>
      break
    case 'multiselect': {
      const chosen = new Set(Array.isArray(value) ? (value as string[]) : [])
      control = <div role="group" aria-labelledby={id} id={id} className="grid gap-2">
        {definition.options.map((option) => <div key={option.value} className="flex items-center gap-2">
          <Checkbox id={`${id}-${option.value}`} checked={chosen.has(option.value)} onCheckedChange={(checked) => {
            const next = new Set(chosen)
            if (checked === true) next.add(option.value); else next.delete(option.value)
            onChange(definition.options.filter((candidate) => next.has(candidate.value)).map((candidate) => candidate.value))
          }} />
          <Label htmlFor={`${id}-${option.value}`} className="font-normal">{option.label}</Label>
        </div>)}
      </div>
      break
    }
  }
  return <FieldShell id={id} definition={definition} error={error} inline={definition.type === 'boolean'}
    meta={!edited && !state.isDefault ? when(state) : null} onReset={isDefault ? undefined : onReset}>{control}</FieldShell>
}

type SecretFieldProps = {
  id: string
  definition: SecretSetting
  state: SecretState
  /** The new value typed so far, `null` for "delete on save", `undefined` for no change. */
  edit: string | null | undefined
  error?: string
  /** Labels of the unsaved `clearOn` edits: saving them deletes the stored value unless a new one is typed. */
  clearedBy?: string[]
  onChange: (edit: string | null | undefined) => void
}

/** A secret is write-only: the form never receives its value, only whether it is set. */
export function SecretField({ id, definition, state, edit, error, clearedBy = [], onChange }: SecretFieldProps) {
  const [replacing, setReplacing] = useState(false)
  let body: React.ReactNode
  if (state.source === 'env') {
    body = <p className="flex flex-wrap items-center gap-2 text-sm"><Badge variant="secondary">{t('Diatur lewat environment')}</Badge><span className="text-muted-foreground">{t('Variabel {env}. Ubah di pengaturan deploy.', { env: definition.env! })}</span></p>
  } else if (state.unavailable) {
    body = <Alert variant="destructive"><AlertDescription>{rich('SETTINGS_KEY belum diatur di server, jadi secret tidak bisa disimpan atau dibaca. Isi lewat {file} atau {command}.', { file: <code>.dev.vars</code>, command: <code>wrangler secret put SETTINGS_KEY</code> })}</AlertDescription></Alert>
  } else if (edit === null) {
    body = <p className="flex flex-wrap items-center gap-3 text-sm"><span>{t('Akan dihapus saat disimpan.')}</span><Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)}>{t('Batal')}</Button></p>
  } else if (state.configured && !replacing && edit === undefined && clearedBy.length) {
    body = <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>{t('Nilai tersimpan akan dihapus saat disimpan karena {fields} berubah. Isi lagi jika masih dipakai.', { fields: clearedBy.join(` ${t('dan')} `) })}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => setReplacing(true)}>{t('Isi nilai baru')}</Button>
    </div>
  } else if (state.configured && !replacing) {
    const meta = when(state)
    body = <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>{meta ? t('Tersimpan · diubah {meta}', { meta }) : t('Tersimpan')}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => setReplacing(true)}>{t('Ganti')}</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)}>{t('Hapus')}</Button>
    </div>
  } else {
    body = <div className="flex flex-wrap items-center gap-2">
      <Input id={id} type="password" autoComplete="new-password" className="max-w-sm" placeholder={state.configured ? t('Nilai baru') : t('Belum diatur')} value={edit ?? ''}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value === '' ? undefined : event.target.value)} />
      {state.configured && <Button type="button" variant="outline" size="sm" onClick={() => { setReplacing(false); onChange(undefined) }}>{t('Batal')}</Button>}
    </div>
  }
  return <FieldShell id={id} definition={definition} error={error}>{body}</FieldShell>
}

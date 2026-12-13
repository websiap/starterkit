/** @jsxImportSource react */
// Pieces the officer's and the admin's screens share.
import { useState, type ReactNode } from 'react'
import { Mic, Minus, Plus, Square } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { INCIDENT_STATUS, type IncidentStatus } from '../contract'
import { useSpeech } from './device'
import { clock, fromInput, now, toInput } from './format'

const TONE: Record<IncidentStatus, string> = {
  new: 'border-destructive/40 bg-destructive/10 text-destructive', handled: 'border-warning/40 bg-warning/10 text-warning', closed: 'border-success/40 bg-success/10 text-success',
}
export const StatusBadge = ({ status }: { status: IncidentStatus }) => <Badge variant="outline" className={cn('shrink-0', TONE[status])}>{INCIDENT_STATUS[status]}</Badge>

export const SectionTitle = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="text-sm font-semibold text-muted-foreground">{children}</h2>

/** One choice out of a few, as large buttons. */
export function Choice<T extends string>({ label, value, options, onChange, disabled, hideLabel }: { label: string; value: T | null; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean; hideLabel?: boolean }) {
  return <div className="space-y-2">
    <p className={cn('text-sm font-medium', hideLabel && 'sr-only')}>{label}</p>
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-2">
      {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} disabled={disabled} onClick={() => onChange(option.value)}
        className="min-h-11 rounded-lg border px-2 py-2 text-sm font-medium transition-colors aria-checked:border-primary aria-checked:bg-accent aria-checked:text-accent-foreground disabled:opacity-60">{option.label}</button>)}
    </div>
  </div>
}

export function PeopleField({ id, label, value, max, onChange, disabled }: { id: string; label: string; value: number; max: number; onChange: (value: number) => void; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  const set = (next: number) => { setText(null); onChange(Math.min(max, Math.max(1, next))) }
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" className="size-11" aria-label="Kurangi" disabled={disabled || value <= 1} onClick={() => set(value - 1)}><Minus /></Button>
      <Input id={id} inputMode="numeric" className="h-11 w-20 text-center text-base tabular-nums" disabled={disabled} value={text ?? String(value)}
        onChange={(event) => { const digits = event.target.value.replace(/\D/g, '').slice(0, 5); setText(digits); if (Number(digits) >= 1) onChange(Math.min(max, Number(digits))) }} onBlur={() => setText(null)} />
      <Button type="button" variant="outline" className="size-11" aria-label="Tambah" disabled={disabled || value >= max} onClick={() => set(value + 1)}><Plus /></Button>
    </div>
  </div>
}

/** A time that follows the clock (null) until the person picks another one. */
export function TimeField({ id, label, value, onChange, disabled }: { id: string; label: string; value: number | null; onChange: (value: number | null) => void; disabled?: boolean }) {
  return <div className="space-y-2">
    <Label htmlFor={value === null ? undefined : id}>{label}</Label>
    {value === null
      ? <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1"><span className="text-sm">Sekarang, <span className="tabular-nums">{clock(new Date())}</span></span><Button type="button" variant="ghost" className="h-10" disabled={disabled} onClick={() => onChange(now())}>Ubah waktu</Button></div>
      : <div className="flex gap-2"><Input id={id} type="datetime-local" className="h-11 text-base" disabled={disabled} value={toInput(value)} onChange={(event) => onChange(fromInput(event.target.value))} /><Button type="button" variant="ghost" className="h-11" disabled={disabled} onClick={() => onChange(null)}>Sekarang</Button></div>}
  </div>
}

/** A text field with a speech button where the browser has speech recognition and a connection. */
export function SpeechField({ id, label, hint, value, onChange, maxLength, placeholder, rows, disabled }: { id: string; label: string; hint?: string; value: string; onChange: (value: string) => void; maxLength: number; placeholder?: string; rows?: number; disabled?: boolean }) {
  const set = (next: string) => onChange(next.slice(0, maxLength))
  const speech = useSpeech(value, set)
  const field = { id, value, maxLength, placeholder, disabled, autoComplete: 'off', onChange: (event: { target: { value: string } }) => set(event.target.value) }
  return <div className="space-y-2">
    <div className="flex min-h-9 items-center justify-between gap-2">
      <Label htmlFor={id}>{label}{hint && <span className="font-normal text-muted-foreground"> {hint}</span>}</Label>
      {speech.supported && <Button type="button" variant={speech.listening ? 'destructive' : 'ghost'} size="sm" className="h-9" disabled={disabled} onClick={speech.toggle}>{speech.listening ? <><Square />Berhenti</> : <><Mic />Ucapkan</>}</Button>}
    </div>
    {rows ? <Textarea rows={rows} className="text-base" {...field} /> : <Input className="h-11 text-base" {...field} />}
    {speech.error && <p role="alert" className="text-sm text-destructive">{speech.error}</p>}
  </div>
}

export const FormError = ({ children }: { children: string }) => children ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{children}</p> : null
export const message = (error: unknown) => error instanceof Error ? error.message : 'Terjadi kesalahan. Coba lagi.'

/** A record in a list: opens its detail. */
export function Row({ title, detail, aside, icon, onOpen }: { title: ReactNode; detail?: ReactNode; aside?: ReactNode; icon?: ReactNode; onOpen: () => void }) {
  return <li><button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/50">
    {icon}
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{title}</span>{detail && <span className="block truncate text-sm text-muted-foreground">{detail}</span>}</span>
    {aside}
  </button></li>
}
export const Rows = ({ children }: { children: ReactNode }) => <ul className="divide-y overflow-hidden rounded-xl border bg-card">{children}</ul>

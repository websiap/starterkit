/** @jsxImportSource react */
// Small pieces that the parts of the guided page share.
import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'

export const SELECT = 'h-9 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50'
export const CARD = 'rounded-xl border bg-card'
export const HUES = [215, 150, 30, 95, 55, 275, 0, 190, 325, 240, 125, 170]
const DATE = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
export const when = (iso: string) => DATE.format(new Date(iso))
export const COLORS = HUES.map(hue => `hsl(${hue} 55% 60%)`)

export function Title({ text, hint, children }: { text: string; hint: string; children?: ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-64 space-y-1"><h2 className="text-xl font-semibold tracking-tight">{text}</h2><p className="text-sm text-muted-foreground">{hint}</p></div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>
}
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="space-y-3 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground"><p>{children}</p>{action}</div>

/** A labelled control. `children` gets the id for it; for a group of controls the label names the group. */
export function Field({ label, hint, group = false, className, children }: { label: ReactNode; hint?: ReactNode; group?: boolean; className?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div role={group ? 'group' : undefined} aria-labelledby={group ? `${id}-l` : undefined} className={cn('min-w-0 space-y-1.5', className)}>
    {group ? <span id={`${id}-l`} className="block text-sm font-medium">{label}</span> : <label htmlFor={id} className="block text-sm font-medium">{label}</label>}
    {children(id)}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

/** What was typed or picked stays visible until it is saved; when saving fails, the old value comes back. */
function usePending(value: string, onSave: (text: string) => Promise<unknown>) {
  const [text, setText] = useState<string | null>(null)
  async function save(next: string) {
    if (next !== value) { setText(next); await onSave(next) }
    setText(now => (now === next ? null : now))
  }
  return { shown: text ?? value, text, setText, save }
}
/** A field that saves itself when it is left or on Enter. */
export function SaveInput({ value, onSave, ...props }: { value: string; onSave: (text: string) => Promise<unknown> } & Omit<ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const { shown, text, setText, save } = usePending(value, onSave)
  return <Input {...props} value={shown} onChange={event => setText(event.target.value)} onBlur={() => { if (text !== null) void save(text) }}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } else if (event.key === 'Escape' && text !== null) { event.stopPropagation(); setText(null) } }} />
}
/** A whole number that saves itself. An empty field saves null when `empty` says so, else the old number comes back. */
export function SaveNumber({ value, onSave, min, max, empty = false, className, ...props }: { value: number | null; onSave: (value: number | null) => Promise<unknown>; min: number; max: number; empty?: boolean } & Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'min' | 'max'>) {
  return <SaveInput {...props} type="number" inputMode="numeric" min={min} max={max} className={cn('tabular-nums', className)} value={value === null ? '' : String(value)} onSave={async text => {
    if (!text.trim()) return empty && onSave(null)
    const number = Math.round(Number(text))
    if (Number.isFinite(number)) await onSave(Math.min(max, Math.max(min, number)))
  }} />
}
export function SaveSelect({ value, onSave, className, children, ...props }: { value: number | string; onSave: (value: string) => Promise<unknown>; children: ReactNode } & Omit<ComponentProps<'select'>, 'value' | 'onChange'>) {
  const { shown, save } = usePending(String(value), onSave)
  return <select {...props} className={cn(SELECT, className)} value={shown} onChange={event => void save(event.target.value)}>{children}</select>
}

export const Chip = ({ on, className, ...props }: { on: boolean } & ComponentProps<'button'>) =>
  <button type="button" aria-pressed={on} {...props} className={cn('min-h-8 rounded-md border bg-background px-2.5 py-1 text-sm hover:bg-accent disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground', className)} />
/** Records to choose from, as buttons that stay pressed. */
export function Chips<T extends { id: number; name: string }>({ items, value, onChange }: { items: T[]; value: number[]; onChange: (value: number[]) => void }) {
  return <div className="flex flex-wrap gap-1.5">{items.map(({ id, name }) => <Chip key={id} on={value.includes(id)} onClick={() => onChange(value.includes(id) ? value.filter(item => item !== id) : [...value, id])}>{name}</Chip>)}</div>
}
export const Check = ({ label, hint, ...props }: { label: ReactNode; hint?: ReactNode } & ComponentProps<'input'>) =>
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" {...props} className="mt-0.5 size-4 shrink-0 accent-primary" /><span>{label}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span></label>

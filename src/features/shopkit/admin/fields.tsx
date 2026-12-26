/** @jsxImportSource react */
// Form pieces shared by Shopkit's admin pages.
import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'

export type Option = { value: string; label: string }

export function Field({ id, label, error, hint, children, className }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <div className={className ?? 'space-y-1.5'}>
    <Label htmlFor={id}>{label}</Label>
    {children}
    {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
    {error && <p id={`${id}-error`} className="text-xs text-destructive">{error}</p>}
  </div>
}

export function Select({ id, value, options, onChange, invalid, disabled, 'aria-label': label }: { id: string; 'aria-label'?: string; value: string; options: Option[]; onChange: (value: string) => void; invalid?: boolean; disabled?: boolean }) {
  return <select id={id} aria-label={label} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined}
    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-[invalid=true]:border-destructive"
    value={value} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>
}

export function Side({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="gap-4 py-4">
    <CardHeader className="px-4"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
    <CardContent className="space-y-3 px-4">{children}</CardContent>
  </Card>
}

/** Kirim Email: whether a staff action emails the buyer (sent as `sendEmail`). Ticked by default. */
export function SendEmailTick({ checked, onChange, label = 'Kirim email ke pembeli' }: { checked: boolean; onChange: (checked: boolean) => void; label?: string }) {
  return <label className="flex items-center gap-2 text-sm"><Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />{label}</label>
}

/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { cn } from '@/ui/utils'
import { rupiah, type PayMethod } from '../contract'

/** A label above a control, with an optional hint below. */
export function Field({ label, htmlFor, hint, className, children }: { label: ReactNode; htmlFor: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function MethodSelect({ id, value, onChange }: { id: string; value: PayMethod; onChange: (value: PayMethod) => void }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as PayMethod)}>
      <SelectTrigger id={id} className="w-full" aria-label="Cara bayar"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="tunai">Tunai</SelectItem><SelectItem value="transfer">Transfer</SelectItem></SelectContent>
    </Select>
  )
}

/** Something to look at before going on. */
export const Warn = ({ children }: { children: ReactNode }) => <Alert className="border-amber-300 bg-amber-50 text-amber-900"><AlertDescription className="block text-amber-900">{children}</AlertDescription></Alert>

/** An amount in a StatCard: on one line, smaller on a phone. */
export const BigMoney = ({ value, className }: { value: number; className?: string }) => <span className={cn('text-lg whitespace-nowrap sm:text-2xl', className)}>{rupiah(value)}</span>

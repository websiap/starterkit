/** @jsxImportSource react */
import type { ComponentProps } from 'react'
import { cn } from '@/ui/utils'
import { MAX_PRICE } from '../contract'

const rupiahFormat = new Intl.NumberFormat('id-ID')
/** "Rp50.000" */
export const rupiah = (value: number) => `Rp${rupiahFormat.format(value)}`

/** A whole-rupiah amount with thousands separators as you type. `value` null is empty. */
export function MoneyInput({ value, onChange, className, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: number | null; onChange: (value: number | null) => void }) {
  return <div className={cn('flex h-9 items-center rounded-md border border-input bg-transparent shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50', className)}>
    <span className="pl-3 text-sm text-muted-foreground">Rp</span>
    <input {...props} inputMode="numeric" className="h-full w-full min-w-0 bg-transparent px-2 text-sm tabular-nums outline-none"
      value={value === null ? '' : rupiahFormat.format(value)}
      onChange={(e) => { const digits = e.target.value.replace(/\D/g, ''); onChange(digits ? Math.min(Number(digits), MAX_PRICE) : null) }} />
  </div>
}

/** A whole number or empty (null), e.g. a quantity where empty means unlimited. */
export function CountInput({ value, onChange, className, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: number | null; onChange: (value: number | null) => void }) {
  return <input {...props} inputMode="numeric" className={cn('h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm tabular-nums shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50', className)}
    value={value === null ? '' : String(value)}
    onChange={(e) => { const digits = e.target.value.replace(/\D/g, '').slice(0, 7); onChange(digits ? Number(digits) : null) }} />
}

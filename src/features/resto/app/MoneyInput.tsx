/** @jsxImportSource react */
import { useState, type FocusEventHandler } from 'react'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'

const digitsOf = (raw: string) => raw.replace(/\D/g, '').slice(0, 11)

/** Formats plain digit string into Indonesian thousands groups, e.g. "150000" -> "150.000". */
export function formatDigits(raw: string): string {
  const digits = digitsOf(raw)
  if (!digits) return ''
  return digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Rupiah numeric input with automatic thousands formatting ("Rp 150.000").
 * Works both controlled (`value` + `onValueChange` with plain digit strings)
 * and uncontrolled inside native `FormData` forms (`name` + `defaultValue`).
 */
export default function MoneyInput({
  id,
  name,
  value,
  defaultValue,
  onValueChange,
  placeholder = '0',
  required,
  disabled,
  autoFocus,
  className,
  onFocus,
  'aria-label': ariaLabel,
}: {
  id?: string
  name?: string
  value?: string
  defaultValue?: number | string | null
  onValueChange?: (digits: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  autoFocus?: boolean
  className?: string
  onFocus?: FocusEventHandler<HTMLInputElement>
  'aria-label'?: string
}) {
  const controlled = value !== undefined
  const [inner, setInner] = useState(() => defaultValue !== undefined && defaultValue !== null ? digitsOf(String(defaultValue)) : '')
  const digits = controlled ? digitsOf(value) : inner
  const formatted = formatDigits(digits)

  function handleChange(raw: string) {
    const next = digitsOf(raw)
    if (!controlled) setInner(next)
    onValueChange?.(next)
  }

  return <div className="relative">
    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden>Rp</span>
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      required={required}
      disabled={disabled}
      autoFocus={autoFocus}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={formatted}
      onChange={(e) => handleChange(e.target.value)}
      onFocus={onFocus}
      className={cn('pl-9 tabular-nums', className)}
    />
    {name && <input type="hidden" name={name} value={digits} />}
  </div>
}

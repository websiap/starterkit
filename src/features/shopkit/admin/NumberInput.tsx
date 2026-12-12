/** @jsxImportSource react */
import { useEffect, useState, type ComponentProps } from 'react'
import { Input } from '@/ui/components/input'
import { formatNumber } from '@/features/shopkit/format'

/**
 * A whole-number field shown with thousands separators ("85.000"). Empty is `null`. `negative` allows a leading
 * minus (stock may go below zero).
 */
export function NumberInput({ value, onChange, negative = false, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  value: number | null
  onChange: (value: number | null) => void
  negative?: boolean
}) {
  const shown = value === null ? '' : formatNumber(value)
  const [text, setText] = useState(shown)
  useEffect(() => { setText((current) => (parse(current, negative) === value ? current : shown)) }, [value, shown, negative])
  return <Input {...props} type="text" inputMode="numeric" autoComplete="off" value={text}
    onChange={(event) => {
      const next = event.target.value
      setText(next)
      onChange(parse(next, negative))
    }}
    onBlur={(event) => { setText(shown); props.onBlur?.(event) }} />
}

function parse(text: string, negative: boolean): number | null {
  const digits = text.replace(/\D/g, '')
  if (!digits) return null
  const value = Number(digits.slice(0, 15))
  return negative && text.trim().startsWith('-') ? -value : value
}

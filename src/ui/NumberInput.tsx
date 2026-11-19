/** @jsxImportSource react */
import { useEffect, useState, type ComponentProps } from 'react'
import { formatNumber, parseNumber } from '@/ui/number'
import { cn } from '@/ui/utils'

/**
 * A number field that holds an integer scaled by 10^decimals (money in minor units, a quantity in thousandths) and
 * shows it in Indonesian notation. While focused it shows the text as typed; on blur it reformats, or keeps the
 * text and reports the error (`onError`, and `aria-invalid`) when it cannot be read. `null` means empty.
 */
export function NumberInput({ value, onChange, decimals = 0, prefix, suffix, min, max, trimZeros = false, onError, className, inputClassName, ...props }: {
  value: number | null
  onChange: (value: number | null) => void
  decimals?: number
  /** Shown inside the field on the left (`Rp`). */
  prefix?: string
  /** Shown inside the field on the right (`%`, `pcs`). */
  suffix?: string
  /** Bounds in the same scaled units as `value`. */
  min?: number
  max?: number
  /** Drop trailing zero decimals when formatting (quantities). */
  trimZeros?: boolean
  /** The reading error in Indonesian, or null once the text is valid again. */
  onError?: (error: string | null) => void
  className?: string
  inputClassName?: string
} & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'prefix'>) {
  const show = (next: number | null) => next === null ? '' : formatNumber(next, { decimals, trimZeros })
  const [text, setText] = useState(() => show(value))
  const [focused, setFocused] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Follow outside changes (a reset, a computed value) unless the person is typing.
  useEffect(() => { if (!focused) setText(show(value)) }, [value, focused, decimals, trimZeros])

  function report(next: string | null) {
    setError(next)
    onError?.(next)
  }

  function read(raw: string) {
    const result = parseNumber(raw, { decimals })
    if (!result.ok) return report(result.error)
    if (result.value !== null && min !== undefined && result.value < min) return report(`Minimal ${formatNumber(min, { decimals, trimZeros: true })}.`)
    if (result.value !== null && max !== undefined && result.value > max) return report(`Maksimal ${formatNumber(max, { decimals, trimZeros: true })}.`)
    report(null)
    if (result.value !== value) onChange(result.value)
  }

  return <div className={cn('relative flex items-center', className)}>
    {prefix && <span className="pointer-events-none absolute left-3 text-sm text-muted-foreground">{prefix}</span>}
    <input
      {...props}
      type="text"
      inputMode={decimals ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={text}
      aria-invalid={error ? true : props['aria-invalid']}
      title={error ?? props.title}
      onFocus={(event) => { setFocused(true); event.currentTarget.select(); props.onFocus?.(event) }}
      onChange={(event) => { setText(event.target.value); read(event.target.value) }}
      onBlur={(event) => {
        setFocused(false)
        const result = parseNumber(event.target.value, { decimals })
        if (result.ok && !error) setText(show(result.value))
        props.onBlur?.(event)
      }}
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-right text-base tabular-nums shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
        prefix && 'pl-10',
        suffix && 'pr-10',
        inputClassName,
      )}
    />
    {suffix && <span className="pointer-events-none absolute right-3 text-sm text-muted-foreground">{suffix}</span>}
  </div>
}

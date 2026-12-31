/** @jsxImportSource react */
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Input } from '@/ui/components/input'
import { formatNumber } from '@/features/shopkit/format'

const THOUSANDS = /^-?\d{1,3}(?:\.\d{3})+$/
const PLAIN_INT = /^-?\d+$/

/**
 * Parses a whole-number text input with optional `Rp` prefix and Indonesian dot thousands separators ("1.500", "Rp1.500").
 * Rejects minus signs when `negative` is false, and rejects dots/commas that are not valid thousands separators ("1.5", "1,5").
 */
export function parseWholeInput(raw: string, opts: { negative?: boolean } = {}): { value: number | null; error: string | null } {
  const negative = opts.negative === true
  const stripped = raw.trim().replace(/^rp\s*/i, '').trim()
  if (!stripped) return { value: null, error: null }
  if (stripped.startsWith('-') && !negative) {
    return { value: null, error: 'Tidak boleh memakai tanda minus.' }
  }
  if (!PLAIN_INT.test(stripped) && !THOUSANDS.test(stripped)) {
    return { value: null, error: 'Masukkan bilangan bulat tanpa desimal (contoh: 1.500).' }
  }
  const digits = stripped.replace(/\D/g, '')
  if (!digits) return { value: null, error: null }
  const num = Number(digits.slice(0, 15))
  return { value: stripped.startsWith('-') ? -num : num, error: null }
}

/**
 * A whole-number field shown with thousands separators ("85.000"). Empty is `null`. `negative` allows a leading
 * minus (stock may go below zero). Validates on blur so typing "1.5" on the way to "1.500" does not flicker an error.
 */
export function NumberInput({ value, onChange, negative = false, onError, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'onError'> & {
  value: number | null
  onChange: (value: number | null) => void
  negative?: boolean
  onError?: (error: string | null) => void
}) {
  const shown = value === null ? '' : formatNumber(value)
  const [text, setText] = useState(shown)
  const [error, setError] = useState<string | null>(null)
  const prevValue = useRef(value)
  const errorRef = useRef<string | null>(null)
  errorRef.current = error
  useEffect(() => {
    if (prevValue.current === value) return
    prevValue.current = value
    if (errorRef.current) return
    setText((current) => {
      const parsed = parseWholeInput(current, { negative })
      return !parsed.error && parsed.value === value ? current : shown
    })
  }, [value, shown, negative])

  return <Input {...props} type="text" inputMode="numeric" autoComplete="off" value={text}
    aria-invalid={error ? true : props['aria-invalid']}
    title={error ?? props.title}
    onChange={(event) => {
      const next = event.target.value
      setText(next)
      if (error) {
        errorRef.current = null
        setError(null)
        onError?.(null)
      }
      const parsed = parseWholeInput(next, { negative })
      if (!parsed.error) onChange(parsed.value)
    }}
    onBlur={(event) => {
      const parsed = parseWholeInput(event.target.value, { negative })
      if (parsed.error) {
        errorRef.current = parsed.error
        setError(parsed.error)
        onError?.(parsed.error)
        onChange(null)
      } else {
        errorRef.current = null
        setError(null)
        onError?.(null)
        setText(parsed.value === null ? '' : formatNumber(parsed.value))
        if (parsed.value !== value) onChange(parsed.value)
      }
      props.onBlur?.(event)
    }} />
}

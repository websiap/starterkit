/** @jsxImportSource react */
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Input } from '@/ui/components/input'
import { formatNumber } from '@/features/shopkit/format'

const THOUSANDS = /^-?\d{1,3}(?:\.\d{3})+$/
const PLAIN_INT = /^-?\d+$/

/** Lenient whole-number parser (exact default behavior): strips non-digits, allowing optional leading minus. */
export function parseLenient(text: string, negative: boolean): number | null {
  const digits = text.replace(/\D/g, '')
  if (!digits) return null
  const value = Number(digits.slice(0, 15))
  return negative && text.trim().startsWith('-') ? -value : value
}

/**
 * Strict whole-number parser (opt-in `strict` mode, e.g. Ubah Poin): accepts plain integers or Indonesian dot thousands
 * separators with optional `Rp` prefix ("1.500", "Rp1.500"). Rejects disallowed minus signs and malformed decimals.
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
 * minus (stock may go below zero). By default it parses leniently on every keystroke; pass `strict` to reject
 * malformed decimals/minus on blur and submit (editing shows plain digits while focused so "1500" never becomes "1.5000").
 */
export function NumberInput({ value, onChange, negative = false, strict = false, onError, ...props }: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type' | 'onError'> & {
  value: number | null
  onChange: (value: number | null) => void
  negative?: boolean
  strict?: boolean
  onError?: (error: string | null) => void
}) {
  const shown = value === null ? '' : formatNumber(value)
  const [text, setText] = useState(shown)
  const [error, setError] = useState<string | null>(null)
  const focusedRef = useRef(false)
  const prevValue = useRef(value)
  const errorRef = useRef<string | null>(null)
  errorRef.current = error

  useEffect(() => {
    if (!strict) {
      setText((current) => (parseLenient(current, negative) === value ? current : shown))
      return
    }
    if (prevValue.current === value) return
    prevValue.current = value
    if (errorRef.current) return
    const nextText = focusedRef.current ? (value === null ? '' : String(value)) : shown
    setText((current) => {
      const parsed = parseWholeInput(current, { negative })
      return !parsed.error && parsed.value === value ? current : nextText
    })
  }, [value, shown, negative, strict])

  return <Input {...props} type="text" inputMode="numeric" autoComplete="off" value={text}
    aria-invalid={strict && error ? true : props['aria-invalid']}
    title={strict && error ? error : props.title}
    onFocus={(event) => {
      focusedRef.current = true
      if (strict && !errorRef.current && value !== null) {
        setText(String(value))
      }
      props.onFocus?.(event)
    }}
    onChange={(event) => {
      const next = event.target.value
      setText(next)
      if (!strict) {
        onChange(parseLenient(next, negative))
        return
      }
      if (errorRef.current) {
        errorRef.current = null
        setError(null)
        onError?.(null)
      }
      const parsed = parseWholeInput(next, { negative })
      if (!parsed.error) onChange(parsed.value)
    }}
    onBlur={(event) => {
      focusedRef.current = false
      if (!strict) {
        setText(shown)
        props.onBlur?.(event)
        return
      }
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

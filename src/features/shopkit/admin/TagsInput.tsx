/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { Input } from '@/ui/components/input'

/** Tags typed as one comma-separated line. */
export function TagsInput({ id, value, onChange, placeholder = 'mis. kaos, katun' }: { id: string; value: string[]; onChange: (tags: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join(', '))
  useEffect(() => { setText((current) => (split(current).join() === value.join() ? current : value.join(', '))) }, [value])
  return <Input id={id} placeholder={placeholder} value={text} onChange={(e) => { setText(e.target.value); onChange(split(e.target.value)) }} />
}
const split = (text: string) => [...new Set(text.split(',').map((t) => t.trim()).filter(Boolean))]

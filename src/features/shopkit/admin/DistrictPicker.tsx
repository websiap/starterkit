/** @jsxImportSource react */
import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, MapPin, Search, X } from 'lucide-react'
import { REGION_SEARCH_MIN, type District } from '@/features/shopkit/region-data'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'

const API = '/api/admin/shopkit/regions'

/**
 * Berdu's single search field "Provinsi, Kota, Kecamatan": type three letters, pick a kecamatan from the list. Shows
 * the chosen one with a button to change it. `onChange` gets the kecamatan with its postal codes, or null.
 */
export function DistrictPicker({ id, value, onChange, invalid }: { id: string; value: string; onChange: (district: District | null) => void; invalid?: boolean }) {
  const { data: chosen, isLoading, isError } = useQuery<District>({ queryKey: [`${API}/${value}`], enabled: value !== '', retry: false })
  const [editing, setEditing] = useState(false)
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const list = useId()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t) }, [q])
  const ready = term.replace(/\s/g, '').length >= REGION_SEARCH_MIN
  const { data: results = [], isFetching } = useQuery<District[]>({ queryKey: [`${API}/search?q=${encodeURIComponent(term)}`], enabled: ready })
  useEffect(() => setActive(0), [results])

  function pick(district: District) {
    onChange(district)
    setEditing(false); setQ(''); setTerm('')
  }

  if (value && !editing) {
    return <div className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm', invalid && 'border-destructive')}>
      <MapPin className="size-4 shrink-0 text-muted-foreground" />
      <span id={id} className="min-w-0 flex-1">
        {isLoading ? 'Memuat…' : isError || !chosen ? <span className="text-destructive">Kecamatan {value} tidak ada di data wilayah. Pilih ulang.</span> : chosen.label}
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={() => { setEditing(true); requestAnimationFrame(() => input.current?.focus()) }}>Ganti</Button>
      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Kosongkan kecamatan" onClick={() => onChange(null)}><X /></Button>
    </div>
  }

  return <div className="relative">
    <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
    <Input ref={input} id={id} role="combobox" aria-expanded={ready} aria-controls={list} aria-autocomplete="list" autoComplete="off" aria-invalid={invalid || undefined}
      placeholder="Cari kecamatan, kota, atau provinsi" className="pl-8" value={q}
      onChange={(e) => setQ(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
        else if (e.key === 'Enter' && results[active]) { e.preventDefault(); pick(results[active]) }
        else if (e.key === 'Escape' && value) setEditing(false)
      }} />
    {isFetching && <Loader2 className="absolute right-2.5 top-2.5 size-4 animate-spin text-muted-foreground" />}
    {ready && <ul id={list} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
      {!isFetching && results.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">Tidak ditemukan.</li>}
      {results.map((district, i) => <li key={district.code} role="option" aria-selected={i === active}
        className={cn('cursor-pointer rounded-sm px-2 py-1.5', i === active && 'bg-accent text-accent-foreground')}
        onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(district) }}>
        <span className="font-medium">{district.name}</span><span className="text-muted-foreground">{district.label.slice(district.name.length)}</span>
      </li>)}
    </ul>}
  </div>
}

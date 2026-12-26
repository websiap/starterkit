/** @jsxImportSource react */
import { useEffect, useId, useState } from 'react'
import { Loader2, MapPin, Search, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'
import { REGION_SEARCH_MIN, type District } from '../region-data'

/** The buyer's kecamatan: type three letters of the kecamatan, city, or province, pick one from the list. */
export function DistrictSearch({ id, value, onChange, invalid }: { id: string; value: District | null; onChange: (district: District | null) => void; invalid?: boolean }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<District[]>([])
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const [active, setActive] = useState(0)
  const list = useId()
  const ready = q.replace(/\s/g, '').length >= REGION_SEARCH_MIN
  useEffect(() => {
    if (!ready) { setHits([]); return }
    let live = true
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/shopkit/regions?q=${encodeURIComponent(q.trim())}`)
        const answer = await response.json() as District[] | { error?: string }
        if (!live) return
        setHits(Array.isArray(answer) ? answer : []); setActive(0)
        setProblem(Array.isArray(answer) ? '' : answer.error ?? 'Gagal mencari kecamatan. Coba lagi.')
      } catch { if (live) { setHits([]); setProblem('Gagal mencari kecamatan. Periksa koneksi.') } } finally { if (live) setLoading(false) }
    }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [q, ready])

  if (value) return <div className={cn('flex items-center gap-2 rounded-md border px-3 py-2 text-sm', invalid && 'border-destructive')}>
    <MapPin className="size-4 shrink-0 text-muted-foreground" /><span className="flex-1">{value.label}</span>
    <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)} aria-label="Ganti kecamatan"><X />Ganti</Button>
  </div>
  const pick = (district: District) => { onChange(district); setQ('') }
  return <div className="relative">
    <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
    <Input id={id} role="combobox" aria-expanded={ready} aria-controls={list} aria-autocomplete="list" autoComplete="off" aria-invalid={invalid || undefined}
      placeholder="Ketik kecamatan atau kota, mis. Karang Pilang" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
        else if (e.key === 'Enter') { e.preventDefault(); if (hits[active]) pick(hits[active]) }
      }} />
    {loading && <Loader2 className="absolute right-2.5 top-2.5 size-4 animate-spin text-muted-foreground" />}
    {ready && <ul id={list} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
      {!loading && hits.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">{problem || 'Tidak ditemukan. Coba nama kecamatan atau kota.'}</li>}
      {hits.map((hit, i) => <li key={hit.code} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(hit) }}
        className={cn('cursor-pointer rounded-sm px-2 py-2', i === active && 'bg-accent text-accent-foreground')}>{hit.label}</li>)}
    </ul>}
    {!ready && <p className="mt-1 text-xs text-muted-foreground">Ketik minimal {REGION_SEARCH_MIN} huruf.</p>}
  </div>
}

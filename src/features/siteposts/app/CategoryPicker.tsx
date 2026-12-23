/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PostCategory, PostTerm } from '@/features/siteposts/contract'
import { useDebounced } from '@/features/sites/app/useDebounced'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'

/**
 * The site's categories, searched on the site (at most 50 at a time), as a list of checkboxes. The chosen ones that the search
 * does not show are listed first, so none is lost from sight.
 */
export function CategoryPicker({ siteId, chosen, onToggle }: { siteId: number; chosen: PostTerm[]; onToggle: (term: PostTerm, on: boolean) => void }) {
  const [text, setText] = useState('')
  const search = useDebounced(text.trim(), 400)
  const { data, error } = useQuery<{ categories: PostCategory[] }>({
    queryKey: [`/api/sites/${siteId}/post-terms?search=${encodeURIComponent(search)}`], staleTime: 60_000, refetchOnWindowFocus: false,
  })
  const found = data?.categories ?? []
  const rows: PostCategory[] = [...chosen.filter(term => !found.some(other => other.id === term.id)).map(term => ({ ...term, parent: null })), ...found]
  return <div className="space-y-2">
    <Input value={text} maxLength={100} placeholder="Cari kategori…" aria-label="Cari kategori" autoComplete="off" onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
    <div className="max-h-44 overflow-y-auto rounded-md border p-1">
      {rows.map(term => <label key={term.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-muted">
        <Checkbox checked={chosen.some(other => other.id === term.id)} onCheckedChange={(on) => onToggle({ id: term.id, name: term.name }, on === true)} />
        <span className="min-w-0 break-words">{term.name}{term.parent && <span className="text-muted-foreground"> · {term.parent}</span>}</span>
      </label>)}
      {error ? <p role="alert" className="p-2 text-sm text-destructive">{error.message}</p>
        : !data ? <Skeleton className="m-1 h-8" />
          : !found.length && <p className="p-2 text-sm text-muted-foreground">Tidak ada kategori yang cocok.</p>}
    </div>
    {found.length === 50 && <p className="text-xs text-muted-foreground">Hanya 50 pertama yang tampil. Cari untuk menemukan yang lain.</p>}
  </div>
}

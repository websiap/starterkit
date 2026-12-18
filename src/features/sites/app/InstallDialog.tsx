/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download, Loader, Search } from 'lucide-react'
import { toast } from 'sonner'
import { WPORG_SEARCH, type Component, type InstallItem, type ManageKind, type Site, type WporgResult } from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { LOCALE } from '@/locale'

// SPEC section 10: Pasang plugin and Pasang tema. The list comes from wordpress.org's directory through the dashboard
// (`GET /api/wporg/search`: the site is never asked), and a choice queues one install job.

const compact = new Intl.NumberFormat(LOCALE, { notation: 'compact' })
const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
/** How long a list stays fresh in the browser; the dashboard keeps its own copy for longer. */
const FRESH_MS = 5 * 60_000

/** `value` after it has stopped changing for `ms`: a search is asked when typing pauses. */
function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

/** What a result says beside its name: version, author, rating, and how many sites use it. */
function details(result: WporgResult) {
  return [
    result.version, result.author,
    result.rating !== null && result.rating > 0 ? `★ ${oneDecimal.format(result.rating / 20)}` : '',
    result.installs ? `${compact.format(result.installs)}+ terpasang` : '',
  ].filter(Boolean).join(' · ')
}

/**
 * Searches the directory (the popular ones until something is typed) and installs the one chosen on `site`. What the
 * site has already is marked and cannot be chosen again. `onInstall` queues the job; the dialog closes once it did.
 */
export function InstallDialog({ site, kind, installed, onInstall, onClose }: {
  site: Site
  kind: ManageKind
  installed: Component[]
  onInstall: (item: InstallItem) => Promise<void>
  onClose: () => void
}) {
  const noun = kind === 'plugin' ? 'plugin' : 'tema'
  const [text, setText] = useState('')
  const [activate, setActivate] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const typed = useDebounced(text.trim(), 350)
  // One letter is not a search: the popular ones stay.
  const term = typed.length === 1 ? '' : typed
  const { data, error, isFetching, isPlaceholderData, refetch } = useQuery<WporgResult[]>({
    queryKey: [`/api/wporg/search?kind=${kind}&q=${encodeURIComponent(term)}`],
    staleTime: FRESH_MS,
    placeholderData: keepPreviousData,
  })
  const have = new Set(installed.map(component => component.slug))

  async function install(result: WporgResult) {
    setPending(result.slug)
    try {
      await onInstall({ op: 'install', kind, slug: result.slug, activate, name: result.name })
      onClose()
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal. Coba lagi.')
    } finally {
      setPending(null)
    }
  }

  /** The directory's answer as it stands: a failure with a retry, waiting rows, nothing found, or the results. */
  function listing() {
    if (error && !data) {
      return <div className="space-y-3 p-6 text-center text-sm">
        <p className="text-muted-foreground">{error.message}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Coba lagi</Button>
      </div>
    }
    if (!data) return <div className="space-y-2 p-3">{[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-14 w-full" />)}</div>
    if (!data.length) return <p className="p-6 text-center text-sm text-muted-foreground">Tidak ada {noun} yang cocok.</p>
    return <ul className={`divide-y ${isPlaceholderData ? 'opacity-60' : ''}`}>
      {data.map(result => <li key={result.slug} className="flex items-start gap-3 p-3 text-sm">
        <div className="min-w-0 flex-1">
          <div className="break-words font-medium">{result.name}</div>
          <div className="text-xs text-muted-foreground">{details(result)}</div>
          {result.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{result.description}</p>}
        </div>
        {have.has(result.slug)
          ? <Badge variant="secondary">Terpasang</Badge>
          : <Button size="sm" disabled={site.busy || !!pending} aria-label={`Pasang ${result.name}`} onClick={() => void install(result)}>
            {pending === result.slug ? <Loader className="animate-spin" /> : <Download />}Pasang
          </Button>}
      </li>)}
    </ul>
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Pasang {noun}</DialogTitle>
        <DialogDescription>
          Cari di wordpress.org. {kind === 'plugin' ? 'Plugin' : 'Tema'} dipasang ke {site.name} dalam keadaan nonaktif, kecuali Anda mencentang “Aktifkan setelah dipasang”.
        </DialogDescription>
      </DialogHeader>

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={text} onChange={(event) => setText(event.target.value)} maxLength={WPORG_SEARCH.query} className="pl-9"
          placeholder={`Cari ${noun}…`} aria-label={`Cari ${noun} di wordpress.org`} autoComplete="off" autoFocus />
      </div>

      <div className="max-h-[50vh] min-h-40 overflow-y-auto rounded-xl border" aria-busy={isFetching}>
        <p className="border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{term ? `Hasil untuk “${term}”` : 'Populer di wordpress.org'}</p>
        {listing()}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Checkbox id="install-activate" checked={activate} onCheckedChange={(value) => setActivate(value === true)} disabled={!!pending} />
          <Label htmlFor="install-activate">Aktifkan setelah dipasang</Label>
        </div>
        {kind === 'theme' && activate && <p className="text-xs text-muted-foreground">Tampilan situs berganti ke tema yang dipasang.</p>}
        {site.busy && <p role="status" className="text-xs text-muted-foreground">Situs sedang mengerjakan tugas. {kind === 'plugin' ? 'Plugin' : 'Tema'} bisa dipasang setelah selesai.</p>}
      </div>

      <DialogFooter>
        <Button variant="outline" disabled={!!pending} onClick={onClose}>Tutup</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

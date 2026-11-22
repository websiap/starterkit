/** @jsxImportSource react */
import { createContext, useContext, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'

/** A record's drawer, as the list pages use it: open while `id` is not null. */
export type PeekDrawer = ComponentType<{ id: number | null; onClose: () => void }>

/** `loaded` is the drawer once its code is here: rendered directly, since `lazy` would hold the first open ~300 ms. */
type Entry = { load: () => Promise<PeekDrawer>; loaded?: PeekDrawer; api: string }
const drawers = new Map<string, Entry>()

const Stacked = createContext(false)
/**
 * True inside a drawer opened on top of another: it then drops `wide`, so it is narrower than the drawer under it and
 * the reader still sees where they came from.
 */
export const useStacked = () => useContext(Stacked)

/**
 * Lets a link to `<path>?view=<id>` inside a drawer open that record's drawer on top instead of leaving the page. Each
 * plugin registers its own pages' drawers from its `client.ts`. `load` imports the drawer (its code loads on first
 * use); `api` is where it reads the record (`<api>/<id>`, the drawer's query key), fetched ahead on hover.
 */
export function registerPeek(path: string, load: () => Promise<PeekDrawer>, api: string) {
  let loading: Promise<PeekDrawer> | undefined
  const entry: Entry = { load: () => (loading ??= load().then((Drawer) => (entry.loaded = Drawer))), api }
  drawers.set(path, entry)
}

function target(to: string): { entry: Entry; id: number } | null {
  const url = new URL(to, 'http://x')
  const entry = drawers.get(url.pathname)
  const id = Number(url.searchParams.get('view'))
  return entry && Number.isSafeInteger(id) && id > 0 ? { entry, id } : null
}

/**
 * A link to a record from inside a drawer. A plain click opens the record's drawer stacked over the current one, so the
 * reader keeps their place; Ctrl/⌘-click or a middle click still opens the page. A path no drawer is registered for is
 * an ordinary link. Hovering or focusing the link loads the drawer and its record, so it opens at once, already filled.
 */
export function PeekLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  // Set at the first open and kept, so closing plays the sheet's animation.
  const [Drawer, setDrawer] = useState<PeekDrawer | null>(null)
  const navigate = useNavigate()
  const peek = target(to)
  if (!peek) return <Link className={className} to={to}>{children}</Link>
  const { entry, id } = peek

  function prepare() {
    void entry.load().catch(() => undefined)
    void queryClient.prefetchQuery({ queryKey: [`${entry.api}/${id}`] })
  }

  function onClick(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const show = (loaded: PeekDrawer) => { setDrawer(() => loaded); setOpen(true) }
    if (entry.loaded) return show(entry.loaded)
    prepare()
    // Its code failed to load (offline, a new deploy): the page still opens it.
    entry.load().then(show, () => navigate(to))
  }

  return <>
    <Link className={className} to={to} onClick={onClick} onPointerEnter={prepare} onFocus={prepare}>{children}</Link>
    {Drawer && <Stacked.Provider value><Drawer id={open ? id : null} onClose={() => setOpen(false)} /></Stacked.Provider>}
  </>
}

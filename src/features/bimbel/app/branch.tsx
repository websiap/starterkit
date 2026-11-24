/** @jsxImportSource react */
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building2 } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { parseId } from '../contract'
import { useMe } from './me'

// The branch a page works with. The central admin picks one in the top bar (`?cabang=<id>`, "Semua cabang" when
// absent); the choice is remembered for the session and put back in the URL when a page opens without it. A branch
// admin always has their own branch, a teacher none. The server decides again on every call.

const KEY = 'bimbel.cabang'
const ALL = 'all'

const stored = () => { try { return parseId(sessionStorage.getItem(KEY)) } catch { return null } }

export function useBranch() {
  const { me } = useMe()
  const [params, setParams] = useSearchParams()
  const pusat = me?.role === 'pusat'
  const fromUrl = parseId(params.get('cabang'))
  const known = (id: number | null) => id !== null && !!me?.branches.some(branch => branch.id === id)
  const remembered = pusat && !fromUrl ? stored() : null

  useEffect(() => {
    if (pusat && remembered && known(remembered)) {
      const next = new URLSearchParams(params)
      next.set('cabang', String(remembered))
      setParams(next, { replace: true })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pusat, remembered, me])

  const branchId = me?.role === 'cabang' ? me.branchId : pusat && known(fromUrl) ? fromUrl : null
  const branch = me?.branches.find(item => item.id === branchId) ?? null

  function setBranch(id: number | null) {
    try { if (id) sessionStorage.setItem(KEY, String(id)); else sessionStorage.removeItem(KEY) } catch { /* private mode */ }
    const next = new URLSearchParams(params)
    next.delete('page')
    if (id) next.set('cabang', String(id)); else next.delete('cabang')
    setParams(next)
  }

  return { me, pusat, branchId, branch, setBranch }
}

/** `?cabang=<id>` (or `&…`) for an API call, or '' for all branches. */
export const branchParam = (branchId: number | null, first = true) => branchId ? `${first ? '?' : '&'}cabang=${branchId}` : ''

/** The top-bar picker of the central admin. Hidden for everyone else. */
export function BranchPicker() {
  const { me, pusat, branchId, setBranch } = useBranch()
  if (!pusat || !me || me.branches.length === 0) return null
  return (
    <Select value={branchId ? String(branchId) : ALL} onValueChange={(value) => setBranch(value === ALL ? null : Number(value))}>
      <SelectTrigger className="h-9 w-32 gap-2 sm:w-44" aria-label="Pilih cabang"><Building2 className="size-4 text-muted-foreground" /><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Semua cabang</SelectItem>
        {me.branches.map(branch => <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}{branch.active ? '' : ' (nonaktif)'}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** A line telling a write page which branch it writes to, or why it cannot yet (central admin with no branch picked). */
export function NeedBranch({ children }: { children?: React.ReactNode }) {
  return <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{children ?? 'Pilih satu cabang di pojok kanan atas dulu.'}</p>
}

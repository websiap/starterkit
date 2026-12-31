// One draft being changed by hand: undo and redo, and a save two seconds after the last change (SPEC 10).
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useBeforeUnload } from 'react-router-dom'
import { toast } from 'sonner'
import { queryClient } from '@/ui/shared'
import type { Draft, DraftInfo } from '../../contract'
import { STALE_DATA, STALE_DRAFT } from '../../data'
import { compile, open, placementsOf, type Placement } from '../../rules'
import { draftKey, useSchool } from '../school'

const SAVE_AFTER = 2000, TRY_AGAIN = 15_000, STEPS = 50
type History = { past: Placement[][]; now: Placement[]; next: Placement[][] }

/** `reload` reads the draft again and starts anew; what is not saved is lost then. */
export function useEditor(info: DraftInfo, first: Draft, reload: () => void) {
  const { change, refresh } = useSchool(), { id } = info
  const [history, setHistory] = useState<History>({ past: [], now: first.placements, next: [] }), { past, now, next } = history
  const [saved, setSaved] = useState(first.placements), [saving, setSaving] = useState(false), [problem, setProblem] = useState('')
  const revision = useRef(first.revision), dirty = now !== saved, stale = problem === STALE_DRAFT

  async function send(sent: Placement[]) {
    let kept = sent
    const { result } = await change('saveDraft', state => ({ id, revision: revision.current, placements: kept = placementsOf(open(compile(state), sent)) }))
    revision.current = result.revision
    queryClient.setQueryData<Draft>(draftKey({ id, revision: result.revision }), { id, revision: result.revision, placements: kept })
  }
  async function save() {
    if (!dirty || saving || stale) return
    setSaving(true)
    try {
      try { await send(now) } catch (error) {
        if (!(error instanceof Error) || error.message !== STALE_DATA) throw error
        // Lessons or bells changed elsewhere: what no longer has a place is left out.
        await refresh()
        await send(now)
        toast.warning('Data sekolah berubah di tempat lain. Pelajaran yang sudah tidak cocok dilepas dari jadwal.')
      }
      setSaved(now)
      setProblem('')
    } catch (error) { setProblem(error instanceof Error ? error.message : 'Gagal. Coba lagi.') } finally { setSaving(false) }
  }
  const autosave = useEffectEvent(() => void save())
  useEffect(() => {
    if (!dirty || saving || stale) return
    const timer = setTimeout(() => autosave(), problem ? TRY_AGAIN : SAVE_AFTER)
    return () => clearTimeout(timer)
  }, [now, dirty, saving, stale, problem])

  // Leaving the board, or the browser, saves at once.
  const leave = useEffectEvent(() => { if (dirty && !stale) void send(now).catch(error => toast.error(`Perubahan terakhir di papan belum tersimpan. ${error instanceof Error ? error.message : ''}`)) })
  useEffect(() => () => leave(), [])
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') autosave() }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [])
  useBeforeUnload(event => { if (dirty && !stale) { event.preventDefault(); void save() } })

  // Changed in another window, and nothing here to lose.
  const newer = useEffectEvent(() => { if (info.revision > revision.current && !dirty && !saving) reload() })
  useEffect(() => newer(), [info.revision, saving])

  return {
    placements: now, dirty, saving, problem, stale, save: () => void save(),
    put: (placements: Placement[]) => setHistory({ past: [...past, now].slice(-STEPS), now: placements, next: [] }),
    undo: past.length ? () => setHistory({ past: past.slice(0, -1), now: past.at(-1)!, next: [now, ...next] }) : null,
    redo: next.length ? () => setHistory({ past: [...past, now], now: next[0]!, next: next.slice(1) }) : null,
  }
}

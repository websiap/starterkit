import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { statusOf } from '../../check'
import type { Side } from '../../compare'
import type { Draft, DraftInfo } from '../../contract'
import { compile, open, type Model } from '../../rules'
import { draftKey, useSchool } from '../school'

export type Loaded = Side & { status: ReturnType<typeof statusOf> }
/** A timetable with the data it belongs to: a draft follows the data of now (`model`), the others have their own. Undefined info loads nothing. */
export function useTimetable(info: DraftInfo | undefined, model: Model): { loaded: Loaded | undefined; error: Error | null } {
  const { state: now } = useSchool(), { data, error } = useQuery<Draft>({ queryKey: info ? draftKey(info) : ['no timetable'], staleTime: Infinity, enabled: info !== undefined })
  const loaded = useMemo(() => {
    if (!data) return
    const state = data.snapshot ?? now, timetable = open(data.snapshot ? compile(data.snapshot) : model, data.placements)
    return { state, timetable, status: statusOf(state, timetable) }
  }, [data, now, model])
  return { loaded: info && loaded, error }
}

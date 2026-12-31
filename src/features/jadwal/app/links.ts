import { useSearchParams } from 'react-router-dom'

/** The address of a timetable on the board, of a step of the guided page, or of the list of timetables, in the term that is open. */
export function useLinks() {
  const [params] = useSearchParams(), term = params.get('semester')
  const to = (path: string, more: Record<string, string>) => `${path}?${new URLSearchParams({ ...(term ? { semester: term } : {}), ...more })}`.replace(/\?$/, '')
  return { board: (draft: number) => to('/app/papan', { draf: String(draft) }), step: (step: string) => to('/app', { langkah: step }), timetables: (compare?: [number, number]) => to('/app/jadwal', compare ? { banding: compare.join() } : {}) }
}

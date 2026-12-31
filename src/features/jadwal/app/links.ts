import { useSearchParams } from 'react-router-dom'

/** The address of the board, or of a step of the guided page, in the term that is open. */
export function useLinks() {
  const [params] = useSearchParams(), term = params.get('semester')
  const to = (path: string, more: Record<string, string>) => `${path}?${new URLSearchParams({ ...(term ? { semester: term } : {}), ...more })}`
  return { board: (draft: number) => to('/app/papan', { draf: String(draft) }), step: (step: string) => to('/app', { langkah: step }) }
}

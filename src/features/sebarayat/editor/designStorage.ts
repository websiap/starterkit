import { defaultDesign, type ImageDesign } from './renderImage'

const DESIGN_KEY = 'sebarayat.design.v1'

export function loadSavedDesign(): ImageDesign {
  const base = defaultDesign()
  if (typeof window === 'undefined') return base
  try {
    const raw = localStorage.getItem(DESIGN_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<ImageDesign>
    return { ...base, ...parsed }
  } catch {
    return base
  }
}

export function saveDesign(design: ImageDesign): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(DESIGN_KEY, JSON.stringify(design))
  } catch {
    /* ignore quota */
  }
}

import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'

/** Same key as the inline script in src/renderer.tsx, which applies the class before first paint. */
export const THEME_KEY = 'theme'

const listeners = new Set<() => void>()
const media = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')

export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch { return 'system' }
}

function apply(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && !!media?.matches))
}

export function setTheme(theme: Theme) {
  try { theme === 'system' ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, theme) } catch { /* storage blocked: applies for this page only */ }
  apply(theme)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onSystem = () => { apply(storedTheme()); listener() }
  media?.addEventListener('change', onSystem)
  return () => { listeners.delete(listener); media?.removeEventListener('change', onSystem) }
}

/** The stored choice plus whether the page is currently dark (for the Sonner toaster). */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, storedTheme, () => 'system' as Theme)
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'), () => false)
  return { theme, dark, setTheme }
}

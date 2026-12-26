import { describe, expect, it } from 'vitest'
import css from '@/ui/style.css?raw'

// Tailwind only makes the classes it finds in the folders the starter's stylesheet names (`@source`). A component
// anywhere else loses every class that no scanned file happens to use too, in dev and in the build: the kiosk screens
// once did (`h-screen`, `lg:flex`, `text-5xl`).
const files = import.meta.glob('/src/features/resto/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const scanned = [...css.matchAll(/^@source "\.\.\/(features\/.+?)\/\*\*\/\*\.tsx";$/gm)]
  .map(([, folder]) => new RegExp(`^/src/${folder.replace('*', '[^/]+')}/`))

describe('the stylesheet', () => {
  it('scans every folder with a component that uses its classes', () => {
    expect(scanned.length).toBeGreaterThan(0)
    const styled = Object.keys(files).filter(path => files[path].includes('className'))
    expect(styled).toContain('/src/features/resto/app/kiosk/CustomerDisplay.tsx')
    expect(styled.filter(path => !scanned.some(folder => folder.test(path)))).toEqual([])
  })
})

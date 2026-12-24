import { expect, it } from 'vitest'
import css from '../src/ui/style.css?raw'

// Only the starter's own stylesheet: a project may choose to load fonts from elsewhere in its own files.
it('the app stylesheet loads nothing from another site', () => {
  expect(css).toContain("url('./fonts/dm-sans-latin.woff2')")
  expect(css).not.toMatch(/(url\(|@import)\s*['"]?(https?:)?\/\//)
})

import { expect, it } from 'vitest'

// Vitest turns CSS imports outside test.css.include into empty modules; ?raw must return source for every file in src/.
const stylesheets = import.meta.glob<string>('/src/**/*.css', { query: '?raw', import: 'default' })

it('reads raw text for every CSS file under src/', async () => {
  const paths = Object.keys(stylesheets).sort()
  expect(paths.length).toBeGreaterThan(0)
  for (const path of paths) {
    const css = await stylesheets[path]()
    expect(css.trim().length, path).toBeGreaterThan(0)
  }
})

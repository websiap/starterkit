import { expect, it } from 'vitest'
import client from './client'

/** The Shell marks the sidebar entry with the longest matching path; `/app` ("Tugas Saya") matches every page, so it must never be the only match. */
it('marks the right sidebar entry on every page of the app area', () => {
  const entries = client.nav!.filter((item) => item.area === 'app' && item.path !== '/app').map((item) => item.path)
  // The builder's old address only redirects (0.1.0 bookmarks).
  const pages = Object.keys(import.meta.glob('./routes/app/**/*.tsx'))
    .map((file) => file.replace('./routes', '').replace(/(\/index)?\.tsx$/, ''))
    .filter((path) => path !== '/app' && path !== '/app/workflows/[id]')
  expect(pages).toContain('/app/library/[id]')
  expect(pages.filter((path) => !entries.some((entry) => path === entry || path.startsWith(`${entry}/`)))).toEqual([])
})

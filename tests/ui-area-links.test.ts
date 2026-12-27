import { describe, expect, it } from 'vitest'
import type { ComponentType, ReactElement } from 'react'
import { createMemoryRouter } from 'react-router-dom'
import { PROJECT } from '@/app.config'
import { otherAreaRoutes, pageRoutes, type AreaName } from '@/ui/pages'

/** Stand-ins: what matters is which route answers, not the page. */
const Page = () => null
const LoadPage = () => null
// Only the names of the page files, so the project's own pages take part without loading them.
const pages = {
  app: Object.keys(import.meta.glob('/src/features/*/routes/app/**/*.tsx')),
  admin: Object.keys(import.meta.glob('/src/features/*/routes/admin/**/*.tsx')),
}
const routesOf = (area: AreaName) => pageRoutes(area, Object.fromEntries(pages[area].map(file => [file, { default: Page as ComponentType }])), PROJECT)

/** The router of an area as mountArea builds it, opened at `opened`. */
const openArea = (area: AreaName, opened: string) =>
  createMemoryRouter([{ path: '/', children: routesOf(area) }, ...otherAreaRoutes(area, opened, LoadPage)], { initialEntries: [opened] })
// The router turns a route's Component into its element.
const loadsPage = ({ state }: ReturnType<typeof openArea>) => (state.matches.at(-1)?.route.element as ReactElement | undefined)?.type === LoadPage

describe.each([['app', 'admin'], ['admin', 'app']] as const)('links from /%s to /%s', (area, other) => {
  it('load every page of the other area, and its unknown addresses, as a document', async () => {
    const paths = [`/${other}`, `/${other}/tidak-ada`, ...routesOf(other).map(route => route.path!.replace(/:\w+/g, '1').replace('*', 'x'))]
    for (const path of paths) {
      const router = openArea(area, `/${area}`)
      expect(loadsPage(router)).toBe(false)
      await router.navigate(`${path}?tab=1#bagian`)
      expect(router.state.errors, path).toBeNull()
      expect(loadsPage(router), path).toBe(true)
      expect(router.state.location).toMatchObject({ pathname: path, search: '?tab=1', hash: '#bagian' })
    }
  })

  it('keep the area\'s own pages in the router, an unknown one and a look-alike included', async () => {
    const router = openArea(area, `/${area}`)
    for (const path of [...routesOf(area).map(route => route.path!.replace(/:\w+/g, '1').replace('*', 'x')), `/${area}/tidak-ada`, `/${other}x`]) {
      await router.navigate(path)
      expect(loadsPage(router), path).toBe(false)
    }
  })

  it('never reload a document that was itself opened on the other area', () => {
    for (const opened of [`/${other}`, `/${other}/tidak-ada`]) {
      const router = openArea(area, opened)
      expect(loadsPage(router)).toBe(false)
      expect(router.state.errors).not.toBeNull()
    }
  })
})

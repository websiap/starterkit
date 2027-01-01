import { env } from 'cloudflare:workers'
import { Hono, type Context } from 'hono'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { GET as publicNotFound } from '@/public/not-found'
import { renderer } from '@/renderer'
import { fallbackResponse } from '@/server/routes'
import { spaPage } from '@/server/spa'
import type { Env, FallbackRoute } from '@/server/types'
import { ORIGIN } from './helpers'

// No starter page sets a title of its own (a project's pages do), so these are served by a small app with the
// Worker's renderer, fallback loop, and 404 handler, and the Worker's bindings (a project's frame may read data).
const pageTitle = (c: Context<Env>) => c.req.query('title')
const titled = (c: Context<Env>) => {
  const title = pageTitle(c)
  if (title !== undefined) c.set('pageTitle', title)
}

const app = new Hono<Env>()
app.use(async (c, next) => {
  const site = c.req.query('site')
  if (site) c.set('publicSettings', { 'site.title': site } as Env['Variables']['publicSettings'])
  await next()
})
app.use(renderer)
app.get('/page', (c) => { titled(c); return c.render('Isi') })
app.get('/gone', (c) => { titled(c); return c.notFound() })
app.get('/app/page', (c) => { titled(c); return c.render('Isi') })
app.get('/screen', (c) => { titled(c); return spaPage(c, null as never) })
const fallback: FallbackRoute['GET'] = (c) => {
  if (c.req.path !== '/stored') return null
  titled(c)
  return c.render('Isi')
}
app.notFound(async (c) => await fallbackResponse([fallback], c) ?? publicNotFound(c))

const titleOf = async (path: string, query: Record<string, string> = {}) => {
  const response = await app.request(`${ORIGIN}${path}?${new URLSearchParams(query)}`, undefined, env)
  return /<title>([\s\S]*?)<\/title>/.exec(await response.text())?.[1]
}

describe('the title of a server-rendered page', () => {
  it('is the site name when the page sets none', async () => {
    expect(await titleOf('/page')).toBe(APP_NAME)
    expect(await titleOf('/page', { site: 'Warung' })).toBe('Warung')
  })

  it('is "<title> · <site name>" when the page sets one', async () => {
    expect(await titleOf('/page', { title: 'Halo Dunia' })).toBe(`Halo Dunia · ${APP_NAME}`)
    expect(await titleOf('/page', { title: 'Halo Dunia', site: 'Warung' })).toBe('Halo Dunia · Warung')
  })

  it('is the site name when the page sets an empty one', async () => {
    expect(await titleOf('/page', { title: '', site: 'Warung' })).toBe('Warung')
    expect(await titleOf('/page', { title: ' \n ', site: 'Warung' })).toBe('Warung')
  })

  it('is escaped', async () => {
    expect(await titleOf('/page', { title: '</title><script>"&', site: 'Warung' })).toBe('&lt;/title&gt;&lt;script&gt;&quot;&amp; · Warung')
  })

  it('can be set by a fallback', async () => {
    expect(await titleOf('/stored', { title: 'Tentang', site: 'Warung' })).toBe('Tentang · Warung')
  })

  it('does not reach the 404 page of a route that then finds nothing', async () => {
    expect(await titleOf('/gone', { title: 'Draf rahasia', site: 'Warung' })).toBe('Warung')
  })

  it('has no effect on SPA pages', async () => {
    expect(await titleOf('/app/page', { title: 'Catatan', site: 'Warung' })).toBe('Warung')
    expect(await titleOf('/screen', { title: 'Catatan', site: 'Warung' })).toBe('Warung')
  })
})

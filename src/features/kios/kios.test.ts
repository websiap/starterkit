import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { invalidateStorefront } from './cache'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
// The Worker's storefront cache lives across tests in this isolate; each test starts with an empty database.
beforeEach(forgetStorefront)
const inDb = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))

describe('kios skeleton', () => {
  it('serves the storefront at /, with the site title until the profile has a name', async () => {
    const response = await html('/')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain(`<h1>${APP_NAME}</h1>`)
    // Written around the RPC methods and routes, which forget both caches themselves.
    await inDb((sql) => { sql.exec(`UPDATE kios_profile SET name = 'Kios <Rina>', about = 'Template & ebook' WHERE id = 1`); invalidateStorefront(sql) })
    forgetStorefront()
    const text = await (await html('/')).text()
    expect(text).toContain('<h1>Kios &lt;Rina&gt;</h1>')
    expect(text).toContain('Template &amp; ebook')
  })

  it('serves /app and /admin to the admin', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await html('/app', cookie)).status).toBe(200)
    expect((await html('/admin', cookie)).status).toBe(200)
  })

  it('sends a signed-in admin from /login to /admin, not /app', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/login', { cookie })).headers.get('location')).toBe('/admin')
  })
})

describe('kios_0001_pages', () => {
  it('starts with one profile and the home page, which cannot be hidden or doubled', async () => {
    await inDb((sql) => {
      expect(sql.exec('SELECT count(*) AS n FROM kios_profile').one().n).toBe(1)
      expect(sql.exec('SELECT slug, title, position, visible, home FROM kios_pages').toArray())
        .toEqual([{ slug: 'beranda', title: 'Beranda', position: 0, visible: 1, home: 1 }])
      expect(() => sql.exec('INSERT INTO kios_profile (id) VALUES (2)')).toThrow()
      expect(() => sql.exec('UPDATE kios_pages SET visible = 0 WHERE home = 1')).toThrow()
      expect(() => sql.exec(`INSERT INTO kios_pages (slug, title, position, home) VALUES ('lain', 'Lain', 1, 1)`)).toThrow()
    })
  })

  it('ties a product block, and only a product block, to a product', async () => {
    await inDb((sql) => {
      const page = sql.exec<{ id: number }>('SELECT id FROM kios_pages WHERE home = 1').one().id
      expect(() => sql.exec(`INSERT INTO kios_blocks (page_id, type, position) VALUES (?, 'product', 0)`, page)).toThrow()
      expect(() => sql.exec(`INSERT INTO kios_blocks (page_id, type, position, product_id) VALUES (?, 'link', 0, 1)`, page)).toThrow()
      expect(() => sql.exec(`INSERT INTO kios_blocks (page_id, type, position, show_from, show_until) VALUES (?, 'link', 0, 2, 1)`, page)).toThrow()
      sql.exec(`INSERT INTO kios_blocks (page_id, type, position, data) VALUES (?, 'link', 0, '{"title":"A"}')`, page)
      const block = sql.exec<{ created_at: number }>('SELECT created_at FROM kios_blocks').one()
      expect(Math.abs(block.created_at - Date.now())).toBeLessThan(60_000)
    })
  })
})

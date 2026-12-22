import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ICON_NAMES, type IconName } from '@/features/brand/contract'
import type { Curriculum } from '@/features/lms/contract'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { admin, createCourse, sampleCourse } from './testing'

const page = async (path: string, cookie?: string) => {
  const response = await call(path, { cookie })
  return { status: response.status, html: await response.text(), location: response.headers.get('location') }
}

describe('public pages', () => {
  it('links the brand icon once one is uploaded, instead of falling back to favicon.ico', async () => {
    const { user } = await bootstrapAdmin()
    expect((await page('/')).html).not.toContain('rel="icon"')
    const files = Object.fromEntries(ICON_NAMES.map(name => [name, new Uint8Array([1])])) as Record<IconName, Uint8Array>
    const { version } = await database(env).brandSaveIcon(user.id, files)
    expect((await page('/')).html).toContain(`<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32?v=${version}"/>`)
  })

  it('shows the uploaded logo in the header instead of the site name', async () => {
    const { user } = await bootstrapAdmin()
    expect((await page('/')).html).not.toContain('/brand/logo')
    const { version } = await database(env).brandSaveLogo(user.id, 'logo', 'image/png', new Uint8Array([1]))
    expect((await page('/')).html).toContain(`<img src="/brand/logo?v=${version}"`)
  })

  it('lists published courses only on the catalog', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'terbit')
    await sampleCourse(cookie, 'rahasia', 'draft')
    const { status, html } = await page('/')
    expect(status).toBe(200)
    expect(html).toContain('href="/courses/terbit"')
    expect(html).not.toContain('rahasia')
    expect(html).toContain('application/ld+json')
  })

  it('shows a course and its lessons, and redirects to the first lesson', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'tajwid')
    const course = await page('/courses/tajwid')
    expect(course.status).toBe(200)
    expect(course.html).toContain('<title>Kursus tajwid · ')
    expect(course.html).toContain('"@type":"Course"')
    expect(course.html).toContain('href="/courses/tajwid/lessons/a1"')
    expect((await page('/courses/tajwid/lessons')).location).toBe('/courses/tajwid/lessons/a1')
    const lesson = await page('/courses/tajwid/lessons/a1')
    expect(lesson.status).toBe(200)
    expect(lesson.html).toContain('https://www.youtube-nocookie.com/embed/aaaaaaaaaaa')
    // The island controls the embed (auto-next, completion when it ends) through the IFrame API.
    expect(lesson.html).toMatch(/id="lms-player"[^>]*>\s*<iframe[^>]*src="https:\/\/www.youtube-nocookie.com\/embed\/aaaaaaaaaaa\?rel=0&amp;enablejsapi=1"/)
    expect(lesson.html).toContain('"@type":"VideoObject"')
    expect(lesson.html).toContain('href="/courses/tajwid/lessons/a2"')
    expect((await page('/courses/tajwid/lessons/nope')).status).toBe(404)
    expect((await page('/courses/nope')).status).toBe(404)
  })

  it('sends an address with a trailing slash to the one without it, keeping the query', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'tajwid')
    for (const path of ['/courses/tajwid', '/courses/tajwid/lessons', '/courses/tajwid/lessons/a1']) {
      expect(await page(`${path}/`)).toMatchObject({ status: 301, location: path })
    }
    expect((await page('/courses/tajwid/?utm_source=wa&x=1')).location).toBe('/courses/tajwid?utm_source=wa&x=1')
    expect((await page('/lainnya/')).status).toBe(404)
  })

  it('answers 404 for a draft, except to an admin (marked noindex)', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'draf', 'draft')
    expect((await page('/courses/draf')).status).toBe(404)
    expect((await page('/courses/draf/lessons/a1')).status).toBe(404)
    const preview = await page('/courses/draf', cookie)
    expect(preview.status).toBe(200)
    expect(preview.html).toContain('<meta name="robots" content="noindex"/>')
  })

  it('renders markdown without raw HTML or script links', async () => {
    const cookie = await admin()
    const curriculum: Curriculum = await sampleCourse(cookie, 'md')
    const lesson = curriculum.topics[0]!.lessons[0]!
    await call(`/api/admin/lms/lessons/${lesson.id}`, { method: 'PUT', cookie, body: { title: 'a1', content: '**tebal** <script>alert(1)</script> [x](javascript:alert(1))', video_url: lesson.video_url } })
    const { html } = await page('/courses/md/lessons/a1')
    expect(html).toContain('<strong>tebal</strong>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('href="javascript:')
  })

  it('lists published courses and lessons in the sitemap, and names it in robots.txt', async () => {
    const cookie = await admin()
    await sampleCourse(cookie, 'tajwid')
    await createCourse(cookie, 'draf', 'draft')
    const sitemap = await page('/sitemap.xml')
    expect(sitemap.html).toContain('<loc>http://example.com/courses/tajwid</loc>')
    expect(sitemap.html).toContain('<loc>http://example.com/courses/tajwid/lessons/b1</loc>')
    expect(sitemap.html).not.toContain('draf')
    expect((await page('/robots.txt')).html).toContain('Sitemap: http://example.com/sitemap.xml')
  })
})

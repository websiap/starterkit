import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { absoluteUrl, setPageHead, type PageHead } from '@/project/page-head'
import { sessionToken } from '@/features/auth/http'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { historyPath, mediaUrl, type AppSettings, type Offer } from '../contract'
import { catalog, publicChanges } from '../releases'
import type { SiteInfo } from '../site'
import { AppPage } from './AppPage'
import { Apps, entriesOf, filtersOf } from './Apps'
import { brief, type PublicApp } from './apps'
import { Changes } from './Changes'
import { Landing } from './Landing'
import { About, Deleted, Missing, Privacy, Terms } from './Legal'
import { Costs, Guide, WhyCloudflare, YourData } from './Reading'
import { Frame, type Site } from './ui'

// Serving the public website: what each page reads, its <head>, and which pages exist. Quotas: SPEC.md §5.

type PublicState = Awaited<ReturnType<ReturnType<typeof database>['installerPublicState']>>

export const STATE_TTL_MS = 60_000
/** The admin's release notes by usecase, kept as long as the state. Only apps of the state are asked for, so it stays small. */
const keptNotes = new Map<string, { value: Record<string, string>; readAt: number }>()
let kept: { value: PublicState; readAt: number } | null = null
/** For tests, which start each one with an empty database. */
export const forgetPublicState = () => { kept = null; keptNotes.clear() }

/**
 * The visible apps, tags, and site facts, kept in this isolate for a minute. Somebody with a session cookie (an admin
 * looking at a change) always gets the live ones, which then replace what is kept.
 */
async function publicState(c: Context<Env>): Promise<PublicState> {
  const now = Date.now()
  if (kept && now < kept.readAt + STATE_TTL_MS && !sessionToken(c)) return kept.value
  const value = await database(c.env).installerPublicState()
  kept = { value, readAt: now }
  return value
}

async function changesOf(c: Context<Env>, app: AppSettings) {
  const now = Date.now()
  let notes = keptNotes.get(app.usecase)
  if (!notes || now >= notes.readAt + STATE_TTL_MS || sessionToken(c)) {
    notes = { value: await database(c.env).installerPublicNotes(app.usecase), readAt: now }
    keptNotes.set(app.usecase, notes)
  }
  const changes = await publicChanges(c.env.RELEASES, [app], { [app.usecase]: notes.value }, work => c.executionCtx.waitUntil(work))
  return changes.get(app.usecase) ?? []
}

async function signedIn(c: Context<Env>) {
  const token = sessionToken(c)
  return token !== null && (await database(c.env).authStatus(token)).user !== null
}

const siteOf = (c: Context<Env>, info: SiteInfo, member: boolean): Site => {
  const settings = c.get('publicSettings')
  return {
    title: siteTitle(settings), logo: brandOf(settings).logo?.light, signedIn: member, info,
    googleOnly: settings?.['auth.loginMode'] === 'google-only', signupOpen: settings?.['auth.publicSignup'] === true,
  }
}

const offersOf = (c: Context<Env>, state: PublicState) => catalog(c.env.RELEASES, state.apps, state.tags, work => c.executionCtx.waitUntil(work))

function show(c: Context<Env>, site: Site, head: PageHead, content: Child) {
  // The header differs for a member, so no shared cache may keep the page.
  c.header('Cache-Control', 'private, no-cache')
  setPageHead(c, head)
  return c.render(<Frame site={site}>{content}</Frame>)
}

function missing(c: Context<Env>, site: Site) {
  c.status(404)
  return show(c, site, { title: `Halaman tidak ditemukan | ${site.title}`, description: 'Halaman ini tidak ada.' }, <Missing />)
}

export async function home(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  const { releases, tags } = await offersOf(c, state)
  const site = siteOf(c, state.info, member)
  return show(c, site, {
    title: `${site.title}: aplikasi milik Anda sendiri, tanpa langganan bulanan`,
    description: 'Aplikasi untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop.',
    path: '/',
    jsonLd: { '@context': 'https://schema.org', '@type': 'WebSite', name: site.title, url: absoluteUrl(c, '/') },
  }, <Landing site={site} offers={releases} apps={byUsecase(state.apps)} tags={tags} />)
}
const byUsecase = (apps: PublicApp[]) => new Map(apps.map(app => [app.usecase, app]))

const crumbs = (c: Context<Env>, ...steps: [name: string, path: string][]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: steps.map(([name, path], index) => ({ '@type': 'ListItem', position: index + 1, name, item: absoluteUrl(c, path) })),
})

export async function appList(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  const { releases, tags } = await offersOf(c, state)
  const site = siteOf(c, state.info, member)
  return show(c, site, {
    title: `Semua aplikasi | ${site.title}`,
    description: 'Daftar aplikasi untuk usaha, sekolah, masjid, komunitas, dan keluarga. Cari menurut kebutuhan, dan lihat mana yang bisa dipasang tanpa kartu.',
    path: '/aplikasi',
    jsonLd: crumbs(c, ['Aplikasi', '/aplikasi']),
  }, <Apps site={site} entries={entriesOf(releases, byUsecase(state.apps))} tags={tags} filters={filtersOf(name => c.req.query(name), tags)} />)
}

/** The app an address names, with what changed in it, or null when visitors may not see it. */
async function appOf(c: Context<Env>, state: PublicState) {
  const app = state.apps.find(entry => entry.usecase === c.req.param('usecase'))
  const offer: Offer | undefined = app && (await offersOf(c, state)).releases.find(entry => entry.usecase === app.usecase)
  return app && offer ? { app, offer, changes: await changesOf(c, app) } : null
}

export async function appChanges(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  const site = siteOf(c, state.info, member)
  const found = await appOf(c, state)
  if (!found) return missing(c, site)
  const { offer, changes } = found
  if (!changes.some(change => change.notes)) return c.redirect(`/aplikasi/${offer.usecase}`)
  const path = historyPath(offer.usecase)
  return show(c, site, {
    title: `Yang baru di ${offer.title} | ${site.title}`,
    description: `Apa yang berubah di setiap versi ${offer.title}, dari yang terbaru.`,
    path,
    jsonLd: crumbs(c, ['Aplikasi', '/aplikasi'], [offer.title, `/aplikasi/${offer.usecase}`], ['Yang baru', path]),
  }, <Changes site={site} offer={offer} changes={changes} />)
}

export async function appPage(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  const site = siteOf(c, state.info, member)
  const found = await appOf(c, state)
  if (!found) return missing(c, site)
  const { app, offer, changes } = found
  const summary = (app.page.summary ?? brief(offer.description, 80))?.replace(/\.$/, '')
  const path = `/aplikasi/${offer.usecase}`
  const picture = app.screenshot_key ?? app.screenshots[0]?.key
  return show(c, site, {
    title: `${offer.title}${summary ? `: ${summary}` : ''} | ${site.title}`,
    description: app.page.tagline ?? brief(offer.description, 160) ?? `${offer.title}, dipasang di akun Cloudflare Anda sendiri.`,
    path,
    image: picture && mediaUrl(picture),
    jsonLd: crumbs(c, ['Aplikasi', '/aplikasi'], [offer.title, path]),
  }, <AppPage site={site} offer={offer} app={app} news={changes.find(change => change.notes)} />)
}

type Static = { title: string; description: string; /** Null: the page does not exist yet. */ content: (site: Site, state: PublicState) => Child | null }

/** The pages without an app, by path. One whose settings are not filled in answers 404 and is in no link or sitemap. */
export const STATIC_PAGES: Record<string, Static> = {
  '/kenapa-cloudflare': {
    title: 'Kenapa Cloudflare?',
    description: 'Kenapa aplikasi WebSIAP dipasang di akun Cloudflare milik Anda, apa untungnya, apa tanggung jawabnya, dan kapan WebSIAP tidak cocok.',
    content: (site, state) => <WhyCloudflare site={site} demos={state.apps.some(app => app.featured && app.page.demo_url !== null)} />,
  },
  '/data-anda': {
    title: 'Data Anda: di mana disimpan dan siapa yang bisa melihat',
    description: 'Di mana isi aplikasi Anda disimpan, apa yang dicatat WebSIAP, apa yang terbuka kalau WebSIAP bocor, dan cara mencabut izin atau menghapus semuanya.',
    content: (site, state) => {
      const shop = state.apps.find(app => app.usecase === 'shopkit')
      return <YourData site={site} shop={shop ? shop.title ?? 'Shopkit' : null} />
    },
  },
  '/panduan': {
    title: 'Panduan memasang dan merawat aplikasi',
    description: 'Langkah membuat akun Cloudflare, mengaktifkan alamat workers.dev, memasang aplikasi, membuat cadangan, memperbarui, dan yang perlu dilakukan kalau macet.',
    content: site => <Guide site={site} />,
  },
  '/biaya': {
    title: 'Biaya: apa yang gratis dan kapan bisa ditagih',
    description: 'Apa yang gratis di WebSIAP dan Cloudflare, berapa jatahnya, kapan Cloudflare bisa menagih, dan cara memantau pemakaian.',
    content: site => <Costs site={site} />,
  },
  '/tentang': {
    title: 'Tentang & Kontak',
    description: 'Siapa yang membuat WebSIAP dan cara menghubunginya.',
    content: site => site.info.owner && site.info.about ? <About site={site} owner={site.info.owner} story={site.info.about} /> : null,
  },
  '/privasi': {
    title: 'Privasi',
    description: 'Data pribadi yang disimpan WebSIAP, untuk apa, berapa lama, dan cara menghapusnya.',
    content: site => site.info.owner && site.info.privacy ? <Privacy site={site} owner={site.info.owner} privacy={site.info.privacy} /> : null,
  },
  '/ketentuan': {
    title: 'Ketentuan',
    description: 'Tanggung jawab WebSIAP dan tanggung jawab Anda, serta batas bantuan pemasangan.',
    content: site => site.info.owner && site.info.terms ? <Terms site={site} owner={site.info.owner} /> : null,
  },
}

export async function staticPage(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  const site = siteOf(c, state.info, member)
  const page = STATIC_PAGES[c.req.path]
  const content = page?.content(site, state)
  if (!page || !content) return missing(c, site)
  return show(c, site, { title: `${page.title} | ${site.title}`, description: page.description, path: c.req.path }, content)
}

/** `/akun-dihapus`: where "Hapus akun saya" ends. In no menu or sitemap; somebody still signed in deleted nothing. */
export async function accountDeleted(c: Context<Env>) {
  const [state, member] = await Promise.all([publicState(c), signedIn(c)])
  if (member) return c.redirect('/app')
  const site = siteOf(c, state.info, false)
  return show(c, site, { title: `Akun sudah dihapus | ${site.title}`, description: 'Akun WebSIAP sudah dihapus. Yang masih bisa Anda lakukan sendiri.' }, <Deleted withdrawn={c.req.query('izin')} />)
}

/** The path of every public page that exists now: the static ones and each app in the catalog. */
export async function publicPaths(c: Context<Env>): Promise<string[]> {
  const state = await publicState(c)
  const site = siteOf(c, state.info, false)
  const { releases } = await offersOf(c, state)
  return ['/', '/aplikasi', ...Object.entries(STATIC_PAGES).filter(([, page]) => page.content(site, state)).map(([path]) => path), ...releases.map(offer => `/aplikasi/${offer.usecase}`)]
}

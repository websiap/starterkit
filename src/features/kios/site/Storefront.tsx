import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { raw } from 'hono/html'
import { Link, ViteClient } from 'vite-ssr-components/hono'
import { BrandHead } from '@/features/brand/head'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'
import { blockShows } from '../blocks'
import type { ImageBlockData, LinkBlockData, Profile, Storefront, TextBlockData, VideoBlockData } from '../contract'
import { SOCIAL_KINDS, socialHref } from '../profile'
import { initialsOf, themeClass, themeStyle, type Theme } from '../theme'
import { SocialIcon } from './icons'

export const mediaUrl = (key: string) => `/media/${key}`
export const pagePath = (page: { slug: string; home: boolean }) => (page.home ? '/' : `/h/${page.slug}`)

type Meta = { title: string; description?: string; path: string; cacheControl: string; noindex?: boolean; theme: Theme }

/**
 * The document of every storefront page: its own small stylesheet (site/store.css), no app bundle, and the creator's
 * theme as CSS variables and a class on <html>. Write `<Link>` literally: vite-ssr-components finds it by scanning the
 * source.
 */
export async function storePage(c: Context<Env>, meta: Meta, body: Child) {
  const settings = c.get('publicSettings')
  const url = new URL(meta.path, c.req.url).toString()
  const description = (meta.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  c.header('Cache-Control', meta.cacheControl)
  const page = <html lang="id" class={themeClass(meta.theme)} style={themeStyle(meta.theme)}>
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{meta.title}</title>
      {description && <meta name="description" content={description} />}
      {meta.noindex && <meta name="robots" content="noindex" />}
      <meta property="og:title" content={meta.title} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:type" content="website" />
      <meta property="og:url" content={url} />
      <meta property="og:site_name" content={siteTitle(settings)} />
      <link rel="canonical" href={url} />
      <BrandHead settings={settings} />
      <ViteClient />
      <Link href="/src/features/kios/site/store.css" rel="stylesheet" />
    </head>
    <body>
      <main class="k-main">{body}</main>
    </body>
  </html>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

/** The name shown for the creator: the profile's, or the site's title until one is saved. */
export const creatorName = (profile: Profile, c: Context<Env>) => profile.name || siteTitle(c.get('publicSettings'))


/** The profile's social links (edited on /admin/tampilan). */
function Social({ profile }: { profile: Profile }) {
  if (!profile.social.length) return null
  return <ul class="k-social" aria-label="Media sosial">
    {profile.social.map((s) => <li><a href={socialHref(s)} target={s.kind === 'email' ? undefined : '_blank'} rel="noopener" aria-label={SOCIAL_KINDS[s.kind]} title={SOCIAL_KINDS[s.kind]}><SocialIcon kind={s.kind} /></a></li>)}
  </ul>
}

function Header({ profile, name }: { profile: Profile; name: string }) {
  return <>
    {profile.bannerKey && <img class="k-banner" src={mediaUrl(profile.bannerKey)} alt="" />}
    <header class="k-head">
      {profile.avatarKey
        ? <img class="k-avatar" src={mediaUrl(profile.avatarKey)} alt={name} width="88" height="88" />
        : <div class="k-avatar" aria-hidden="true">{initialsOf(name)}</div>}
      <h1>{name}</h1>
      {profile.about && <p class="k-about">{profile.about}</p>}
      <Social profile={profile} />
    </header>
  </>
}

const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ')

function Block({ block, profile }: { block: Storefront['blocks'][number]; profile: Profile }) {
  const effects = (base: string) => classes(base, block.highlight && 'k-highlight', block.wiggle && 'k-wiggle')
  switch (block.type) {
    case 'text': {
      const d = block.data as TextBlockData
      const style = [d.color && `color:${d.color}`, d.background && `background:${d.background}`].filter(Boolean).join(';')
      return <div class={effects('k-text')} style={style || undefined}>{raw(d.html)}</div>
    }
    case 'image': {
      const d = block.data as ImageBlockData
      const inner = <><img src={mediaUrl(d.imageKey)} alt={d.title} loading="lazy" />{d.title && <p>{d.title}</p>}</>
      return d.url ? <a class={effects('k-image')} href={d.url} target="_blank" rel="noopener">{inner}</a> : <div class={effects('k-image')}>{inner}</div>
    }
    case 'link': {
      const d = block.data as LinkBlockData
      const large = d.layout === 'besar' && d.thumbnailKey
      return <a class={effects(large ? 'k-button k-large' : 'k-button')} href={d.url} target="_blank" rel="noopener">
        {d.thumbnailKey && <img class={large ? 'k-cover' : 'k-thumb'} src={mediaUrl(d.thumbnailKey)} alt="" loading="lazy" />}
        <span>{d.title}</span>
      </a>
    }
    case 'video': {
      const d = block.data as VideoBlockData
      const src = d.provider === 'youtube' ? `https://www.youtube-nocookie.com/embed/${d.videoId}` : `https://www.tiktok.com/embed/v2/${d.videoId}`
      return <div class={effects(d.provider === 'tiktok' ? 'k-video k-tiktok' : 'k-video')}>
        <iframe src={src} title="Video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen />
      </div>
    }
    case 'social':
      return <Social profile={profile} />
    default:
      // Product blocks are rendered from phase 3.
      return null
  }
}

/** A storefront page: header, tabs (when more than one page shows), and the blocks showing now. */
export function StorefrontPage({ data, name, now }: { data: Storefront & { page: NonNullable<Storefront['page']> }; name: string; now: number }) {
  const blocks = data.blocks.filter((b) => blockShows({ visible: true, show_from: b.showFrom, show_until: b.showUntil }, now))
  const hasProducts = blocks.some((b) => b.type === 'product')
  return <>
    <Header profile={data.profile} name={name} />
    {data.pages.length > 1 && <nav class="k-tabs" aria-label="Halaman">
      {data.pages.map((p) => <a href={pagePath(p)} aria-current={p.slug === data.page.slug ? 'page' : undefined}>{p.title}</a>)}
    </nav>}
    {hasProducts && <div class="k-search" role="search"><label class="sr-only" for="k-search">Cari produk</label><input id="k-search" type="search" placeholder="Cari produk..." /></div>}
    <div class="k-blocks">
      {blocks.length ? blocks.map((b) => <Block block={b} profile={data.profile} />) : <p class="k-empty">Belum ada isi di halaman ini.</p>}
    </div>
    <p class="k-foot">dibuat dengan Kioslink</p>
  </>
}

export function NotFound({ data, name }: { data: Storefront; name: string }) {
  return <><Header profile={data.profile} name={name} /><div class="k-notfound"><h1>Halaman tidak ditemukan</h1><p>Halaman ini tidak ada atau sedang disembunyikan.</p><a href="/">Ke beranda</a></div></>
}

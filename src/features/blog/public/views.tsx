// The blog's public pages (docs/blog/SPEC.md §2), server-rendered with Hono JSX inside the public layout
// (src/project/public.tsx). Class names are the contract with src/project/blog.css; the presets restyle them.
import type { Child } from 'hono/jsx'
import { raw } from 'hono/html'
import type { PublicSettings } from '@/features/settings/contract'
import { PublicLayout } from '@/public/layout'
import { DEFAULT_TIME_ZONE, formatDate, MONTHS, monthOf } from '@/features/blog/contract'
import { renderMarkdown } from '@/features/blog/markdown'
import type { PublicList, PublicPost, PublicPostSummary, Topic } from '@/features/blog/server'
import type { PublicPage } from '@/features/blog/pages/server'

export const timeZoneOf = (settings: PublicSettings | undefined) => settings?.['blog.timeZone'] ?? DEFAULT_TIME_ZONE

function Meta({ post, settings }: { post: PublicPostSummary; settings: PublicSettings | undefined }) {
  return <p class="post-meta">
    <time datetime={post.published_at}>{formatDate(post.published_at, timeZoneOf(settings))}</time>
    {settings?.['blog.showReadingTime'] !== false && <span>{post.reading_minutes} menit baca</span>}
    {post.category_slug && <a href={`/kategori/${post.category_slug}`}>{post.category_name}</a>}
  </p>
}

function Card({ post, settings }: { post: PublicPostSummary; settings: PublicSettings | undefined }) {
  return <article class={post.cover_id ? 'post-card has-cover' : 'post-card'}>
    {post.cover_id && <a class="post-card-cover" href={`/p/${post.slug}`} tabindex={-1} aria-hidden="true"><img src={`/media/${post.cover_id}`} alt="" loading="lazy" decoding="async" /></a>}
    <div class="post-card-body">
      <h2 class="post-card-title"><a href={`/p/${post.slug}`}>{post.title}</a></h2>
      <Meta post={post} settings={settings} />
      {post.summary && <p class="post-card-summary">{post.summary}</p>}
    </div>
  </article>
}

function Pager({ list, path }: { list: PublicList; path: string }) {
  if (list.pages <= 1) return null
  const join = path.includes('?') ? '&' : '?'
  const href = (page: number) => (page === 1 ? path : `${path}${join}halaman=${page}`)
  return <nav class="pager" aria-label="Halaman">
    {list.page > 1 ? <a rel="prev" href={href(list.page - 1)}>← Lebih baru</a> : <span />}
    <span class="pager-status">Halaman {list.page} dari {list.pages}</span>
    {list.page < list.pages ? <a rel="next" href={href(list.page + 1)}>Lebih lama →</a> : <span />}
  </nav>
}

/** `/`, `/kategori/:slug`, `/tag/:slug`: a heading and a page of posts. */
export function ListPage({ heading, intro, kicker, list, path, settings, before, empty = 'Belum ada artikel.' }: {
  heading?: string; intro?: string; kicker?: string; list: PublicList; path: string; settings: PublicSettings | undefined; before?: Child; empty?: string
}) {
  return <PublicLayout>
    <main class="blog-main" id="isi">
      {heading && <header class="list-header">{kicker && <p class="kicker">{kicker}</p>}<h1>{heading}</h1>{intro && <p>{intro}</p>}</header>}
      {before}
      {list.items.length
        ? <div class="post-list">{list.items.map((post) => <Card post={post} settings={settings} />)}</div>
        : <p class="empty">{empty}</p>}
      <Pager list={list} path={path} />
    </main>
  </PublicLayout>
}

/** The search form, at `/cari` and in the sidebar layout. */
export function SearchForm({ query = '', id = 'cari-q' }: { query?: string; id?: string }) {
  return <form class="search-form" role="search" action="/cari" method="get">
    <label for={id} class="visually-hidden">Cari artikel</label>
    <input id={id} type="search" name="q" value={query} placeholder="Cari artikel…" maxlength={100} />
    <button type="submit">Cari</button>
  </form>
}

/** The author box (SPEC §4): hidden while `blog.authorName` is empty. */
export function AuthorBox({ settings }: { settings: PublicSettings | undefined }) {
  const name = settings?.['blog.authorName']
  if (!name) return null
  return <aside class="author-box" aria-label="Penulis">
    <p class="author-name">{name}</p>
    {settings?.['blog.authorBio'] && <p class="author-bio">{settings['blog.authorBio']}</p>}
  </aside>
}

/** `/p/:slug` and `/pratinjau/:id`. */
export function PostPage({ post, settings, preview, banner }: { post: PublicPost; settings: PublicSettings | undefined; preview?: boolean; banner?: Child }) {
  return <PublicLayout>
    <main class="blog-main" id="isi">
      {banner}
      <article class="post">
        <header class="post-header">
          <h1>{post.title}</h1>
          <Meta post={post} settings={settings} />
        </header>
        {post.cover_id && <figure class="post-cover"><img src={`/media/${post.cover_id}`} alt={post.cover_alt} decoding="async" /></figure>}
        <div class="prose">{raw(renderMarkdown(post.body))}</div>
        {post.tags.length > 0 && <ul class="post-tags" aria-label="Tag">{post.tags.map((tag) => <li><a href={`/tag/${tag.slug}`}>#{tag.name}</a></li>)}</ul>}
      </article>
      <AuthorBox settings={settings} />
      {!preview && (post.previous || post.next) && <nav class="post-nav" aria-label="Artikel lain">
        {post.next ? <a rel="next" href={`/p/${post.next.slug}`}><span>Artikel lebih baru</span>{post.next.title}</a> : <span />}
        {post.previous ? <a rel="prev" href={`/p/${post.previous.slug}`}><span>Artikel sebelumnya</span>{post.previous.title}</a> : <span />}
      </nav>}
    </main>
  </PublicLayout>
}

/** `/<slug>` and `/pratinjau/halaman/:id`: a static page, without dates or author. */
export function StaticPage({ page, banner }: { page: PublicPage; banner?: Child }) {
  return <PublicLayout>
    <main class="blog-main" id="isi">
      {banner}
      <article class="post static-page">
        <header class="post-header"><h1>{page.title}</h1></header>
        <div class="prose">{raw(renderMarkdown(page.body))}</div>
      </article>
    </main>
  </PublicLayout>
}

/** `/arsip`: every visible post, grouped by year and month in the blog's time zone. */
export function ArchivePage({ posts, settings }: { posts: Pick<PublicPostSummary, 'title' | 'slug' | 'published_at'>[]; settings: PublicSettings | undefined }) {
  const timeZone = timeZoneOf(settings)
  const groups: { key: string; label: string; posts: typeof posts }[] = []
  for (const post of posts) {
    const { year, month } = monthOf(post.published_at, timeZone)
    const key = `${year}-${month}`
    if (groups.at(-1)?.key !== key) groups.push({ key, label: `${MONTHS[month - 1]} ${year}`, posts: [] })
    groups.at(-1)!.posts.push(post)
  }
  return <PublicLayout>
    <main class="blog-main" id="isi">
      <header class="list-header"><h1>Arsip</h1><p>{posts.length} artikel</p></header>
      {groups.length ? groups.map((group) => <section class="archive-month">
        <h2>{group.label}</h2>
        <ul>{group.posts.map((post) => <li><time datetime={post.published_at}>{formatDate(post.published_at, timeZone)}</time> <a href={`/p/${post.slug}`}>{post.title}</a></li>)}</ul>
      </section>) : <p class="empty">Belum ada artikel.</p>}
    </main>
  </PublicLayout>
}

export type { Topic }

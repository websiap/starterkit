// Server-rendered pieces of the portal's help center and changelog (Hono JSX).
import { STATUS_LABELS, type ArticleSummary, type ChangelogEntry } from '../contract'
import { STATUS_CLASSES, longDate, portalPath } from './format'
import { Markdown } from './views'

/** The search box of the help center (a plain GET form: works without JavaScript). */
export const HelpSearch = ({ slug, q }: { slug: string; q: string }) =>
  <form method="get" action={portalPath(slug, '/bantuan')} role="search" class="mt-5 flex max-w-xl gap-2">
    <label class="sr-only" for="fb-help-q">Cari artikel</label>
    <input id="fb-help-q" type="search" name="q" value={q} placeholder="Cari artikel, misalnya: printer" class="h-11 min-w-0 flex-1 rounded-md border bg-background px-3" />
    <button class="h-11 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">Cari</button>
  </form>

export const ArticleLink = ({ slug, article, note }: { slug: string; article: Pick<ArticleSummary, 'slug' | 'title' | 'summary'>; note?: string }) =>
  <a href={portalPath(slug, `/bantuan/artikel/${article.slug}`)} class="block rounded-xl border bg-background px-4 py-3 hover:border-primary">
    <span class="font-semibold">{article.title}</span>
    {(note ?? article.summary) && <span class="mt-1 block text-sm text-muted-foreground">{note ?? article.summary}</span>}
  </a>

/** One changelog entry: version and date, title, body, and the posts it shipped. `link`: the title links to its page. */
export function ChangelogItem({ slug, entry, link, heading = 'h2' }: { slug: string; entry: ChangelogEntry; link: boolean; heading?: 'h1' | 'h2' }) {
  const Heading = heading
  return <article class="border-t py-6 first:border-t-0">
    <p class="text-sm text-muted-foreground">{[entry.version, entry.published_at ? longDate(entry.published_at) : ''].filter(Boolean).join(' · ')}</p>
    <Heading class={`mt-1 font-bold ${heading === 'h1' ? 'text-2xl' : 'text-xl'}`}>
      {link ? <a href={portalPath(slug, `/rilis/${entry.slug}`)} class="hover:underline">{entry.title}</a> : entry.title}
    </Heading>
    {entry.body && <div class="mt-3"><Markdown source={entry.body} /></div>}
    {entry.posts.length > 0 && <div class="mt-4 space-y-2">
      <p class="text-sm font-semibold">Yang dirilis dari masukan</p>
      {entry.posts.map(post => <a href={portalPath(slug, `/masukan/${post.slug}`)} class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3 hover:border-primary">
        <span class={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASSES[post.status]}`}>{STATUS_LABELS[post.status]}</span>
        <span class="font-medium">{post.title}</span>
        <span class="text-sm text-muted-foreground">{post.vote_count} orang meminta ini</span>
      </a>)}
    </div>}
  </article>
}

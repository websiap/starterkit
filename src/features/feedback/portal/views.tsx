// Server-rendered pieces of the portal (Hono JSX). The client entry finds the interactive ones by their data attributes.
import { raw } from 'hono/html'
import { STATUS_LABELS, type PostStatus, type PostSummary } from '../contract'
import { plainText, renderMarkdown } from '../markdown'
import { STATUS_CLASSES, ago, portalPath } from './format'

export const StatusBadge = ({ status }: { status: PostStatus }) =>
  <span class={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASSES[status]}`}>{STATUS_LABELS[status]}</span>

const UpIcon = () => <svg aria-hidden="true" viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6" /></svg>

/** A vote button; the client entry marks it pressed for a visitor who voted and toggles it. */
export const VoteButton = ({ post, large = false }: { post: { id: number; vote_count: number }; large?: boolean }) =>
  <button type="button" data-vote={post.id} aria-pressed="false" aria-label={`Dukung, ${post.vote_count} suara`}
    class={`flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border bg-background font-bold transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground ${large ? 'size-20 text-xl' : 'size-16 text-lg'}`}>
    <UpIcon /><span data-count>{post.vote_count}</span>
  </button>

export function PostRow({ slug, post, boardName, excerpt }: { slug: string; post: PostSummary; boardName?: string; excerpt?: string }) {
  return <article class="grid grid-cols-[64px_minmax(0,1fr)] gap-4 border-t py-4">
    <VoteButton post={post} />
    <div class="min-w-0">
      <a href={portalPath(slug, `/masukan/${post.slug}`)} class="text-base font-semibold hover:underline sm:text-lg">{post.title}</a>
      {excerpt && <p class="mt-1 line-clamp-2 text-sm text-muted-foreground">{excerpt}</p>}
      <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <StatusBadge status={post.status} />
        {post.pinned && <span class="font-medium text-foreground">Disematkan</span>}
        {boardName && <span>{boardName}</span>}
        <span>{post.comment_count} komentar</span>
        <span>{ago(post.created_at)}</span>
      </div>
    </div>
  </article>
}

/** Markdown of a post body as HTML (escaped by markdown-it, links checked). */
export const Markdown = ({ source }: { source: string }) => <div class="fb-prose">{raw(renderMarkdown(source))}</div>

export { plainText }

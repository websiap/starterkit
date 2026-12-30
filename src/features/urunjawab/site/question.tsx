// A question with its comments, answers, votes, and what the viewer may do (docs/urunjawab/SPEC.md, sections 4 to 9).
import { ACTION, EMPTY, ICON_ACTION, LINK, PROSE } from '../app/styles'
import { CLOSE_REASONS, questionPath, type CommentView, type PostView, type QuestionPage } from '../contract'
import { nf } from '../format'
import { renderMarkdown } from '../markdown'
import { Ago, Author, Avatar, Control, Icon, OUTLINE, PRIMARY, Tags, loginPath } from './parts'

type Of = { data: QuestionPage; next: string }

const VOTE = 'flex size-9 items-center justify-center rounded-full border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground'
function Votes({ post, data, next }: Of & { post: PostView }) {
  const button = (value: 1 | -1, icon: 'arrowUp' | 'arrowDown', label: string) => <Control signedIn={data.rights !== null} next={next} class={VOTE} label={label} pressed={post.my_vote === value}
    data={{ 'data-vote': value, 'data-post': post.id }}><Icon name={icon} /></Control>
  return <div class="flex shrink-0 flex-col items-center gap-1.5" data-votes={post.id}>
    {button(1, 'arrowUp', 'Beri suara naik')}
    <span class="text-lg font-semibold tabular-nums" data-score>{nf(post.vote_count)}<span class="sr-only"> suara</span></span>
    {button(-1, 'arrowDown', 'Beri suara turun')}
  </div>
}

function Actions({ post, data, next }: Of & { post: PostView }) {
  const { question, rights } = data
  const signedIn = rights !== null
  const act = (icon: Parameters<typeof Icon>[0]['name'], label: string, attributes: Record<string, string | number>) =>
    <Control signedIn={signedIn} next={next} data={attributes}><Icon name={icon} />{label}</Control>
  return <div class="-ml-2 flex flex-wrap">
    {post.can.edit && <a class={ACTION} href={`/tanya?sunting=${post.id}`} data-edit={post.id}><Icon name="pencil" />Sunting</a>}
    {post.can.remove && act('trash', 'Hapus', { 'data-remove': post.id })}
    {post.status === 'deleted' && !post.erased && rights?.moderate && act('undo', 'Pulihkan', { 'data-restore': post.id })}
    {post.kind === 'question' && rights?.close && post.status === 'published' && (question.closed_reason
      ? act('unlock', 'Buka lagi', { 'data-reopen': post.id }) : act('lock', 'Tutup', { 'data-close': post.id }))}
    {!post.mine && post.status === 'published' && act('flag', 'Laporkan', { 'data-report-post': post.id })}
    {post.can.history && <a class={ACTION} rel="nofollow" href={`/t/${post.id}/riwayat`}><Icon name="history" />Riwayat</a>}
  </div>
}
const Byline = ({ post, verb }: { post: PostView; verb: string }) => <div class="flex items-center gap-2 text-xs text-muted-foreground"><Avatar person={post.author} />
  <span><Author person={post.author} /><br />{verb} <Ago at={post.created_at} />{post.edited && ', disunting'}</span></div>

/** Plain text, with a link for each `@handle` that exists. */
function CommentText({ body, mentions }: { body: string; mentions: string[] }) {
  return <>{body.split(/((?<![\w@/.-])@[a-z0-9]+(?:-[a-z0-9]+)*)/).map((part, n) => n % 2 && mentions.includes(part.slice(1))
    ? <a class="text-primary hover:underline" href={`/u/${part.slice(1)}`}>{part}</a> : part)}</>
}
function Comments({ post, data, next }: Of & { post: PostView }) {
  const signedIn = data.rights !== null, open = post.status === 'published' && data.question.status === 'published'
  const item = (comment: CommentView) => <li id={`k-${comment.id}`} class="flex items-start gap-2 py-1.5 text-sm">
    <p class="min-w-0 flex-1 py-1 break-words whitespace-pre-line"><CommentText body={comment.body} mentions={data.mentions} /> <span class="text-xs text-muted-foreground"><Author person={comment.author} />, <Ago at={comment.created_at} /></span></p>
    {signedIn && (comment.mine || data.rights!.moderate
      ? <Control signedIn next={next} class={ICON_ACTION} label="Hapus komentar" data={{ 'data-remove-comment': comment.id }}><Icon name="x" /></Control>
      : <Control signedIn next={next} class={ICON_ACTION} label="Laporkan komentar" data={{ 'data-report-comment': comment.id }}><Icon name="flag" /></Control>)}
  </li>
  if (!open && !post.comments.length) return null
  return <div class="mt-3 border-t pt-1">
    {post.comments.length > 0 && <ul class="divide-y">{post.comments.map(item)}</ul>}
    {open && <>
      <Control signedIn={signedIn} next={next} class={`${ACTION} mt-1 -ml-2`} data={{ 'data-open-comment': post.id }}><Icon name="comment" />Tulis komentar</Control>
      {signedIn && <form class="mt-2 space-y-2" data-comment={post.id} hidden>
        <textarea name="body" rows={2} maxlength={600} aria-label="Komentar" placeholder="Minta penjelasan atau beri tambahan. Pakai @nama untuk menyebut seseorang."
          class="block w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm dark:bg-input/30" />
        <button class={`${OUTLINE} h-8 px-3`}>Kirim komentar</button>
      </form>}
    </>}
  </div>
}

function Notice({ post }: { post: PostView }) {
  if (post.status === 'pending') return <p class="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-sm">Menunggu ditinjau moderator. Baru kamu dan moderator yang bisa melihatnya.</p>
  if (post.status === 'rejected') return <p class="mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm"><b>Ditolak moderator.</b> {post.reject_reason} Sunting untuk mengirimnya lagi.</p>
  if (post.erased) return <p class="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">Dihapus permanen oleh <Author person={post.erased.by} />, <Ago at={post.erased.at} />. Hanya moderator yang bisa membuka halaman ini, untuk memeriksa jawaban yang masih tersimpan di bawahnya.</p>
  if (post.status === 'deleted') return <p class="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">Tulisan ini dihapus. Hanya moderator yang bisa melihatnya.</p>
  return null
}
const Body = ({ post }: { post: PostView }) => <div class={PROSE} dangerouslySetInnerHTML={{ __html: renderMarkdown(post.body) }} />

function Answer({ post, data, next }: Of & { post: PostView }) {
  const accepted = data.question.accepted_answer_id === post.id
  return <article id={`j-${post.id}`} class="flex scroll-mt-32 gap-3 py-6 sm:scroll-mt-20 sm:gap-5"><Votes post={post} data={data} next={next} /><div class="min-w-0 flex-1">
    <Notice post={post} />
    {accepted && <p class="mb-3 flex items-center gap-1.5 text-sm font-semibold text-success"><Icon name="accepted" />Jawaban yang diterima penanya</p>}
    <Body post={post} />
    {data.question.mine && post.status === 'published' && data.question.status === 'published' && <button type="button" class={`${OUTLINE} mt-4 h-8 px-3`} data-accept={post.id} data-accepted={accepted ? 'true' : 'false'}>
      <Icon name={accepted ? 'undo' : 'check'} />{accepted ? 'Batalkan diterima' : 'Terima jawaban ini'}</button>}
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3"><Actions post={post} data={data} next={next} /><Byline post={post} verb="menjawab" /></div>
    <Comments post={post} data={data} next={next} />
  </div></article>
}

/** Where the answer form goes, or why there is none. The form itself is the client entry's (`#uj-form`). */
function AnswerPlace({ data, next }: Of) {
  if (data.question.status !== 'published') return null
  if (data.question.closed_reason) return <p class={EMPTY}>Pertanyaan ini sudah ditutup.</p>
  if (!data.rights) return <div class={`${EMPTY} space-y-4`}><p>Tahu jawabannya? Masuk untuk ikut menjawab.</p><a class={PRIMARY} rel="nofollow" href={loginPath(next)}>Masuk untuk menjawab</a></div>
  if (data.own_answer) return <p class={EMPTY}>Kamu sudah menjawab pertanyaan ini. <a class={LINK} href={`/tanya?sunting=${data.own_answer}`} data-edit={data.own_answer}>Sunting jawabanmu yang ada.</a></p>
  return <div id="uj-form" />
}

export function QuestionBody({ data }: { data: QuestionPage }) {
  const { question, answers, page, pages } = data
  const next = questionPath(question)
  const pageLink = (n: number) => n === 1 ? `${next}#jawaban` : `${next}?halaman=${n}#jawaban`
  return <div class="mx-auto max-w-3xl">
    <article>
      <header class="space-y-3 border-b pb-5"><h1 class="text-2xl leading-tight font-semibold tracking-tight text-balance break-words">{question.title}</h1><div class="flex flex-wrap gap-1.5"><Tags tags={question.tags} /></div></header>
      {question.closed_reason && <p class="mt-5 rounded-lg bg-muted px-4 py-3 text-sm"><b>Ditutup: {CLOSE_REASONS[question.closed_reason].toLowerCase()}.</b> {question.duplicate_of
        ? <>Lihat <a class={LINK} href={questionPath(question.duplicate_of)}>{question.duplicate_of.title}</a></> : 'Pertanyaan ini tidak menerima jawaban baru.'}</p>}
      <div class="flex gap-3 py-6 sm:gap-5"><Votes post={question} data={data} next={next} /><div class="min-w-0 flex-1">
        <Notice post={question} />
        {!question.erased && <Body post={question} />}
        <div class="mt-4 flex flex-wrap items-center justify-between gap-3"><Actions post={question} data={data} next={next} /><Byline post={question} verb="bertanya" /></div>
        <Comments post={question} data={data} next={next} />
      </div></div>
    </article>
    <section id="jawaban" class="scroll-mt-32 border-t pt-6 sm:scroll-mt-20">
      <h2 class="text-lg font-semibold">{question.answer_count ? `${nf(question.answer_count)} jawaban` : 'Belum ada jawaban'}</h2>
      <div class="divide-y">{answers.map(post => <Answer post={post} data={data} next={next} />)}</div>
      {pages > 1 && <nav aria-label="Halaman jawaban" class="flex flex-wrap items-center gap-2 border-t py-5 text-sm">
        {page > 1 && <a class={OUTLINE} rel="prev" href={pageLink(page - 1)}>Sebelumnya</a>}
        <span class="text-muted-foreground">Halaman {page} dari {pages}</span>
        {page < pages && <a class={`${OUTLINE} ml-auto`} rel="next" href={pageLink(page + 1)}>Berikutnya</a>}
      </nav>}
    </section>
    <section class="mt-2 border-t pt-6"><AnswerPlace data={data} next={next} /></section>
  </div>
}

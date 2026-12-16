import type { PublishedNote } from '@/features/notes/server'
import { PublicLayout } from '@/public/layout'
import { LOCALE, t } from '@/locale'

const date = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })

/** Plain text only: Hono JSX escapes title and content; CSS keeps line breaks. */
export function NoteDetail({ note }: { note: PublishedNote }) {
  return <PublicLayout><main class="note-page">
    <p class="eyebrow">{t('CATATAN')}</p>
    <h1>{note.title}</h1>
    <p class="note-meta">{t('oleh {author}', { author: note.author })} · <time datetime={note.created_at}>{date.format(new Date(note.created_at))}</time></p>
    <div class="note-content">{note.content}</div>
  </main></PublicLayout>
}

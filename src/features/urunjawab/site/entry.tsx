/** @jsxImportSource react */
// The public pages' client entry, sent to signed-in people only: votes, comments, and the actions under a post. The
// server renders the page with everything the person may do; after a write the page loads again, except for a vote.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { Toaster } from '@/ui/components/sonner'
import { request } from '@/ui/shared'
import { takeFlash } from '../app/flash'
import { RESTORED, type EditablePost } from '../contract'
import { nf } from '../format'
import { act } from './act'
import { Dialogs, openDialog } from './dialogs'
import type { PageData } from './Document'
import { AnswerForm, AskPage, EditPage } from './forms'

const data = JSON.parse(document.getElementById('uj-data')!.textContent!) as PageData
const say = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')

async function vote(button: HTMLElement) {
  const post = button.dataset.post!
  const value = button.getAttribute('aria-pressed') === 'true' ? 0 : Number(button.dataset.vote)
  const result = await request<{ vote_count: number; my_vote: number }>(`/api/urunjawab/posts/${post}/vote`, 'PUT', { value })
  const box = document.querySelector(`[data-votes="${post}"]`)!
  box.querySelector('[data-score]')!.firstChild!.textContent = nf(result.vote_count)
  for (const other of box.querySelectorAll<HTMLElement>('[data-vote]')) other.setAttribute('aria-pressed', String(Number(other.dataset.vote) === result.my_vote))
}

const restored = ({ status }: { status: keyof typeof RESTORED }) => RESTORED[status]

/** What each `data-*` button does. One that throws shows its message. */
const ACTIONS: Record<string, (button: HTMLElement, id: number) => unknown> = {
  vote: button => vote(button),
  accept: (button, id) => button.dataset.accepted === 'true' ? act(`posts/${id}/accept`, 'DELETE', 'Tanda diterima dicabut.') : act(`posts/${id}/accept`, 'POST', 'Jawaban diterima.', {}),
  reopen: (_, id) => act(`questions/${id}/close`, 'DELETE', 'Pertanyaan dibuka lagi.'),
  restore: (_, id) => act(`mod/posts/${id}/restore`, 'POST', restored, {}),
  withdraw: (_, id) => openDialog({ kind: 'withdraw', id }),
  remove: (_, id) => openDialog({ kind: 'remove', id }),
  removeComment: (_, id) => openDialog({ kind: 'removeComment', id }),
  removeVersion: (_, id) => openDialog({ kind: 'removeVersion', id }),
  close: (_, id) => openDialog({ kind: 'close', id, title: data.page === 'question' ? data.title : '' }),
  reportPost: (_, id) => openDialog({ kind: 'report', target: { post_id: id } }),
  reportComment: (_, id) => openDialog({ kind: 'report', target: { comment_id: id } }),
  openComment(button, id) {
    const form = document.querySelector<HTMLFormElement>(`[data-comment="${id}"]`)!
    button.hidden = true
    form.hidden = false
    form.querySelector('textarea')!.focus()
  },
}
const SELECTOR = Object.keys(ACTIONS).map(name => `button[data-${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}]`).join()

document.addEventListener('click', async event => {
  const button = (event.target as Element).closest<HTMLButtonElement>(SELECTOR)
  const name = button && Object.keys(ACTIONS).find(key => key in button.dataset)
  if (!button || !name || button.disabled) return
  button.disabled = true
  try { await ACTIONS[name]!(button, Number(button.dataset[name])) } catch (error) { say(error) } finally { button.disabled = false }
})
// "Sunting" is a link to the edit page. A plain click edits in a sheet here; a new tab still gets the page.
let loading = false
document.addEventListener('click', async event => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-edit]')
  if (!link || data.page !== 'question' || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (loading) return
  loading = true
  try { openDialog({ kind: 'edit', post: await request<EditablePost>(`/api/urunjawab/posts/${link.dataset.edit}`), createTag: data.createTag }) } catch (error) { say(error) } finally { loading = false }
})
document.addEventListener('submit', async event => {
  const form = event.target as HTMLFormElement
  if (!form.dataset.comment) return
  event.preventDefault()
  const button = form.querySelector('button')!
  button.disabled = true
  try { await act(`posts/${form.dataset.comment}/comments`, 'POST', 'Komentar terkirim.', { body: new FormData(form).get('body') }) } catch (error) { say(error); button.disabled = false }
})

const layer = document.body.appendChild(document.createElement('div'))
createRoot(layer).render(<StrictMode><Dialogs onError={say} /><Toaster /></StrictMode>)
const message = takeFlash()
if (message) setTimeout(() => toast.success(message))

const place = document.getElementById('uj-form')
if (place) {
  const form = data.page === 'ask' ? <AskPage {...data} /> : data.page === 'edit' ? <EditPage {...data} />
    : data.page === 'question' && data.form ? <AnswerForm question={data.id} {...data.form} /> : null
  createRoot(place).render(<StrictMode>{form}</StrictMode>)
}

/** @jsxImportSource react */
// The portal's client entry. The server renders every page the same for everyone; this adds what depends on the
// visitor (their votes, their own posts and comments) and the actions: vote, comment, "Kirim masukan". The visitor's
// token is made on their first write, never on a page view.
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster, toast } from 'sonner'
import type { PostDetail } from '../contract'
import type { PortalData } from './Document'
import { PostPage } from './PostPage'
import { NewPostDialog } from './NewPostDialog'
import { VisitorError, storedToken, visitorApi } from './visitor-api'

const data = JSON.parse(document.getElementById('fb-data')?.textContent || '{}') as PortalData
const { product } = data

/** Tells the visitor why a write failed; "Masuk lewat aplikasi" when the product takes no guests. */
export function failed(error: unknown) {
  if (error instanceof VisitorError && error.code === 'guests-off') {
    toast.error(`Masuk lewat aplikasi ${product.name} dulu untuk ikut memberi masukan.`, product.ssoLoginUrl
      ? { action: { label: 'Masuk', onClick: () => { location.href = product.ssoLoginUrl } } } : undefined)
    return
  }
  toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')
}

// ---- Votes: plain buttons rendered by the server (`data-vote`) ----

function showVote(id: number, voted: boolean, count?: number) {
  for (const button of document.querySelectorAll<HTMLButtonElement>(`[data-vote="${id}"]`)) {
    button.setAttribute('aria-pressed', String(voted))
    if (count !== undefined) {
      button.querySelector('[data-count]')!.textContent = String(count)
      button.setAttribute('aria-label', `Dukung, ${count} suara`)
    }
  }
}

async function markVoted() {
  if (!storedToken(product.slug)) return
  const ids = [...new Set([...document.querySelectorAll<HTMLElement>('[data-vote]')].map(button => button.dataset.vote))]
  if (!ids.length) return
  try {
    for (const id of await visitorApi<number[]>(product.slug, `/votes?ids=${ids.join(',')}`)) showVote(id, true)
  } catch { /* the page still works without the marks */ }
}

document.addEventListener('click', async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-vote]')
  if (!button || button.disabled) return
  const id = Number(button.dataset.vote)
  button.disabled = true
  try {
    const result = await visitorApi<{ voted: boolean; vote_count: number }>(product.slug, `/posts/${id}/vote`, 'POST')
    showVote(id, result.voted, result.vote_count)
  } catch (error) { failed(error) } finally { button.disabled = false }
})

void markVoted()

// ---- "Apakah ini membantu?" on an article page ----

type HelpfulResult = { helpful: boolean; helpful_yes: number; helpful_no: number }

function showHelpful(helpful: boolean | null, counts?: { helpful_yes: number; helpful_no: number }) {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-helpful]')) {
    button.setAttribute('aria-pressed', String(helpful !== null && (button.dataset.helpful === 'yes') === helpful))
  }
  if (counts) {
    document.querySelector('[data-helpful-count="yes"]')!.textContent = String(counts.helpful_yes)
    document.querySelector('[data-helpful-count="no"]')!.textContent = String(counts.helpful_no)
  }
}

if (data.page === 'article' && data.articleId) {
  const path = `/articles/${data.articleId}`
  if (storedToken(product.slug)) {
    visitorApi<{ helpful: boolean | null }>(product.slug, path).then(article => showHelpful(article.helpful), () => { /* marks are optional */ })
  }
  document.getElementById('fb-helpful')?.addEventListener('click', async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-helpful]')
    if (!button || button.disabled) return
    const buttons = document.querySelectorAll<HTMLButtonElement>('[data-helpful]')
    buttons.forEach(item => { item.disabled = true })
    try {
      const result = await visitorApi<HelpfulResult>(product.slug, `${path}/helpful`, 'POST', { helpful: button.dataset.helpful === 'yes' })
      showHelpful(result.helpful, result)
      document.querySelector('[data-helpful-note]')!.textContent = result.helpful ? 'Terima kasih atas jawabanmu.' : 'Terima kasih. Kami akan memperbaiki artikel ini.'
    } catch (error) { failed(error) } finally { buttons.forEach(item => { item.disabled = false }) }
  })
}

// ---- React parts ----

function NewPost() {
  const [open, setOpen] = useState(false)
  // Opened by every "Kirim masukan" button the server rendered.
  useEffect(() => {
    const listener = (event: MouseEvent) => { if ((event.target as Element).closest('[data-new-post]')) setOpen(true) }
    document.addEventListener('click', listener)
    return () => document.removeEventListener('click', listener)
  }, [])
  return <NewPostDialog open={open} onOpenChange={setOpen} data={data} onError={failed} />
}

const layer = document.body.appendChild(document.createElement('div'))
createRoot(layer).render(<><NewPost /><Toaster position="top-center" richColors /></>)

if (data.page === 'post' && data.post) {
  const post = data.post as PostDetail
  const comments = document.getElementById('fb-comments')
  const actions = document.getElementById('fb-post-actions')
  if (comments && actions) {
    createRoot(comments).render(<PostPage slug={product.slug} initial={post} actions={actions} onError={failed} />)
  }
}

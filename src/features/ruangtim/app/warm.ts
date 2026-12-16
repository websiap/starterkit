import { queryClient } from '@/ui/shared'
import type * as CardSheetModule from './card/CardSheet'
import { CONVERSATIONS, HOME, docsKey, postsKey, summaryKey } from './comm'
import { boardKey, cardKey, commentsKey, roomKey } from './tasks'
import { isDown } from './offline'
import { NAVIGATION_STALE_TIME, recordPreparation, recordVisit, shouldPrepare } from './navigation'

let sheetModule: Promise<typeof CardSheetModule> | undefined
export const loadCardSheet = () => sheetModule ??= import('./card/CardSheet').catch(error => { sheetModule = undefined; throw error })

function prepare(key: string, visit: boolean) {
  if (visit) recordVisit(key)
  const query = queryClient.getQueryCache().find({ queryKey: [key], exact: true })
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (!shouldPrepare({ online: navigator.onLine && !isDown(), saveData: !visit && !!connection?.saveData,
    fetching: query?.state.fetchStatus === 'fetching', fresh: !!query && !query.isStaleByTime(NAVIGATION_STALE_TIME) })) return
  if (!visit) recordPreparation(key)
  void queryClient.prefetchQuery({ queryKey: [key], staleTime: NAVIGATION_STALE_TIME, meta: { navigationPreview: !visit } })
}

/** Explicit opens start data and the editor chunk together; intent never marks a card seen. */
export function warmCard(id: number, visit = false) {
  if (!visit && (!navigator.onLine || isDown() || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)) return
  void loadCardSheet().catch(() => {})
  prepare(cardKey(id), visit)
  prepare(commentsKey(id), visit)
}

/** A deliberately small allowlist: no read receipts, message paging or bulk reads. */
export function warmHref(href: string, visit = false) {
  const url = new URL(href, window.location.href)
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/app')) return
  const room = /^\/app\/ruang\/(\d+)(?:\/(tugas|pengumuman|dokumen))?\/?$/.exec(url.pathname)
  if (room) {
    const id = Number(room[1])
    prepare(roomKey(id), visit)
    if (room[2] === 'tugas') prepare(boardKey(id), visit)
    else if (room[2] === 'pengumuman') prepare(postsKey(id), visit)
    else if (room[2] === 'dokumen') prepare(docsKey(id, null), visit)
    else prepare(summaryKey(id), visit)
  } else if (url.pathname === '/app' || url.pathname === '/app/') prepare(HOME, visit)
  else if (url.pathname === '/app/pesan') prepare(CONVERSATIONS, visit)
  const cardId = Number(url.searchParams.get('kartu'))
  if (cardId > 0 && Number.isSafeInteger(cardId)) warmCard(cardId, visit)
}

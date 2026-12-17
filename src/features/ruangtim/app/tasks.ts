// Server data for rooms and tasks: query keys (the URL, as the starter's default query function expects), hooks, and
// a wrapper that turns a failed write into a toast.
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { pendingEdits } from './pending'
import { projectBoard, projectDetail, projectWork, type Edit, type Fields, type ItemFields } from './task-edits'
import { cachedMe } from './me'
import { fromWrite } from './refresh'
import { undoToast } from './feedback'
import { NAVIGATION_STALE_TIME } from './navigation'
import { toast } from 'sonner'
import { queryClient } from '@/ui/shared'
import { refresh, write } from './write'
import type { CompanyRole } from '../access'
import type { Room } from '../contract'
import type { ArchivedCard, ArchivedList, Board, CardDetail, CardSummary, Comment, FileTarget, Label, MyWork } from '../contract-tasks'

export const roomKey = (id: number) => `/api/ruangtim/rooms/${id}`
export const boardKey = (id: number) => `/api/ruangtim/rooms/${id}/board`
export const cardKey = (id: number) => `/api/ruangtim/cards/${id}`
export const commentsKey = (id: number) => `/api/ruangtim/cards/${id}/comments`
export const PEOPLE = '/api/ruangtim/people'
export const MY_WORK = '/api/ruangtim/tugas-saya'
export const fileUrl = (id: number, download = false) => `/api/ruangtim/files/${id}${download ? '?unduh=1' : ''}`

export type Colleague = { id: number; fullName: string; role: CompanyRole }

const edits = pendingEdits<Edit>()
const undoByCard = new Map<number, string | number>()
export function clearTaskEdits() {
  edits.clear()
  for (const id of undoByCard.values()) toast.dismiss(id)
  undoByCard.clear()
}

export const useRoom = (id: number) => useQuery<Room>({ queryKey: [roomKey(id)], enabled: id > 0, staleTime: NAVIGATION_STALE_TIME })
export const useComments = (id: number | null) => useQuery<Comment[]>({ queryKey: [commentsKey(id ?? 0)], enabled: !!id, staleTime: NAVIGATION_STALE_TIME })
export const usePeople = () => useQuery<Colleague[]>({ queryKey: [PEOPLE], staleTime: 60_000 })

function projectedDetail(id: number, changes: Edit[]) {
  const detail = queryClient.getQueryData<CardDetail>([cardKey(id)])
  return detail && changes.reduce(projectDetail, detail)
}

export function useBoard(id: number) {
  const pending = edits.useEdits()
  const select = useMemo(() => (board: Board) => pending.reduce((current, edit) => edit.card.roomId === id
    ? projectBoard(current, edit, edit.kind === 'item' ? projectedDetail(edit.card.id, pending) : undefined) : current, board), [id, pending])
  return useQuery<Board>({ queryKey: [boardKey(id)], enabled: id > 0, staleTime: NAVIGATION_STALE_TIME, select })
}

export function useCard(id: number | null) {
  const pending = edits.useEdits()
  const select = useMemo(() => (card: CardDetail) => pending.reduce(projectDetail, card), [pending])
  const query = useQuery<CardDetail>({ queryKey: [cardKey(id ?? 0)], enabled: !!id, staleTime: NAVIGATION_STALE_TIME, select })
  return { data: query.data, error: query.error, saving: pending.some(edit => edit.card.id === id) }
}

export function useMyWork() {
  const pending = edits.useEdits()
  const select = useMemo(() => (work: MyWork) => {
    const me = cachedMe()
    if (!me) return work
    return pending.reduce((current, edit) => {
      const detail = projectedDetail(edit.card.id, pending)
      const board = queryClient.getQueryData<Board>([boardKey(edit.card.roomId)])
      return projectWork(current, edit, me.id, board && !detail ? projectBoard(board, edit) : board, detail)
    }, work)
  }, [pending])
  return useQuery<MyWork>({ queryKey: [MY_WORK], select })
}

export function useArchive(roomId: number, kind: 'cards' | 'lists', q: string, open: boolean) {
  const pending = edits.useEdits()
  return useQuery<(ArchivedCard | ArchivedList)[]>({
    queryKey: [`${roomKey(roomId)}/archive?type=${kind}&q=${encodeURIComponent(q.trim())}`], enabled: open,
    select: rows => kind === 'lists' ? rows : pending.reduce((current, edit) => {
      if (edit.kind !== 'archive' || edit.card.roomId !== roomId) return current
      const next = current.filter(row => row.id !== edit.card.id)
      const { id, name, listId } = edit.card
      if (edit.archived && name.toLowerCase().includes(q.trim().toLowerCase())) {
        const list = queryClient.getQueryData<Board>([boardKey(roomId)])?.lists.find(row => row.id === listId)
        next.unshift({ id, name, archivedAt: edit.at, listName: list?.name ?? '' })
      }
      return next
    }, rows),
  })
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.'

/** Runs a write; a failure becomes an error toast and the answer `null`. `success` shows a toast when it works. */
export async function act<T>(path: string, method: string, body?: unknown, success?: string): Promise<T | null> {
  try {
    const result = await write<T>(path, method, body)
    if (success) toast.success(success)
    return result
  } catch (error) {
    toast.error(messageOf(error))
    return null
  }
}

/** Creates a label and puts it in the cached board, so its chip does not wait for the board to be read again. */
export async function createLabel(roomId: number, input: Pick<Label, 'name' | 'color'>): Promise<Label | null> {
  const label = await act<Label>(`${roomKey(roomId)}/labels`, 'POST', input)
  if (!label) return null
  const queryKey = [boardKey(roomId)]
  if (queryClient.getQueryData(queryKey)) void queryClient.cancelQueries({ queryKey, exact: true })
  queryClient.setQueryData<Board>(queryKey, board => board && !board.labels.some(row => row.id === label.id)
    ? { ...board, labels: [...board.labels, label].sort((a, b) => a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1) } : board)
  return label
}

// Commit only the accepted fields before removing their overlay. Cancel reads started before the acknowledgement;
// the refresh queue will fetch server ordering and permissions. Manual cache updates never enter IndexedDB.
function accepted(edit: Edit) {
  const { id, roomId } = edit.card
  for (const url of [cardKey(id), boardKey(roomId), MY_WORK]) {
    if (queryClient.getQueryData([url])) void queryClient.cancelQueries({ queryKey: [url], exact: true })
  }
  const detail = queryClient.setQueryData<CardDetail>([cardKey(id)], current => current && projectDetail(current, edit))
  const board = queryClient.setQueryData<Board>([boardKey(roomId)], current => current && projectBoard(current, edit, detail))
  const me = cachedMe()
  if (me) queryClient.setQueryData<MyWork>([MY_WORK], current => current && projectWork(current, edit, me.id, board, detail))
}

type Receipt = { updatedAt: number; fromListId?: number; fromIndex?: number }
function submit(edit: Edit, inverseOf?: Promise<Receipt | null>): Promise<Receipt | null> {
  const { id, roomId } = edit.card
  const field = edit.kind === 'move' || edit.kind === 'archive' ? 'placement' : Object.keys(edit.fields)[0]
  const path = edit.kind === 'item' ? `/api/ruangtim/checklist-items/${edit.id}` : cardKey(id) + (edit.kind === 'move' ? '/move' : '')
  const key = `${edit.kind === 'item' ? path : cardKey(id)}:${field}`
  const last = undoByCard.get(id)
  if (last !== undefined) { toast.dismiss(last); undoByCard.delete(id) }
  const owner = cachedMe()?.id
  const result = edits.run(key, edit, async () => {
    const original = inverseOf && await inverseOf
    if (original === null || !owner || cachedMe()?.id !== owner) return null
    let body
    if (edit.kind === 'move') body = { roomId, listId: original?.fromListId ?? edit.list.id, index: original?.fromIndex ?? edit.index, ifUpdatedAt: original?.updatedAt }
    else if (edit.kind === 'archive') body = { archived: edit.archived, ifUpdatedAt: original?.updatedAt }
    else {
      if ('labels' in edit.fields) body = { labelIds: edit.fields.labels }
      else if ('members' in edit.fields) body = { memberIds: edit.fields.members }
      else body = edit.fields
    }
    try {
      return await write<Receipt>(path, edit.kind === 'move' ? 'POST' : 'PATCH', body)
    } catch (error) {
      if (owner === cachedMe()?.id) {
        refresh.enqueue(fromWrite(queryClient, path, body))
        toast.error(messageOf(error))
      }
      return null
    }
  }, receipt => { if (receipt) accepted(edit) })
  return result
}

export function changeFields(card: CardSummary, fields: Fields) {
  if (card.secret && fields.members) return act(cardKey(card.id), 'PATCH', { memberIds: fields.members })
  return submit({ kind: 'fields', card, fields })
}

export function changeItem(card: CardDetail, id: number, fields: ItemFields) {
  if (card.secret && fields.members) return act(`/api/ruangtim/checklist-items/${id}`, 'PATCH', { memberIds: fields.members })
  return submit({ kind: 'item', card, id, fields })
}

function reversible(edit: Edit, inverse: Edit, message: string) {
  const result = submit(edit)
  const id = edit.card.id
  const clear = () => { if (undoByCard.get(id) === toastId) undoByCard.delete(id) }
  const toastId = undoToast(message, async () => {
    if (undoByCard.get(id) !== toastId) return
    clear()
    await submit(inverse, result)
  }, clear)
  undoByCard.set(id, toastId)
  void result.then(receipt => { if (!receipt) { clear(); toast.dismiss(toastId) } })
}

export function moveCard(board: Board, cardId: number, listId: number, index: number | null) {
  const card = board.cards.find(c => c.id === cardId)
  const list = board.lists.find(l => l.id === listId)
  const from = board.lists.find(l => l.id === card?.listId)
  if (!card || !list || !from) return
  const edit: Edit = { kind: 'move', card, list, index }
  if (from.id === list.id) return void submit(edit)
  const before = board.cards.filter(c => c.listId === from.id).indexOf(card)
  reversible(edit, { ...edit, list: from, index: before }, `Memindahkan "${card.name}" ke ${list.name}.`)
}

export function archiveCard(card: CardDetail, archived: boolean) {
  const edit: Edit = { kind: 'archive', card, archived, at: Date.now() }
  reversible(edit, { ...edit, archived: !archived }, `${archived ? 'Mengarsipkan' : 'Memulihkan'} "${card.name}".`)
}

/** A multipart upload to a card or a checklist item; answers whether it worked (errors become toasts). */
export async function uploadFile(file: File, targetType: FileTarget, targetId: number): Promise<boolean> {
  const form = new FormData()
  form.set('file', file)
  form.set('targetType', targetType)
  form.set('targetId', String(targetId))
  return !!await act('/api/ruangtim/files', 'POST', form)
}

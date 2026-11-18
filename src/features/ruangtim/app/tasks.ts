// Server data for rooms and tasks: query keys (the URL, as the starter's default query function expects), hooks, and
// a wrapper that turns a failed write into a toast. `request` refetches every mounted query after a write.
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { queryClient, request } from '@/ui/shared'
import type { CompanyRole } from '../access'
import type { Room } from '../contract'
import type { Board, CardDetail, Comment, MyWork } from '../contract-tasks'

export const roomKey = (id: number) => `/api/ruangtim/rooms/${id}`
export const boardKey = (id: number) => `/api/ruangtim/rooms/${id}/board`
export const cardKey = (id: number) => `/api/ruangtim/cards/${id}`
export const commentsKey = (id: number) => `/api/ruangtim/cards/${id}/comments`
export const PEOPLE = '/api/ruangtim/people'
export const MY_WORK = '/api/ruangtim/tugas-saya'
export const fileUrl = (id: number, download = false) => `/api/ruangtim/files/${id}${download ? '?unduh=1' : ''}`

export type Colleague = { id: number; fullName: string; role: CompanyRole }

export const useRoom = (id: number) => useQuery<Room>({ queryKey: [roomKey(id)], enabled: id > 0 })
export const useBoard = (id: number) => useQuery<Board>({ queryKey: [boardKey(id)], enabled: id > 0 })
export const useCard = (id: number | null) => useQuery<CardDetail>({ queryKey: [cardKey(id ?? 0)], enabled: !!id })
export const useComments = (id: number | null) => useQuery<Comment[]>({ queryKey: [commentsKey(id ?? 0)], enabled: !!id })
export const usePeople = () => useQuery<Colleague[]>({ queryKey: [PEOPLE], staleTime: 60_000 })
export const useMyWork = () => useQuery<MyWork>({ queryKey: [MY_WORK] })

const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.'

/** Runs a write; a failure becomes an error toast and the answer `null`. `success` shows a toast when it works. */
export async function act<T>(path: string, method: string, body?: unknown, success?: string): Promise<T | null> {
  try {
    const result = await request<T>(path, method, body)
    if (success) toast.success(success)
    return result
  } catch (error) {
    toast.error(messageOf(error))
    return null
  }
}

/** Puts `update(board)` in the cache at once (drag and drop), before the write's refetch arrives. */
export function patchBoard(roomId: number, update: (board: Board) => Board) {
  queryClient.setQueryData<Board>([boardKey(roomId)], board => (board ? update(board) : board))
}

/** A multipart upload to a card or a checklist item; answers whether it worked (errors become toasts). */
export async function uploadFile(file: File, targetType: 'card' | 'checklist_item', targetId: number): Promise<boolean> {
  const form = new FormData()
  form.set('file', file)
  form.set('targetType', targetType)
  form.set('targetId', String(targetId))
  const response = await fetch('/api/ruangtim/files', { method: 'POST', body: form })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    toast.error(body.error ?? 'Gagal mengunggah berkas.')
    return false
  }
  void queryClient.invalidateQueries()
  return true
}

// Server data for chats, announcements, documents, notifications, and Beranda: query keys (the URL) and hooks. The
// live socket and local writes share the same refresh queue.
import { useQuery } from '@tanstack/react-query'
import { write } from './write'
import { queryClient } from '@/ui/shared'
import { toast } from 'sonner'
import { pendingEdits } from './pending'
import { NAVIGATION_STALE_TIME } from './navigation'
import type { Comment } from '../contract-tasks'
import type { ConversationSummary, DocDetail, FolderPage, HomeFeed, MessagePage, NotificationPage, PostDetail, PostSummary, RoomOverview } from '../contract-comm'

export const CONVERSATIONS = '/api/ruangtim/conversations'
export const messagesKey = (id: number) => `/api/ruangtim/conversations/${id}/messages`
export const postsKey = (roomId: number, archived = false) => `/api/ruangtim/rooms/${roomId}/posts${archived ? '?archived=1' : ''}`
export const postKey = (id: number) => `/api/ruangtim/posts/${id}`
export const docsKey = (roomId: number, folderId: number | null, archived = false) =>
  `/api/ruangtim/rooms/${roomId}/docs${folderId || archived ? '?' : ''}${[folderId ? `folder=${folderId}` : '', archived ? 'archived=1' : ''].filter(Boolean).join('&')}`
export const docKey = (id: number) => `/api/ruangtim/docs/${id}`
export const summaryKey = (roomId: number) => `/api/ruangtim/rooms/${roomId}/summary`
export const NOTIFICATIONS = '/api/ruangtim/notifications'
export const HOME = '/api/ruangtim/home'

export const useConversations = () => useQuery<ConversationSummary[]>({ queryKey: [CONVERSATIONS], staleTime: 15_000 })
export const useMessages = (id: number) => useQuery<MessagePage>({ queryKey: [messagesKey(id)], enabled: id > 0, staleTime: NAVIGATION_STALE_TIME })
export const usePosts = (roomId: number, archived = false) => useQuery<PostSummary[]>({ queryKey: [postsKey(roomId, archived)], staleTime: NAVIGATION_STALE_TIME })
export const usePost = (id: number) => useQuery<PostDetail>({ queryKey: [postKey(id)], enabled: id > 0 })
export const useFolder = (roomId: number, folderId: number | null, archived = false) => useQuery<FolderPage>({ queryKey: [docsKey(roomId, folderId, archived)], staleTime: NAVIGATION_STALE_TIME })
export const useDoc = (id: number) => useQuery<DocDetail>({ queryKey: [docKey(id)], enabled: id > 0 })
export const useOverview = (roomId: number) => useQuery<RoomOverview>({ queryKey: [summaryKey(roomId)], staleTime: NAVIGATION_STALE_TIME })
type Read = { id: number } | { through: number }
export const reads = pendingEdits<Read>()
const unreadKey = `${NOTIFICATIONS}?unread=1`
function mark(page: NotificationPage, read: Read, only: boolean) {
  const items = page.items.map(item => !item.read && ('id' in read ? item.id === read.id : item.id <= read.through) ? { ...item, read: true } : item)
  const unread = 'id' in read ? Math.max(0, page.unread - Number(page.items.some(n => n.id === read.id && !n.read))) : items.filter(n => !n.read).length
  return { ...page, unread, items: only ? items.filter(n => !n.read) : items }
}
export function markRead(read: Read) {
  void reads.run('read', read, () => write(`${NOTIFICATIONS}/read`, 'POST', 'id' in read ? { ids: [read.id] } : { all: true, through: read.through }), () => {
    for (const key of [NOTIFICATIONS, unreadKey]) queryClient.setQueryData<NotificationPage>([key], page => page && mark(page, read, key === unreadKey))
  }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menandai notifikasi.'))
}
export function useNotifications(unreadOnly = false) {
  const pending = reads.useEdits()
  return useQuery<NotificationPage>({ queryKey: [unreadOnly ? unreadKey : NOTIFICATIONS], staleTime: 15_000,
    select: page => pending.reduce<NotificationPage>((current, read) => mark(current, read, unreadOnly), page) })
}
/** Comments of an item from its comments route. */
export const useCommentsOf = (path: string) => useQuery<Comment[]>({ queryKey: [path] })
export const useHome = () => useQuery<HomeFeed>({ queryKey: [HOME], staleTime: NAVIGATION_STALE_TIME })

/** Unread direct messages (Pesan's badge), the rooms whose chat has unread messages, and those with unread announcements. */
export function useUnread() {
  const { data: chats = [] } = useConversations()
  const { data: home } = useHome()
  return {
    direct: chats.filter(chat => chat.kind === 'direct').reduce((sum, chat) => sum + chat.unread, 0),
    rooms: new Set(chats.filter(chat => chat.kind === 'room' && chat.unread > 0).map(chat => chat.roomId!)),
    posts: new Set(home?.posts.map(post => post.roomId) ?? []),
  }
}

/** Automatic read marks are best effort, including while the socket is down. */
export function quietPost(path: string, body: unknown = {}) {
  void write(path, 'POST', body).catch(() => {})
}


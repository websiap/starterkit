// Server data for chats, announcements, documents, notifications, and Beranda: query keys (the URL) and hooks. The
// live socket (live.ts) invalidates them by prefix.
import { useQuery } from '@tanstack/react-query'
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
export const useMessages = (id: number) => useQuery<MessagePage>({ queryKey: [messagesKey(id)], enabled: id > 0 })
export const usePosts = (roomId: number, archived = false) => useQuery<PostSummary[]>({ queryKey: [postsKey(roomId, archived)] })
export const usePost = (id: number) => useQuery<PostDetail>({ queryKey: [postKey(id)], enabled: id > 0 })
export const useFolder = (roomId: number, folderId: number | null, archived = false) => useQuery<FolderPage>({ queryKey: [docsKey(roomId, folderId, archived)] })
export const useDoc = (id: number) => useQuery<DocDetail>({ queryKey: [docKey(id)], enabled: id > 0 })
export const useOverview = (roomId: number) => useQuery<RoomOverview>({ queryKey: [summaryKey(roomId)] })
export const useNotifications = (unreadOnly = false) => useQuery<NotificationPage>({ queryKey: [`${NOTIFICATIONS}${unreadOnly ? '?unread=1' : ''}`], staleTime: 15_000 })
/** Comments of an item from its comments route. */
export const useCommentsOf = (path: string) => useQuery<Comment[]>({ queryKey: [path] })
export const useHome = () => useQuery<HomeFeed>({ queryKey: [HOME] })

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

/** A write that refreshes nothing by itself (read marks): the socket tells the pages that care. */
export function quietPost(path: string, body: unknown = {}) {
  void fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
}

/** A multipart upload of a chat file or voice note. Answers the error message, or null. */
export async function sendChatFile(conversationId: number, file: File, fields: { text?: string; replyToId?: number | null; voice?: boolean } = {}): Promise<string | null> {
  const form = new FormData()
  form.set('file', file)
  if (fields.text) form.set('text', fields.text)
  if (fields.replyToId) form.set('replyToId', String(fields.replyToId))
  if (fields.voice) form.set('voice', '1')
  const response = await fetch(`/api/ruangtim/conversations/${conversationId}/files`, { method: 'POST', body: form })
  if (response.ok) return null
  const body = await response.json().catch(() => ({})) as { error?: string }
  return body.error ?? 'Gagal mengirim berkas.'
}

import { commentRoutes } from '../../../../../comment-routes'

/** An event's comments, per occurrence (`?at=<start>` for a repeating event): GET, POST `{ content, parentId? }`. */
export const { GET, POST } = commentRoutes('event', 'Jadwal tidak ditemukan.')

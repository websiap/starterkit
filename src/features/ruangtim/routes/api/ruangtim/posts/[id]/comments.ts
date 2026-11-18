import { commentRoutes } from '../../../../../comment-routes'

/** An announcement's comments: GET (with replies), POST `{ content, parentId? }`. */
export const { GET, POST } = commentRoutes('post', 'Pengumuman tidak ditemukan.')

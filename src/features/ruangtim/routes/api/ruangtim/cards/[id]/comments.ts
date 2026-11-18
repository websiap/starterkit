import { commentRoutes } from '../../../../../comment-routes'

/** A card's comments: GET (with replies), POST `{ content, parentId? }`. */
export const { GET, POST } = commentRoutes('card', 'Tugas tidak ditemukan.')

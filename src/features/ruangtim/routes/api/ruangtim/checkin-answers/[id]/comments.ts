import { commentRoutes } from '../../../../../comment-routes'

/** An answer's comments: GET (with replies), POST `{ content, parentId? }`. */
export const { GET, POST } = commentRoutes('checkin_answer', 'Jawaban tidak ditemukan.')

import { commentRoutes } from '../../../../../comment-routes'

/** A document's comments: GET (with replies), POST `{ content, parentId? }`. */
export const { GET, POST } = commentRoutes('doc', 'Dokumen tidak ditemukan.')

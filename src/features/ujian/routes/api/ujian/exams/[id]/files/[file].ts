import { serveFile } from '@/features/ujian/file-store'
import { route } from '@/features/ujian/http'

export const GET = route(async ({ c, db, user, id, param }) => serveFile(c, await db.ujianExamFile(user, id, param('file'))))

import { serveFile } from '@/features/ujian/file-store'
import { open } from '@/features/ujian/http'

export const access = 'public'
export const GET = open(async ({ c, db, caller, id, param }) => serveFile(c, await db.ujianAttemptFile(id, caller, param('file'))))

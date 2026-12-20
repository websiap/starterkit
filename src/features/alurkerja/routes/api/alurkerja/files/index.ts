import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { FILE_UPLOAD_LIMIT, handleFileUpload } from '@/features/alurkerja/uploads'

export const upload = FILE_UPLOAD_LIMIT

export const POST: Handler<Env> = (c) => handleFileUpload(c)

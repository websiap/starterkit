import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { fileUpload, storeUpload } from '../../../../uploads'

/** Multipart: `file`, `targetType` (`card` | `checklist_item`), `targetId`. The size limit is the Berkas setting. */
export const upload = fileUpload

export const POST: Handler<Env> = c => storeUpload(c)

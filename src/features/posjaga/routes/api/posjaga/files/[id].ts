import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { MAX_AUDIO_BYTES } from '@/features/posjaga/contract'
import { serve, upload as store } from '@/features/posjaga/files'
import { idParam, missing } from '@/features/posjaga/http'

/** The largest file plus the form around it; each kind has its own limit. */
export const upload = { maxSize: MAX_AUDIO_BYTES + 64 * 1024 }

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return (id && await serve(c, id)) || missing(c)
}
export const PUT: Handler<Env> = (c) => {
  const id = idParam(c)
  return id ? store(c, id) : missing(c)
}

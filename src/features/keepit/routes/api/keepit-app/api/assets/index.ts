import type { Handler } from 'hono'
import { database } from '@/server/db'
import { isBusy } from '@/server/lock'
import type { Env } from '@/server/types'
import { objectKey } from '../../../../../assets'
import { FILE_NAME_MAX, UPLOAD_MAX, type UploadedFile } from '../../../../../contract'
import { fileType } from '../../../../../files'
import { appCaller } from '../../../../../http'
import { newId } from '../../../../../ids'

/** The form around the file may add a little. */
export const upload = { maxSize: UPLOAD_MAX + 1024 * 1024 }

/** POST /api/assets: an image or a PDF, in the field `file` or `image`. The app then makes a bookmark of it. */
export const POST: Handler<Env> = async c => {
  const caller = await appCaller(c)
  if (!caller) return c.json({ error: 'Unauthorized' }, 401)
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file') ?? form?.get('image')
  if (!(file instanceof File)) return c.json({ error: 'Send a file in the field "file".' }, 400)
  if (file.size > UPLOAD_MAX) return c.json({ error: `The file is larger than ${UPLOAD_MAX / 1024 / 1024} MB.` }, 413)
  const contentType = fileType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (!contentType) return c.json({ error: 'Only JPEG, PNG, GIF, and WebP images and PDF files are supported.' }, 400)

  const id = newId()
  // eslint-disable-next-line no-control-regex
  const fileName = file.name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, FILE_NAME_MAX)
  const key = objectKey(caller.user.id, id)
  await c.env.FILES.put(key, file, { httpMetadata: { contentType } })
  try {
    await database(c.env).keepitCreateAsset(caller.user.id, { id, contentType, size: file.size, fileName })
  } catch (error) {
    await c.env.FILES.delete(key)
    if (isBusy(error)) return c.json({ error: 'The server is making a backup. Try again in a moment.' }, 503)
    throw error
  }
  return c.json({ assetId: id, contentType, size: file.size, fileName } satisfies UploadedFile)
}

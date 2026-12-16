import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { LOGO_MAX_BYTES, checkLogo, isLogoKind } from '@/features/brand/contract'
import { t } from '@/locale'

/** multipart/form-data: `kind` (`logo` or `logo-dark`) and `file`, at most LOGO_MAX_BYTES plus the form around it. */
export const upload = { maxSize: LOGO_MAX_BYTES + 64 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData()
  const kind = form.get('kind')
  const file = form.get('file')
  if (!isLogoKind(kind) || !(file instanceof File)) return c.json({ error: t('Permintaan tidak valid.') }, 400)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const checked = checkLogo(bytes)
  if ('error' in checked) return c.json({ error: checked.error }, 400)
  return c.json(await database(c.env).brandSaveLogo(c.get('user').id, kind, checked.type, bytes))
}

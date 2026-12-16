import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { ICON_MAX_BYTES, ICON_NAMES, checkIconFile, type IconName } from '@/features/brand/contract'
import { t } from '@/locale'

/** multipart/form-data: one PNG per name in ICON_FILES, made in the admin's browser. */
export const upload = { maxSize: ICON_NAMES.length * ICON_MAX_BYTES + 64 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData()
  const files = {} as Record<IconName, Uint8Array>
  for (const name of ICON_NAMES) {
    const file = form.get(name)
    if (!(file instanceof File)) return c.json({ error: t('Ikon tidak lengkap. Pilih gambarnya lagi.') }, 400)
    files[name] = new Uint8Array(await file.arrayBuffer())
    const error = checkIconFile(name, files[name])
    if (error) return c.json({ error }, 400)
  }
  return c.json(await database(c.env).brandSaveIcon(c.get('user').id, files))
}

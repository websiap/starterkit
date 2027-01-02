import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'
import { BAD_SAVE, formRefusal, readSave } from '@/features/cms/content-types/http'
import type { saveType } from '@/features/cms/content-types/form-server'

// Saves the form: { definition, schemaVersion, token } where the token is that of the summary the owner saw.
export const POST = changesPages(async (c) => {
  const save = await readSave(c)
  if (!save) return c.json(BAD_SAVE, 400)
  const result = await database(c.env).cmsSaveType(save, c.get('user').id) as unknown as ReturnType<typeof saveType>
  return 'type' in result ? c.json(result.type, result.isNew ? 201 : 200) : formRefusal(c, result)
})

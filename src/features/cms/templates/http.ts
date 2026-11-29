// Worker-side helpers for the template API routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { TEMPLATE_ID } from './contract'
import type { TemplateWrite } from './server'

export const templateId = (c: Context<Env>) => { const id = c.req.param('id') ?? ''; return TEMPLATE_ID.test(id) ? id : null }
export const templateNotFound = (c: Context<Env>) => c.json({ error: 'Template tidak ditemukan.' }, 404)

export function templateResponse(c: Context<Env>, result: TemplateWrite | null, status: 200 | 201 = 200) {
  if (!result) return templateNotFound(c)
  if ('errors' in result) return c.json({ error: 'Template tidak valid.', errors: result.errors }, 400)
  if ('conflict' in result) return c.json({ error: 'Template sudah diubah orang lain sejak dibuka. Bandingkan dengan versi terbaru sebelum menyimpan lagi.', current: result.conflict }, 409)
  return c.json(result.template, status)
}

// Worker-side helper of the article routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { ARTICLE_MESSAGES } from './article'

export const articleNotFound = (c: Context<Env>) => c.json({ error: ARTICLE_MESSAGES.notFound }, 404)

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { productList } from '@/features/shopkit/site/lists'

/** All products: category chips, search (`q`), sort (`urut`), pages (`hal`). */
export const GET: Handler<Env> = (c) => productList(c)

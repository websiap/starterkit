import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { changeMany } from '@/features/vaultkit/cipher-routes'

/** Moves many to a folder, or out of one (`folderId` null). */
export const PUT = (c: Context<Env>) => changeMany(c, ({ folderId }) => folderId === undefined || folderId === null || folderId === '' ? { move: null } : typeof folderId === 'string' ? { move: folderId } : null)
export const POST = PUT

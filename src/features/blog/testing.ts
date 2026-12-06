// Helpers for the blog's tests: an admin session and posts made through the admin API.
import { exports } from 'cloudflare:workers'
import { expect } from 'vitest'
import type { MediaItem } from './media/contract'
import type { Post } from './contract'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

export const admin = async () => (await bootstrapAdmin()).cookie

export const postBody = (title: string, extra: Record<string, unknown> = {}) => ({ title, body: `Isi dari ${title}.\n\nParagraf kedua.`, ...extra })

export async function createPost(cookie: string, title: string, extra: Record<string, unknown> = {}): Promise<Post> {
  const response = await call('/api/admin/posts', { method: 'POST', cookie, body: postBody(title, extra) })
  expect(response.status, await response.clone().text()).toBe(201)
  return response.json<Post>()
}

export async function publish(cookie: string, post: Post, publishedAt?: string): Promise<Post> {
  const response = await call(`/api/admin/posts/${post.id}/publish`, { method: 'POST', cookie, body: { updated_at: post.updated_at, published_at: publishedAt } })
  expect(response.status, await response.clone().text()).toBe(200)
  return response.json<Post>()
}

/** A post that is visible now. */
export const publishedPost = async (cookie: string, title: string, extra: Record<string, unknown> = {}) => publish(cookie, await createPost(cookie, title, extra))

export const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html', Accept: 'text/html' } })

export const later = (ms: number) => new Date(Date.now() + ms).toISOString()
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Media uploads (copied from usecase/cms `media/testing.ts`).

/** The smallest bytes that pass the PNG signature check. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

export function uploadFile(cookie: string, bytes: Uint8Array, name = 'foto.png', type = 'image/png', alt = 'Foto') {
  const form = new FormData()
  form.set('file', new File([bytes.slice().buffer as ArrayBuffer], name, { type }))
  form.set('alt', alt)
  return exports.default.fetch(new Request(`${ORIGIN}/api/admin/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}

export async function uploadImage(cookie: string, alt = 'Foto'): Promise<MediaItem> {
  const response = await uploadFile(cookie, PNG, 'foto.png', 'image/png', alt)
  expect(response.status, await response.clone().text()).toBe(201)
  return response.json<MediaItem>()
}

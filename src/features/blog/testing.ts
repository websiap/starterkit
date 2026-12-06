// Helpers for the blog's tests: an admin session and posts made through the admin API.
import { expect } from 'vitest'
import type { Post } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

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

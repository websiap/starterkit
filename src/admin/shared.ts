import { useEffect, useRef } from 'react'
import { useBlocker, useBeforeUnload } from 'react-router-dom'
import type { Post } from '@/features/posts/contract'
import type { Category } from '@/features/categories/contract'
import type { Page } from '@/features/pages/contract'

export const date = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
export type Data = { posts: Post[]; categories: Category[]; pages: Page[] }
export type Workspace = Data & { refresh: () => Promise<void> }

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(data.error || 'Permintaan gagal. Coba lagi.')
  return data
}

export function useUnsaved(dirty: boolean, busy: boolean) {
  const bypass = useRef(false)
  const blocker = useBlocker(() => !bypass.current && (dirty || busy))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!busy && window.confirm('Perubahan belum disimpan. Abaikan perubahan?')) blocker.proceed()
    else blocker.reset()
  }, [blocker, busy])
  useBeforeUnload((event) => { if (!bypass.current && (dirty || busy)) { event.preventDefault(); event.returnValue = '' } })
  return bypass
}


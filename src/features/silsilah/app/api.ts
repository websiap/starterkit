// Browser side of /api/silsilah: the tree as a query, photos as data URLs, and the caller's access.
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RequestError, queryClient, request } from '@/ui/shared'
import type { AccessInfo, TreeData } from '../contract'
import type { Person } from '../shared/types'

export const TREE_URL = '/api/silsilah/tree'
export const ACCESS_URL = '/api/silsilah/access'

let cached: { etag: string; tree: TreeData } | null = null

/** The tree. The last copy is kept with its ETag, so an unchanged tree answers 304 and costs no body. */
async function fetchTree(): Promise<TreeData> {
  const response = await fetch(TREE_URL, { headers: cached ? { 'If-None-Match': cached.etag } : {} })
  if (response.status === 304 && cached) return cached.tree
  if (!response.ok) throw new Error('Silsilah tidak bisa dimuat. Coba lagi.')
  const tree = (await response.json()) as TreeData
  const etag = response.headers.get('ETag')
  cached = etag ? { etag, tree } : null
  return tree
}

export const photoUrl = (key: string) => `/api/silsilah/photos/${key.replace(/^photos\//, '')}`

// Photos are drawn inside SVG images, which cannot load other URLs: they become data URLs once, kept by key.
const photos = new Map<string, string>()
const loading = new Set<string>()

const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

async function loadPhotos(keys: string[], onLoaded: () => void, alive: () => boolean) {
  const queue = [...keys]
  const worker = async () => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      try {
        const response = await fetch(photoUrl(key))
        if (response.ok) photos.set(key, await toDataUrl(await response.blob()))
      } catch { /* a photo that does not load leaves the initials */ }
      loading.delete(key)
      if (alive()) onLoaded()
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker))
}

/** The photos with these keys as data URLs, fetching those not yet held (six at a time). A photo that fails is missing from the map. */
export async function photoDataUrls(keys: string[]): Promise<Map<string, string>> {
  const missing = [...new Set(keys)].filter((key) => !photos.has(key))
  await loadPhotos(missing, () => undefined, () => false)
  return new Map(keys.flatMap((key) => (photos.has(key) ? [[key, photos.get(key)!] as const] : [])))
}

/** The people with `photoUrl` set to a data URL as their photos arrive. */
export function usePhotos(people: Person[]): Person[] {
  const [loaded, setLoaded] = useState(0)
  useEffect(() => {
    const keys = [...new Set(people.flatMap((person) => (person.photoKey ? [person.photoKey] : [])))].filter((key) => !photos.has(key) && !loading.has(key))
    if (!keys.length) return
    keys.forEach((key) => loading.add(key))
    let alive = true
    void loadPhotos(keys, () => setLoaded((n) => n + 1), () => alive)
    return () => { alive = false }
  }, [people])
  return useMemo(
    () => people.map((person) => (person.photoKey && photos.has(person.photoKey) ? { ...person, photoUrl: photos.get(person.photoKey) } : person)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people, loaded],
  )
}

/**
 * Keeps one WebSocket open to /api/silsilah/live. The server sends `{ type: 'changed' }` after any write; every query
 * is refetched (the tree answers 304 when nothing changed for this caller). The selection and the camera live in the
 * page, so they stay. A closed socket reconnects with backoff, and refetches once it is back.
 */
export function useLive() {
  useEffect(() => {
    let socket: WebSocket | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined
    let attempt = 0
    let closed = false
    const connect = () => {
      const url = new URL('/api/silsilah/live', location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => {
        if (attempt > 0) void queryClient.invalidateQueries()
        attempt = 0
        ping = setInterval(() => { if (socket?.readyState === WebSocket.OPEN) socket.send('ping') }, 25_000)
      }
      socket.onmessage = (event) => {
        if (event.data === 'pong') return
        try { if ((JSON.parse(String(event.data)) as { type?: string }).type === 'changed') void queryClient.invalidateQueries() } catch { /* not ours */ }
      }
      socket.onclose = () => {
        clearInterval(ping)
        if (!closed) retry = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++))
      }
    }
    connect()
    return () => { closed = true; clearTimeout(retry); clearInterval(ping); socket?.close() }
  }, [])
}

export function useTree() {
  useLive()
  const query = useQuery({ queryKey: [TREE_URL], queryFn: fetchTree })
  const people = usePhotos(useMemo(() => query.data?.people ?? [], [query.data]))
  return { people, relationships: useMemo(() => query.data?.relationships ?? [], [query.data]), revision: query.data?.revision, isLoading: query.isLoading, error: query.error }
}

export type AccessResponse = { me: AccessInfo }
export const useAccess = () => useQuery({ queryKey: [ACCESS_URL], queryFn: () => request<AccessResponse>(ACCESS_URL) })

/** Sends a cropped photo (a data URL) as the person's profile photo. The caller refreshes the queries, once. */
export async function uploadPhoto(personId: string, dataUrl: string): Promise<void> {
  const blob = await (await fetch(dataUrl)).blob()
  const form = new FormData()
  form.set('file', blob, 'foto.jpg')
  const response = await fetch(`/api/silsilah/people/${personId}/photo`, { method: 'POST', body: form })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new RequestError(data.error ?? 'Foto gagal diunggah.', response.status, data)
}

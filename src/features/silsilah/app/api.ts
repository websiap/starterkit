// Browser side of /api/silsilah: the tree as a query, photos as data URLs, and the caller's access.
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { request } from '@/ui/shared'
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

export function useTree() {
  const query = useQuery({ queryKey: [TREE_URL], queryFn: fetchTree })
  const people = usePhotos(useMemo(() => query.data?.people ?? [], [query.data]))
  return { people, relationships: useMemo(() => query.data?.relationships ?? [], [query.data]), revision: query.data?.revision, isLoading: query.isLoading, error: query.error }
}

export type AccessResponse = { me: AccessInfo }
export const useAccess = () => useQuery({ queryKey: [ACCESS_URL], queryFn: () => request<AccessResponse>(ACCESS_URL) })

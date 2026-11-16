/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from '@/ui/shared'
import { Button } from '@/ui/components/button'

export function useAdminRefresh() {
  const client = useQueryClient()
  return () => client.invalidateQueries()
}

export function AdminQuery<T>({ url, children, refresh = false }: { url: string; children: (data: T) => ReactNode; refresh?: boolean }) {
  const query = useQuery<T>({ queryKey: [url], queryFn: () => request<T>(url), refetchInterval: refresh ? 30_000 : false, refetchIntervalInBackground: false })
  if (query.isError) return <div role="alert" className="grid gap-3 p-5"><p>{query.error.message}</p><Button variant="outline" onClick={() => void query.refetch()}>Coba lagi</Button></div>
  if (!query.data) return <p role="status" className="p-5 text-muted-foreground">Memuat…</p>
  return children(query.data)
}

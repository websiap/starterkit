/** @jsxImportSource react */
import type { UseQueryResult } from '@tanstack/react-query'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { RequestError } from '@/ui/shared'
import { timeOf } from './status'

/**
 * Says how fresh a screen's data is. A failed refresh keeps the last data on screen but never passes it off as current:
 * the banner stays until a refresh succeeds.
 */
export default function Freshness({ query }: { query: UseQueryResult<unknown, Error> }) {
  if (query.isError) return <Alert variant="destructive" role="alert" className="flex flex-wrap items-center justify-between gap-2">
    <AlertDescription>Gagal memperbarui: {query.error instanceof RequestError ? query.error.message : 'koneksi bermasalah'}. {query.data ? `Data di bawah dari ${timeOf(new Date(query.dataUpdatedAt).toISOString())} dan mungkin sudah usang.` : ''}</AlertDescription>
    <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Coba lagi</Button>
  </Alert>
  // Not a live region: it changes at every refresh and would be read out each time.
  return <p className="text-xs text-muted-foreground">{query.data ? `Diperbarui ${timeOf(new Date(query.dataUpdatedAt).toISOString())}` : 'Memuat…'}</p>
}

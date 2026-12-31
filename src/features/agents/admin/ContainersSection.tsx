/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { containerHealthLabel, type ContainersResponse } from '@/features/agents/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { formatNumber } from './format'

function healthVariant(health: number): 'success' | 'destructive' | 'warning' | 'outline' {
  if (health === 2) return 'success'
  if (health === 3) return 'destructive'
  if (health === 1) return 'warning'
  return 'outline'
}

export function ContainersSection({ serverId }: { serverId: string }) {
  const { data, error, isFetching, refetch } = useQuery<ContainersResponse>({
    queryKey: [`/api/admin/servers/${serverId}/containers`],
    staleTime: 0,
    refetchOnWindowFocus: false,
  })

  const containers = data?.containers ?? []

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Container</h2>
      <Button
        size="sm"
        variant="outline"
        disabled={isFetching}
        onClick={() => void refetch()}
      >
        <RefreshCw className={isFetching ? 'animate-spin' : undefined} />
        Muat ulang
      </Button>
    </div>

    {error && <Alert variant="destructive" role="alert">
      <AlertDescription>{error.message}</AlertDescription>
    </Alert>}

    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat container…</p>}

    {data && !error && containers.length === 0 && (
      <Card>
        <CardContent className="py-6 text-center text-sm text-muted-foreground">
          Tidak ada container.
        </CardContent>
      </Card>
    )}

    {data && !error && containers.length > 0 && (
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Image</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Kesehatan</TableHead>
                <TableHead className="text-right">CPU</TableHead>
                <TableHead className="text-right">Memori</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {containers.map(container => (
                <TableRow key={container.id || container.name}>
                  <TableCell className="font-medium">{container.name}</TableCell>
                  <TableCell className="max-w-52 truncate font-mono text-xs text-muted-foreground">{container.image}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{container.status || '-'}</TableCell>
                  <TableCell>
                    {container.health > 0 ? (
                      <Badge variant={healthVariant(container.health)}>
                        {containerHealthLabel(container.health)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{formatNumber(container.cpu)}%</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{formatNumber(container.mem)} MB</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    )}
  </section>
}

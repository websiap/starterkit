/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { PageHeader } from '@/ui/page'
import { Skeleton } from '@/ui/components/skeleton'
import { RequestError, request } from '@/ui/shared'
import type { AccessInfo, AccessRow } from '../contract'
import { createTranslator } from '../shared/i18n'
import { ACCESS_URL, useTree } from './api'
import { FocusPersonPicker } from './tree/FocusPersonPicker'

const t = createTranslator('id')

/** Who may edit the tree, and which person each account is. Admin only. */
export default function MembersPage() {
  const access = useQuery({ queryKey: [ACCESS_URL], queryFn: () => request<{ me: AccessInfo; accounts?: AccessRow[] }>(ACCESS_URL) })
  const { people } = useTree()
  const [busy, setBusy] = useState<number>()

  if (access.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48 w-full" /></div>
  const accounts = access.data?.accounts
  if (!accounts) return <PageHeader title="Anggota" description="Halaman ini hanya untuk admin." />

  async function change(row: AccessRow, body: { canEdit?: boolean; personId?: string | null }) {
    setBusy(row.userId)
    try {
      await request(`/api/silsilah/access/${row.userId}`, 'PATCH', body)
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan. Coba lagi.')
    } finally {
      setBusy(undefined)
    }
  }

  return <div className="space-y-6">
    <PageHeader title="Anggota" description="Anggota baru hanya bisa melihat. Beri hak menyunting satu per satu, dan tautkan akun ke orangnya di silsilah."
      actions={<Button asChild variant="outline"><Link to="/admin/users">Kelola akun</Link></Button>} />
    <div className="rounded-lg border">
      <Table>
        <TableHeader><TableRow><TableHead>Akun</TableHead><TableHead>Peran</TableHead><TableHead>Boleh menyunting</TableHead><TableHead>Orang di silsilah</TableHead></TableRow></TableHeader>
        <TableBody>
          {accounts.map((row) => <TableRow key={row.userId}>
            <TableCell className="font-medium">{row.username}{row.active ? null : <Badge className="ml-2" variant="secondary">Nonaktif</Badge>}</TableCell>
            <TableCell>{row.role === 'admin' ? 'Admin' : 'Anggota'}</TableCell>
            <TableCell>
              {row.role === 'admin'
                ? <span className="text-sm text-muted-foreground">Selalu</span>
                : <Switch aria-label={`Boleh menyunting: ${row.username}`} checked={row.canEdit} disabled={busy === row.userId} onCheckedChange={(checked) => void change(row, { canEdit: checked })} />}
            </TableCell>
            <TableCell>
              <div className="silsilah-tree flex items-center gap-2 rounded-md">
                <div className="min-w-48 flex-1">
                  <FocusPersonPicker emptyLabel="Belum ditautkan" label={row.username} onSelect={(id) => void change(row, { personId: id })} people={people} personId={row.personId ?? undefined} t={t} />
                </div>
                {row.personId ? <Button disabled={busy === row.userId} onClick={() => void change(row, { personId: null })} size="sm" variant="ghost">Lepas</Button> : null}
              </div>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
  </div>
}

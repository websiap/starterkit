/** @jsxImportSource react */
import { ChevronRight, Cpu, GitBranch } from 'lucide-react'
import { shortAccountName, TableSkeleton } from '@/features/cf/admin/shared'
import type { Worker } from '@/features/cfworkers/contract'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

export const deployed = (iso: string | null) => (iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '–')

/** The text a Worker is searched by: name, account, URLs, routes, repository. */
export const workerText = (w: Worker) => [w.name, w.account_name, ...w.domains, ...w.routes, w.workers_dev ?? '', w.repo?.url ?? '', w.repo ? `${w.repo.owner}/${w.repo.name}` : ''].join(' ').toLowerCase()

const Missing = () => <span className="text-muted-foreground">–</span>

/**
 * Workers with their URLs (custom domains, then workers.dev), routes, and repository. `withAccount` adds the account
 * column (flat table & overview tab); `onOpen` makes the row and name button open the detail sheet.
 */
export function WorkerTable({ workers, withAccount = false, loading = false, empty, onOpen }: {
  workers: Worker[]
  withAccount?: boolean
  loading?: boolean
  empty: string
  onOpen?: (w: Worker) => void
}) {
  const cols = (withAccount ? 6 : 5) + (onOpen ? 1 : 0)
  return <Table>
    <TableHeader><TableRow>
      <TableHead>Worker</TableHead>
      <TableHead>URL</TableHead>
      <TableHead>Route</TableHead>
      <TableHead>Repo</TableHead>
      {withAccount && <TableHead>Akun</TableHead>}
      <TableHead>Deploy terakhir</TableHead>
      {onOpen && <TableHead className="w-8" />}
    </TableRow></TableHeader>
    <TableBody>
      {loading && <TableSkeleton columns={cols} rows={5} />}
      {!loading && workers.map((w) => <TableRow key={`${w.account_id}/${w.name}`} className={onOpen ? 'group cursor-pointer' : undefined} onClick={onOpen ? (e) => {
        if ((e.target as HTMLElement).closest('a, button')) return
        onOpen(w)
      } : undefined}>
        <TableCell className="font-medium">
          {onOpen ? <button type="button" className="inline-flex items-center gap-1.5 text-left hover:underline" onClick={() => onOpen(w)}><Cpu className="size-4 shrink-0 text-muted-foreground" />{w.name}</button>
            : <span className="inline-flex items-center gap-1.5"><Cpu className="size-4 shrink-0 text-muted-foreground" />{w.name}</span>}
        </TableCell>
        <TableCell className="text-sm">
          {w.domains.map((d) => <a key={d} className="block hover:underline" href={`https://${d}`} target="_blank" rel="noreferrer">{d}</a>)}
          {w.workers_dev && <a className="block text-muted-foreground hover:underline" href={w.workers_dev} target="_blank" rel="noreferrer">{w.workers_dev.replace(/^https:\/\//, '')}</a>}
          {!w.domains.length && !w.workers_dev && <Missing />}
        </TableCell>
        <TableCell className="font-mono text-xs">{w.routes.length ? w.routes.map((r) => <div key={r}>{r}</div>) : <Missing />}</TableCell>
        <TableCell className="text-sm">{w.repo
          ? (w.repo.url
            ? <a className="inline-flex items-center gap-1 hover:underline" href={w.repo.url} target="_blank" rel="noreferrer"><GitBranch className="size-3.5" />{w.repo.owner}/{w.repo.name}</a>
            : <span className="inline-flex items-center gap-1"><GitBranch className="size-3.5" />{w.repo.name}</span>)
          : <Missing />}</TableCell>
        {withAccount && <TableCell className="text-muted-foreground" title={w.account_name}>{shortAccountName(w.account_name)}</TableCell>}
        <TableCell className="text-muted-foreground tabular-nums">{deployed(w.modified_on)}</TableCell>
        {onOpen && <TableCell className="text-right"><ChevronRight className="inline size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></TableCell>}
      </TableRow>)}
      {!loading && !workers.length && <TableRow><TableCell colSpan={cols} className="py-8 text-center text-muted-foreground">{empty}</TableCell></TableRow>}
    </TableBody>
  </Table>
}

/** @jsxImportSource react */
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Ban, CheckCircle2, ClipboardPaste, Eye, ListTree, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { CopyTsv } from '@/ui/CopyTsv'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { cn } from '@/ui/utils'
import { ACCOUNT_TYPES, accountType, ROOT_LABELS } from '../account-types'
import { accountSections, normalBalance, ROOT_ORDER } from '../account-tree'
import type { Account } from '../contract'
import { AccountDrawer } from './AccountDrawer'
import { AccountImport } from './AccountImport'
import { AccountSheet, type AccountTarget } from './AccountSheet'
import { deleteBlocker, useAccountActions } from './account-actions'
import { useMoney } from './ui'

const ALL = 'all'

/** /app/accounts: the chart of accounts as a tree by root type, with balances, filters, the form, and the drawer. */
export default function Accounts() {
  const { format } = useMoney()
  const { data, isPending, error, refetch } = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const accounts = useMemo(() => data?.items ?? [], [data])
  const [query, setQuery] = useState('')
  const [type, setType] = useState(ALL)
  const [showInactive, setShowInactive] = useState(false)
  const [target, setTarget] = useState<AccountTarget | null>(null)
  const [importing, setImporting] = useState(false)
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const actions = useAccountActions((account) => { if (viewId === account.id) view.close() })
  // `?new=1` (the palette's "Akun baru") opens an empty form once.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (!params.has('new')) return
    setTarget({})
    setParams((current) => { const copy = new URLSearchParams(current); copy.delete('new'); return copy }, { replace: true })
  }, [params, setParams])

  const words = query.trim().toLowerCase()
  const filtering = words !== '' || type !== ALL
  const sections = useMemo(() => accountSections(accounts, (account) =>
    (showInactive || account.active)
    && (type === ALL || (type.startsWith('root:') ? accountType(account.type)?.root === type.slice(5) : account.type === type))
    && (!words || `${account.code} ${account.name}`.toLowerCase().includes(words))), [accounts, showInactive, type, words])
  const order = sections.flatMap((section) => section.rows.map((row) => row.account.id))
  const at = viewId === null ? -1 : order.indexOf(viewId)

  const tsv = () => [['Kode', 'Nama', 'Tipe', 'Akun induk', 'Saldo', 'Status'], ...sections.flatMap((section) => section.rows.map(({ account, total }) => [
    account.code, account.name, accountType(account.type)?.label ?? account.type,
    accounts.find((other) => other.id === account.parent_id)?.code ?? '', total, account.active ? 'Aktif' : 'Nonaktif',
  ]))]

  return <div className="space-y-6">
    <PageHeader title="Daftar akun" description="Akun-akun tempat transaksi dicatat, dikelompokkan untuk neraca dan laba rugi."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}><ClipboardPaste />Impor</Button>
        <Button onClick={() => setTarget({})}><Plus />Akun baru</Button>
      </>} />

    <div className="flex flex-wrap items-end gap-3">
      <div className="relative min-w-0 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari kode atau nama" aria-label="Cari akun" className="pl-8" />
      </div>
      <Select value={type} onValueChange={setType}>
        <SelectTrigger className="w-full sm:w-56" aria-label="Filter tipe"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Semua tipe</SelectItem>
          {ROOT_ORDER.map((root) => <SelectGroup key={root}>
            <SelectLabel>{ROOT_LABELS[root]}</SelectLabel>
            <SelectItem value={`root:${root}`}>Semua {ROOT_LABELS[root].toLowerCase()}</SelectItem>
            {ACCOUNT_TYPES.filter((item) => item.root === root).map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
          </SelectGroup>)}
        </SelectContent>
      </Select>
      <div className="flex h-9 items-center gap-2">
        <Switch id="accounts-inactive" checked={showInactive} onCheckedChange={setShowInactive} />
        <Label htmlFor="accounts-inactive" className="font-normal">Tampilkan nonaktif</Label>
      </div>
    </div>

    {isPending ? <div className="space-y-2">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-9 w-full" />)}</div>
      : error ? <EmptyState title="Gagal memuat daftar akun." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : sections.length === 0 ? <EmptyState icon={ListTree} title={filtering ? 'Tidak ada akun yang cocok.' : 'Belum ada akun.'}
        description={filtering ? 'Ubah pencarian atau filter tipe.' : 'Tambahkan akun pertama.'}
        action={filtering ? <Button variant="outline" onClick={() => { setQuery(''); setType(ALL) }}>Hapus filter</Button> : <Button onClick={() => setTarget({})}><Plus />Akun baru</Button>} />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">Kode</TableHead>
              <TableHead>Nama</TableHead>
              <TableHead className="hidden md:table-cell">Tipe</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sections.map((section) => <Fragment key={section.root}>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableCell colSpan={2} className="font-semibold">{section.label}</TableCell>
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right font-semibold tabular-nums">{format(section.total)}</TableCell>
                <TableCell />
              </TableRow>
              {section.rows.map(({ account, depth, total }) => {
                const blocker = deleteBlocker(account)
                const header = account.children > 0
                return <TableRow key={account.id} data-state={viewId === account.id ? 'selected' : undefined} className={cn('cursor-pointer', !account.active && 'text-muted-foreground')}
                  onClick={() => view.open(account.id)}>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{account.code}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5" style={{ paddingLeft: `${depth * 1.25}rem` }}>
                      <button type="button" className={cn('text-left hover:underline', header && 'font-medium')}
                        onClick={(event) => { event.stopPropagation(); view.open(account.id) }}>{account.name}</button>
                      {!account.active && <Badge variant="outline">Nonaktif</Badge>}
                      {account.system_key && <Badge variant="secondary" className="hidden sm:inline-flex">Sistem</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{accountType(account.type)?.label ?? account.type}</TableCell>
                  <TableCell className={cn('text-right whitespace-nowrap tabular-nums', header && 'font-medium')}>{format(header ? total : normalBalance(account.type, account.balance))}</TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <RowActions label={`Aksi untuk ${account.name}`} actions={[
                      { label: 'Lihat', icon: Eye, onSelect: () => view.open(account.id) },
                      { label: 'Ubah', icon: Pencil, onSelect: () => setTarget({ account }) },
                      { label: 'Tambah sub-akun', icon: Plus, onSelect: () => setTarget({ parentId: account.id }), hidden: account.entries > 0 },
                      { label: account.active ? 'Nonaktifkan' : 'Aktifkan', icon: account.active ? Ban : CheckCircle2, onSelect: () => void actions.toggle(account), hidden: !!account.system_key && account.active },
                    ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => actions.remove(account), hidden: !!blocker }]} />
                  </TableCell>
                </TableRow>
              })}
            </Fragment>)}
          </TableBody>
        </Table>
      </div>}

    <AccountSheet target={target} accounts={accounts} onClose={() => setTarget(null)} />
    <AccountDrawer id={viewId} accounts={accounts} onClose={view.close}
      onEdit={(account) => setTarget({ account })} onAddChild={(account) => setTarget({ parentId: account.id })}
      onToggle={(account) => void actions.toggle(account)} onDelete={actions.remove}
      onPrevious={at > 0 ? () => view.open(order[at - 1]!) : undefined}
      onNext={at >= 0 && at < order.length - 1 ? () => view.open(order[at + 1]!) : undefined} />
    <AccountImport open={importing} onOpenChange={setImporting} />
    {actions.dialogs}
  </div>
}


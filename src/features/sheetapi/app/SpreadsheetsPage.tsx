/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, FileSpreadsheet } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DetailDrawer, useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import type { AccountRow, Spreadsheet, SpreadsheetDocs } from '../contract'
import { copyText } from './clipboard'

const modifiedDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

export default function SpreadsheetsPage() {
  const [selectedAccount, setSelectedAccount] = useState('')
  const { id: viewId, open: openView, close: closeView } = useViewParam()
  const accountsQuery = useQuery<AccountRow[]>({ queryKey: ['/api/admin/sheetapi/accounts?all=1'] })
  const accountId = accountsQuery.data?.some(account => String(account.id) === selectedAccount)
    ? selectedAccount : String(accountsQuery.data?.find(account => account.is_default)?.id ?? accountsQuery.data?.[0]?.id ?? '')
  const account = accountsQuery.data?.find((item) => String(item.id) === accountId)
  const spreadsheetsQuery = useQuery<{ spreadsheets: Spreadsheet[]; total: number }>({
    queryKey: [`/api/admin/sheetapi/accounts/${accountId}/spreadsheets`], enabled: Boolean(accountId),
  })
  const spreadsheet = spreadsheetsQuery.data?.spreadsheets.find((item) => item.id === viewId)
  const docsQuery = useQuery<SpreadsheetDocs>({
    queryKey: [`/api/admin/sheetapi/accounts/${accountId}/spreadsheets/${encodeURIComponent(viewId ?? '')}/docs`],
    enabled: Boolean(accountId && viewId),
  })

  return <div className="space-y-6">
    <PageHeader title="Spreadsheet" description="Lihat spreadsheet yang dapat diakses akun Google dan dokumentasi kolomnya." />
    <div className="max-w-xl space-y-2">
      <label htmlFor="spreadsheet-account" className="text-sm font-medium">Akun Google</label>
      {accountsQuery.isPending ? <p className="text-sm text-muted-foreground">Memuat akun…</p> : accountsQuery.isError ? <div className="text-sm text-destructive">{accountsQuery.error.message} <Button variant="link" size="sm" onClick={() => void accountsQuery.refetch()}>Coba lagi</Button></div> : accountsQuery.data?.length ? <select id="spreadsheet-account" value={accountId} onChange={(event) => { setSelectedAccount(event.target.value); closeView() }} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
        {accountsQuery.data.map((item) => <option key={item.id} value={item.id}>{item.name}{item.is_default ? ' (Default)' : ''} — {item.client_email}</option>)}
      </select> : null}
    </div>
    {!accountsQuery.isPending && !accountsQuery.isError && !accountsQuery.data?.length ? <EmptyState icon={FileSpreadsheet} title="Belum ada akun Google" description="Tambahkan akun Google Service Account sebelum memeriksa spreadsheet." action={<Button asChild><Link to="/app/accounts">Kelola akun Google</Link></Button>} /> : null}
    {Boolean(accountId) && (spreadsheetsQuery.isPending ? <p className="text-sm text-muted-foreground">Memuat spreadsheet…</p> : spreadsheetsQuery.isError ? <EmptyState title="Spreadsheet tidak dapat dimuat" description={spreadsheetsQuery.error.message} action={<Button variant="outline" onClick={() => void spreadsheetsQuery.refetch()}>Coba lagi</Button>} /> : spreadsheetsQuery.data?.spreadsheets.length ? <>
      <p className="text-sm text-muted-foreground">{spreadsheetsQuery.data.total} spreadsheet dapat diakses oleh {account?.name}.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {spreadsheetsQuery.data.spreadsheets.map((item) => <article key={item.id} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border p-4">
          <button className="flex min-w-0 items-start gap-3 text-left" onClick={() => openView(item.id)}>
            <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0"><span className="block truncate font-medium">{item.name}</span>{item.modifiedTime && <span className="mt-1 block text-xs text-muted-foreground">Diubah {modifiedDate.format(new Date(item.modifiedTime))}</span>}</span>
          </button>
          <a className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(item.id)}/edit`} target="_blank" rel="noopener noreferrer" aria-label={`Buka ${item.name} di Google Sheets`}><ExternalLink className="size-4" /></a>
        </article>)}
      </div>
    </> : <EmptyState icon={FileSpreadsheet} title="Tidak ada spreadsheet" description="Pastikan spreadsheet dibagikan kepada akun Google ini sebagai Editor." />)}
    <DetailDrawer open={Boolean(viewId && accountId)} onOpenChange={open => { if (!open) closeView() }} title={spreadsheet?.name ?? docsQuery.data?.title ?? 'Detail spreadsheet'} subtitle={account?.name} wide loading={docsQuery.isPending} error={docsQuery.isError ? docsQuery.error.message : null} onRetry={() => void docsQuery.refetch()} actions={docsQuery.data && <Button variant="outline" size="sm" onClick={() => void copyText(docsQuery.data!.markdown)}><Copy />Salin Markdown</Button>}>
      {docsQuery.data && <div className="space-y-6">
        {docsQuery.data.sheets.map((sheet, index) => <section key={`${sheet.name}-${index}`} className="space-y-2">
          <h3 className="font-semibold">{sheet.name}</h3>
          {sheet.headers.length ? <div className="flex flex-wrap gap-2">{sheet.headers.map((header, headerIndex) => <span key={`${header}-${headerIndex}`} className="rounded-md bg-muted px-2 py-1 text-sm">{header}</span>)}</div> : <p className="text-sm text-muted-foreground">Belum ada header kolom.</p>}
        </section>)}
        <section className="space-y-2"><h3 className="font-semibold">Dokumentasi Markdown API</h3><pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-xs">{docsQuery.data.markdown}</pre></section>
      </div>}
    </DetailDrawer>
  </div>
}

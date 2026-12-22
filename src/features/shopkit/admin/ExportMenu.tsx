/** @jsxImportSource react */
// The Export button of the order, product, and customer lists: each file as CSV or XLSX (a plain download link).
import { exportPermissions } from '../permissions'
import { allowed } from '../access-client'
import { ChevronDown, Download } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'

export type ExportFile = { kind: string; label: string; query?: string }

export function ExportMenu({ files: all }: { files: ExportFile[] }) {
  const files = allowed('data.export') ? all.filter((file) => exportPermissions(file.kind).every((p) => allowed(p))) : []
  if (!files.length) return null
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="outline"><Download />Export<ChevronDown /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-56">
      {files.map((file, i) => <div key={file.kind}>
        {i > 0 && <DropdownMenuSeparator />}
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{file.label}</DropdownMenuLabel>
        {(['xlsx', 'csv'] as const).map((format) => <DropdownMenuItem key={format} asChild>
          <a href={`/api/admin/shopkit/export/${file.kind}?${new URLSearchParams({ format, ...Object.fromEntries(new URLSearchParams(file.query ?? '')) })}`} download>
            {format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'}</a>
        </DropdownMenuItem>)}
      </div>)}
    </DropdownMenuContent>
  </DropdownMenu>
}

/** One table as Excel or CSV, from its own address. */
export function DownloadMenu({ href, label = 'Export' }: { href: string; label?: string }) {
  if (!allowed('data.export')) return null
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="outline"><Download />{label}<ChevronDown /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{(['xlsx', 'csv'] as const).map((format) => <DropdownMenuItem key={format} asChild>
      <a href={`${href}${href.includes('?') ? '&' : '?'}format=${format}`} download>{format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)'}</a></DropdownMenuItem>)}</DropdownMenuContent>
  </DropdownMenu>
}

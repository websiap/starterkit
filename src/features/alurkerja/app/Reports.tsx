/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark, Columns3, Download, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import type {
  LibraryPayload,
  LibraryScope,
  ReportFieldOption,
  ReportRunRow,
  SavedView,
} from '../contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { FormSheet } from '@/ui/FormSheet'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const STATUS_FACETS: Facet[] = [
  {
    id: 'status',
    title: 'Status',
    options: [
      { value: 'active', label: 'Berjalan' },
      { value: 'completed', label: 'Selesai' },
      { value: 'archived', label: 'Diarsipkan' },
    ],
  },
]

const QUICK_PRESETS = [
  { id: 'all', label: 'Semua eksekusi', query: '' },
  { id: 'active', label: 'Aktif berjalan', query: 'status=active' },
  { id: 'overdue', label: 'Terlambat', query: 'status=active&overdue=1' },
  { id: 'mine', label: 'Ditugaskan ke saya', query: 'assigned=me' },
  { id: 'completed', label: 'Selesai', query: 'status=completed' },
]

function formatDate(ms: number | null): string {
  if (ms === null) return '—'
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms))
}

export default function ReportsPage() {
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const table = useDataTable<ReportRunRow>({
    endpoint: '/api/alurkerja/reports',
    facets: ['status'],
    defaultSort: '-created_at',
    extra: ['workflowId', 'assigned', 'overdue', 'fields'],
  })

  const { data: library } = useQuery<LibraryPayload>({ queryKey: ['/api/alurkerja/library'] })
  const { data: viewsData } = useQuery<{ views: SavedView[]; canCreateOrg: boolean }>({
    queryKey: ['/api/alurkerja/saved-views'],
  })

  const selectedWorkflowId = table.extra.workflowId || ''
  const { data: fieldOptions } = useQuery<ReportFieldOption[]>({
    queryKey: [`/api/alurkerja/reports/fields?workflowId=${selectedWorkflowId}`],
    enabled: Boolean(selectedWorkflowId),
  })

  const selectedFields = useMemo(
    () => (table.extra.fields ? table.extra.fields.split(',').filter(Boolean) : []),
    [table.extra.fields],
  )

  const fieldLabelMap = useMemo(
    () => new Map((fieldOptions ?? []).map((f) => [f.key, f.label])),
    [fieldOptions],
  )

  // Save view sheet
  const [saveOpen, setSaveOpen] = useState(false)
  const [viewName, setViewName] = useState('')
  const [viewScope, setViewScope] = useState<LibraryScope>('private')
  const [savingView, setSavingView] = useState(false)

  const currentQueryString = searchParams.toString()

  function applyQuery(queryString: string) {
    setSearchParams(new URLSearchParams(queryString))
  }

  function toggleField(key: string) {
    const next = selectedFields.includes(key)
      ? selectedFields.filter((k) => k !== key)
      : [...selectedFields, key].slice(0, 10)
    table.setExtra({ fields: next.join(',') })
  }

  async function saveCurrentView() {
    if (!viewName.trim()) return
    setSavingView(true)
    try {
      await request<SavedView>('/api/alurkerja/saved-views', 'POST', {
        name: viewName.trim(),
        scope: viewScope,
        queryString: currentQueryString,
        columns: selectedFields,
      })
      setSaveOpen(false)
      setViewName('')
      toast.success('Tampilan tersimpan.')
      void qc.invalidateQueries({ queryKey: ['/api/alurkerja/saved-views'] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan tampilan.')
    } finally {
      setSavingView(false)
    }
  }

  async function deleteView(id: number) {
    try {
      await request(`/api/alurkerja/saved-views/${id}`, 'DELETE')
      toast.success('Tampilan dihapus.')
      void qc.invalidateQueries({ queryKey: ['/api/alurkerja/saved-views'] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus tampilan.')
    }
  }

  const columns = useMemo<Column<ReportRunRow>[]>(() => {
    const base: Column<ReportRunRow>[] = [
      {
        id: 'title',
        header: 'Eksekusi',
        sortable: true,
        cell: (row) => (
          <Link to={`/app/runs/${row.id}`} className="font-medium hover:text-primary hover:underline">
            {row.title}
          </Link>
        ),
      },
      {
        id: 'workflow',
        header: 'Alur Kerja',
        cell: (row) => (
          <span className="text-muted-foreground">
            {row.workflowEmoji ? `${row.workflowEmoji} ` : ''}
            {row.workflowTitle} <Badge variant="outline" className="ml-1 text-[11px]">v{row.versionNo}</Badge>
          </span>
        ),
      },
      {
        id: 'progress',
        header: 'Progres',
        cell: (row) => (
          <span className="tabular-nums text-xs">
            {row.completedTasks}/{row.totalTasks}
          </span>
        ),
      },
      {
        id: 'due_at',
        header: 'Tenggat',
        sortable: true,
        cell: (row) => {
          const overdue = row.status === 'active' && row.dueAt !== null && row.dueAt < Date.now()
          return <span className={overdue ? 'font-medium text-destructive' : ''}>{formatDate(row.dueAt)}</span>
        },
      },
      {
        id: 'status',
        header: 'Status',
        sortable: true,
        cell: (row) => (
          <Badge variant={row.status === 'completed' ? 'default' : 'secondary'}>
            {row.status === 'completed' ? 'Selesai' : row.status === 'archived' ? 'Diarsipkan' : 'Berjalan'}
          </Badge>
        ),
      },
      {
        id: 'created_at',
        header: 'Dibuat',
        sortable: true,
        cell: (row) => <span className="text-xs text-muted-foreground">{formatDate(row.createdAt)}</span>,
      },
    ]

    for (const key of selectedFields) {
      base.push({
        id: `field_${key}`,
        header: fieldLabelMap.get(key) ?? key,
        cell: (row) => <span className="text-sm">{row.fields[key] || <span className="text-muted-foreground">—</span>}</span>,
      })
    }

    return base
  }, [selectedFields, fieldLabelMap])

  const exportHref = `/api/alurkerja/reports/export${table.query ? `?${table.query}` : ''}`

  return (
    <div className="space-y-6">
      <PageHeader
        title="Laporan"
        description="Filter, urutkan, simpan tampilan laporan, tambahkan kolom form, dan ekspor CSV sesuai filter aktif."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setViewName('')
                setViewScope(viewsData?.canCreateOrg ? 'org' : 'private')
                setSaveOpen(true)
              }}
            >
              <Plus />
              Simpan tampilan
            </Button>
            <Button asChild size="sm">
              <a href={exportHref}>
                <Download />
                Ekspor CSV
              </a>
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <aside className="min-w-0 space-y-4 rounded-xl border bg-card p-3">
          <div className="space-y-1">
            <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Filter Cepat
            </p>
            {QUICK_PRESETS.map((preset) => {
              const active = currentQueryString === preset.query
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyQuery(preset.query)}
                  className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                    active ? 'bg-accent font-medium text-accent-foreground' : 'hover:bg-muted/60'
                  }`}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          <div className="space-y-1 border-t pt-3">
            <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Tampilan Tersimpan
            </p>
            {(viewsData?.views ?? []).length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground">Belum ada tampilan tersimpan.</p>
            ) : (
              (viewsData?.views ?? []).map((view) => {
                const active = currentQueryString === view.queryString
                return (
                  <div
                    key={view.id}
                    className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-sm ${
                      active ? 'bg-accent font-medium text-accent-foreground' : 'hover:bg-muted/60'
                    }`}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      onClick={() => applyQuery(view.queryString)}
                    >
                      <Bookmark className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{view.name}</span>
                    </button>
                    {view.canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Hapus tampilan ${view.name}`}
                        onClick={() => void deleteView(view.id)}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </aside>

        <div className="min-w-0">
          <DataTable
            table={table}
            columns={columns}
            rowKey={(r) => r.id}
            facets={STATUS_FACETS}
            searchPlaceholder="Cari judul eksekusi..."
            empty="Belum ada eksekusi yang sesuai."
            toolbar={
              <>
                <select
                  aria-label="Filter alur kerja"
                  className="h-9 rounded-md border bg-background px-2.5 text-sm"
                  value={selectedWorkflowId}
                  onChange={(e) => table.setExtra({ workflowId: e.target.value, fields: '' })}
                >
                  <option value="">Semua alur kerja</option>
                  {(library?.workflows ?? []).map((w) => (
                    <option key={w.id} value={String(w.id)}>
                      {w.emoji ? `${w.emoji} ` : ''}
                      {w.title}
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  size="sm"
                  className="h-9"
                  variant={table.extra.assigned === 'me' ? 'secondary' : 'outline'}
                  onClick={() => table.setExtra({ assigned: table.extra.assigned === 'me' ? '' : 'me' })}
                >
                  Ditugaskan ke saya
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="h-9"
                  variant={table.extra.overdue === '1' ? 'destructive' : 'outline'}
                  onClick={() => table.setExtra({ overdue: table.extra.overdue === '1' ? '' : '1' })}
                >
                  Terlambat
                </Button>

                {selectedWorkflowId && (fieldOptions ?? []).length > 0 && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button type="button" size="sm" variant="outline" className="h-9">
                        <Columns3 />
                        Kolom form
                        {selectedFields.length > 0 && (
                          <Badge variant="secondary" className="ml-1">
                            {selectedFields.length}
                          </Badge>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-60 p-2">
                      <p className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">
                        Pilih hingga 10 field untuk ditampilkan
                      </p>
                      <div className="max-h-64 space-y-1 overflow-y-auto">
                        {(fieldOptions ?? []).map((f) => (
                          <label
                            key={f.key}
                            className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-sm hover:bg-accent"
                          >
                            <Checkbox
                              checked={selectedFields.includes(f.key)}
                              onCheckedChange={() => toggleField(f.key)}
                            />
                            <span className="truncate">{f.label}</span>
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
              </>
            }
          />
        </div>
      </div>

      <FormSheet
        open={saveOpen}
        onOpenChange={setSaveOpen}
        title="Simpan Tampilan Laporan"
        description="Filter, urutan, dan kolom form aktif akan disimpan agar mudah dibuka ulang."
        dirty={viewName.trim().length > 0}
        busy={savingView}
        onSubmit={saveCurrentView}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sv-name">Nama tampilan</Label>
            <Input
              id="sv-name"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="Misal: Audit Terlambat Bulan Ini"
              required
            />
          </div>
          {viewsData?.canCreateOrg && (
            <div className="space-y-1.5">
              <Label htmlFor="sv-scope">Cakupan</Label>
              <select
                id="sv-scope"
                className="flex h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                value={viewScope}
                onChange={(e) => setViewScope(e.target.value as LibraryScope)}
              >
                <option value="org">Organisasi (semua anggota)</option>
                <option value="private">Pribadi (hanya saya)</option>
              </select>
            </div>
          )}
        </div>
      </FormSheet>
    </div>
  )
}

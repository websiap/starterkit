/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Database,
  Download,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  DATA_SET_COLUMN_TYPES,
  type DataSetColumn,
  type DataSetColumnType,
  type DataSetDetail,
  type DataSetImportIssue,
  type DataSetRowItem,
  type DataSetSummary,
} from '../contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { CopyTsv } from '@/ui/CopyTsv'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { PasteImport, type ImportField, type ImportRecord } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'

const COL_TYPE_LABELS: Record<DataSetColumnType, string> = {
  text: 'Teks',
  number: 'Angka',
  date: 'Tanggal (mis. 2026-12-31)',
  select: 'Pilihan',
  email: 'Email',
  url: 'Alamat web',
}

type EditableColumn = {
  key: string
  label: string
  type: DataSetColumnType
  required: boolean
  optionsText: string
}

function slugKey(label: string): string {
  const s = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return s && /^[a-z]/.test(s) ? s : `kolom_${s || '1'}`
}

export default function DataSetsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const { data: listData, isLoading: listLoading, error: listError } = useQuery<{
    dataSets: DataSetSummary[]
    canManage: boolean
  }>({ queryKey: ['/api/alurkerja/datasets'] })

  const activeId = id ? Number(id) : listData?.dataSets[0]?.id ?? null
  const detailUrl = activeId
    ? `/api/alurkerja/datasets/${activeId}${debouncedSearch ? `?q=${encodeURIComponent(debouncedSearch)}` : ''}`
    : ''
  const { data: activeDs, isLoading: detailLoading } = useQuery<DataSetDetail>({
    queryKey: [detailUrl],
    enabled: Boolean(activeId),
  })

  // Create / Edit Data Set sheet
  const [dsSheetOpen, setDsSheetOpen] = useState(false)
  const [editingDsId, setEditingDsId] = useState<number | null>(null)
  const [dsName, setDsName] = useState('')
  const [dsDesc, setDsDesc] = useState('')
  const [dsCols, setDsCols] = useState<EditableColumn[]>([])
  const [dsInitialSnap, setDsInitialSnap] = useState('')
  const [savingDs, setSavingDs] = useState(false)

  // Delete Data Set confirmation
  const [deleteDsOpen, setDeleteDsOpen] = useState(false)
  const [deletingDs, setDeletingDs] = useState(false)

  // Add / Edit Row sheet
  const [rowSheetOpen, setRowSheetOpen] = useState(false)
  const [editingRowId, setEditingRowId] = useState<number | null>(null)
  const [rowValues, setRowValues] = useState<Record<string, string>>({})
  const [rowInitialSnap, setRowInitialSnap] = useState('')
  const [savingRow, setSavingRow] = useState(false)

  // PasteImport sheet
  const [importOpen, setImportOpen] = useState(false)

  const dsDirty = useMemo(
    () => dsSheetOpen && JSON.stringify({ dsName, dsDesc, dsCols }) !== dsInitialSnap,
    [dsSheetOpen, dsName, dsDesc, dsCols, dsInitialSnap],
  )

  const rowDirty = useMemo(
    () => rowSheetOpen && JSON.stringify(rowValues) !== rowInitialSnap,
    [rowSheetOpen, rowValues, rowInitialSnap],
  )

  function openNewDataSet() {
    const initialCols: EditableColumn[] = [
      { key: 'kode', label: 'Kode', type: 'text', required: true, optionsText: '' },
      { key: 'nama', label: 'Nama', type: 'text', required: true, optionsText: '' },
    ]
    setEditingDsId(null)
    setDsName('')
    setDsDesc('')
    setDsCols(initialCols)
    setDsInitialSnap(JSON.stringify({ dsName: '', dsDesc: '', dsCols: initialCols }))
    setDsSheetOpen(true)
  }

  function openEditDataSet(ds: DataSetDetail) {
    const cols: EditableColumn[] = ds.columns.map((c) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      required: Boolean(c.required),
      optionsText: (c.options ?? []).join(', '),
    }))
    setEditingDsId(ds.id)
    setDsName(ds.name)
    setDsDesc(ds.description)
    setDsCols(cols)
    setDsInitialSnap(JSON.stringify({ dsName: ds.name, dsDesc: ds.description, dsCols: cols }))
    setDsSheetOpen(true)
  }

  async function saveDataSet() {
    setSavingDs(true)
    try {
      const columns: DataSetColumn[] = dsCols.map((c) => ({
        key: c.key.trim(),
        label: c.label.trim(),
        type: c.type,
        ...(c.required ? { required: true } : {}),
        ...(c.type === 'select'
          ? { options: c.optionsText.split(',').map((s) => s.trim()).filter(Boolean) }
          : {}),
      }))
      const payload = { name: dsName.trim(), description: dsDesc.trim(), columns }
      const saved = editingDsId
        ? await request<DataSetSummary>(`/api/alurkerja/datasets/${editingDsId}`, 'PUT', payload)
        : await request<DataSetSummary>('/api/alurkerja/datasets', 'POST', payload)
      setDsSheetOpen(false)
      toast.success(editingDsId ? 'Data Set diperbarui.' : 'Data Set dibuat.')
      void qc.invalidateQueries({ queryKey: ['/api/alurkerja/datasets'] })
      if (!editingDsId) navigate(`/app/datasets/${saved.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan Data Set.')
    } finally {
      setSavingDs(false)
    }
  }

  async function confirmDeleteDataSet() {
    if (!activeDs) return
    setDeletingDs(true)
    try {
      await request(`/api/alurkerja/datasets/${activeDs.id}`, 'DELETE')
      setDeleteDsOpen(false)
      toast.success('Data Set dihapus.')
      navigate('/app/datasets')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus Data Set.')
    } finally {
      setDeletingDs(false)
    }
  }

  function openRowSheet(row?: DataSetRowItem) {
    if (!activeDs) return
    const vals: Record<string, string> = {}
    for (const col of activeDs.columns) {
      const v = row?.data[col.key]
      vals[col.key] = v === null || v === undefined ? '' : String(v)
    }
    setEditingRowId(row?.id ?? null)
    setRowValues(vals)
    setRowInitialSnap(JSON.stringify(vals))
    setRowSheetOpen(true)
  }

  async function saveRow() {
    if (!activeDs) return
    setSavingRow(true)
    try {
      if (editingRowId) {
        await request(`/api/alurkerja/datasets/${activeDs.id}/rows/${editingRowId}`, 'PUT', { data: rowValues })
        toast.success('Baris diperbarui.')
      } else {
        await request(`/api/alurkerja/datasets/${activeDs.id}/rows`, 'POST', { data: rowValues })
        toast.success('Baris ditambahkan.')
      }
      setRowSheetOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan baris.')
    } finally {
      setSavingRow(false)
    }
  }

  async function deleteRow(rowId: number) {
    if (!activeDs) return
    try {
      await request(`/api/alurkerja/datasets/${activeDs.id}/rows/${rowId}`, 'DELETE')
      toast.success('Baris dihapus.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus baris.')
    }
  }

  const importFields = useMemo<ImportField[]>(
    () =>
      (activeDs?.columns ?? []).map((c) => ({
        id: c.key,
        label: c.label,
        required: c.required,
        hint: c.type === 'select' && c.options?.length ? `Pilihan: ${c.options.join(', ')}` : COL_TYPE_LABELS[c.type],
      })),
    [activeDs],
  )

  const importExample = useMemo<string[][] | undefined>(() => {
    if (!activeDs?.columns.length) return undefined
    const header = activeDs.columns.map((c) => c.label)
    const sample = activeDs.columns.map((c) => {
      if (c.type === 'number') return '10'
      if (c.type === 'date') return '2026-12-20'
      if (c.type === 'email') return 'tim@contoh.id'
      if (c.type === 'url') return 'https://contoh.id'
      if (c.type === 'select') return c.options?.[0] ?? ''
      return `Contoh ${c.label}`
    })
    return [header, sample]
  }, [activeDs])

  const tsvRows = useMemo(() => {
    if (!activeDs) return []
    return [
      activeDs.columns.map((c) => c.label),
      ...activeDs.rows.map((r) => activeDs.columns.map((c) => r.data[c.key] ?? '')),
    ]
  }, [activeDs])

  const canManage = Boolean(listData?.canManage)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Set"
        description="Tabel daftar, misalnya divisi atau klien, yang menjadi sumber pilihan di semua alur kerja. Isinya bisa ditempel dari Excel."
        actions={
          canManage ? (
            <Button size="sm" onClick={openNewDataSet}>
              <Plus />
              Data Set baru
            </Button>
          ) : undefined
        }
      />

      {listError && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{listError instanceof Error ? listError.message : 'Gagal memuat Data Set.'}</AlertDescription>
        </Alert>
      )}

      {listLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (listData?.dataSets ?? []).length === 0 ? (
        <EmptyState
          icon={Database}
          title="Belum ada Data Set"
          description="Buat Data Set pertama untuk menyimpan daftar referensi (divisi, klien, vendor, lokasi) yang bisa dipakai oleh isian pilihan tunggal."
          action={
            canManage ? (
              <Button size="sm" onClick={openNewDataSet}>
                <Plus />
                Buat Data Set
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(listData?.dataSets ?? []).map((ds) => (
              <Button
                key={ds.id}
                type="button"
                size="sm"
                variant={ds.id === activeId ? 'secondary' : 'outline'}
                onClick={() => {
                  setSearch('')
                  navigate(`/app/datasets/${ds.id}`)
                }}
              >
                <Database className="size-3.5" />
                {ds.name}
                <Badge variant="outline" className="ml-1 text-[11px] tabular-nums">
                  {ds.rowCount}
                </Badge>
              </Button>
            ))}
          </div>

          {detailLoading || !activeDs ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="space-y-4 rounded-xl border bg-card p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{activeDs.name}</h2>
                  {activeDs.description && <p className="text-sm text-muted-foreground">{activeDs.description}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {activeDs.columns.map((c) => (
                      <Badge key={c.key} variant="secondary" className="font-mono text-[11px]">
                        {c.label} ({c.type})
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CopyTsv rows={tsvRows} label="Salin untuk Excel" />
                  <Button asChild size="sm" variant="outline">
                    <a href={`/api/alurkerja/datasets/${activeDs.id}/export${debouncedSearch ? `?q=${encodeURIComponent(debouncedSearch)}` : ''}`}>
                      <Download />
                      Ekspor CSV
                    </a>
                  </Button>
                  {canManage && (
                    <>
                      <Button type="button" size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                        <Upload />
                        Impor dari Excel atau CSV
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => openEditDataSet(activeDs)}>
                        <Settings2 />
                        Kolom
                      </Button>
                      <Button type="button" size="sm" onClick={() => openRowSheet()}>
                        <Plus />
                        Tambah baris
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className="relative max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  className="h-9 pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari baris..."
                  aria-label="Cari baris Data Set"
                />
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {activeDs.columns.map((col) => (
                        <TableHead key={col.key} className="whitespace-nowrap">
                          {col.label}
                          {col.required && <span className="text-destructive"> *</span>}
                        </TableHead>
                      ))}
                      {canManage && <TableHead className="w-20 text-right">Aksi</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeDs.rows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={activeDs.columns.length + (canManage ? 1 : 0)} className="h-24 text-center text-muted-foreground">
                          {debouncedSearch ? 'Tidak ada baris yang cocok.' : 'Belum ada baris data.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      activeDs.rows.map((row) => (
                        <TableRow key={row.id}>
                          {activeDs.columns.map((col, idx) => {
                            const val = row.data[col.key]
                            return (
                              <TableCell key={col.key} className={idx === 0 ? 'font-medium' : ''}>
                                {val === null || val === undefined || val === '' ? (
                                  <span className="text-muted-foreground">—</span>
                                ) : (
                                  String(val)
                                )}
                              </TableCell>
                            )
                          })}
                          {canManage && (
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  aria-label="Ubah baris"
                                  onClick={() => openRowSheet(row)}
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-7 text-muted-foreground hover:text-destructive"
                                  aria-label="Hapus baris"
                                  onClick={() => void deleteRow(row.id)}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Data Set & Columns Sheet */}
      <FormSheet
        open={dsSheetOpen}
        onOpenChange={setDsSheetOpen}
        title={editingDsId ? 'Ubah Data Set dan kolomnya' : 'Data Set baru'}
        description="Tentukan nama dan jenis setiap kolom. Isi baris diperiksa menurut jenis kolomnya."
        dirty={dsDirty}
        busy={savingDs}
        wide
        onSubmit={saveDataSet}
        footer={
          editingDsId ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={savingDs}
              onClick={() => {
                setDsSheetOpen(false)
                setDeleteDsOpen(true)
              }}
            >
              <Trash2 />
              Hapus Data Set
            </Button>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ds-name">Nama Data Set</Label>
            <Input id="ds-name" value={dsName} onChange={(e) => setDsName(e.target.value)} required placeholder="Misal: Daftar Divisi" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ds-desc">Deskripsi</Label>
            <Textarea id="ds-desc" rows={2} value={dsDesc} onChange={(e) => setDsDesc(e.target.value)} placeholder="Opsional" />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label>Kolom ({dsCols.length})</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setDsCols((prev) => [
                    ...prev,
                    { key: `kolom_${prev.length + 1}`, label: `Kolom ${prev.length + 1}`, type: 'text', required: false, optionsText: '' },
                  ])
                }
              >
                <Plus />
                Tambah kolom
              </Button>
            </div>

            {dsCols.map((col, idx) => (
              <div key={idx} className="space-y-2 rounded-lg border p-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Nama kolom</Label>
                    <Input
                      value={col.label}
                      onChange={(e) => {
                        const nextLabel = e.target.value
                        setDsCols((prev) =>
                          prev.map((c, i) =>
                            i === idx
                              ? { ...c, label: nextLabel, ...(!editingDsId ? { key: slugKey(nextLabel) } : {}) }
                              : c,
                          ),
                        )
                      }}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Kode (huruf kecil, angka, garis bawah)</Label>
                    <Input
                      className="font-mono text-xs"
                      value={col.key}
                      onChange={(e) =>
                        setDsCols((prev) => prev.map((c, i) => (i === idx ? { ...c, key: e.target.value } : c)))
                      }
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Jenis</Label>
                    <select
                      className="flex h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                      value={col.type}
                      onChange={(e) =>
                        setDsCols((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, type: e.target.value as DataSetColumnType } : c)),
                        )
                      }
                    >
                      {DATA_SET_COLUMN_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {COL_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {col.type === 'select' && (
                  <div className="space-y-1">
                    <Label className="text-xs">Daftar pilihan (pisahkan dengan koma)</Label>
                    <Input
                      value={col.optionsText}
                      onChange={(e) =>
                        setDsCols((prev) => prev.map((c, i) => (i === idx ? { ...c, optionsText: e.target.value } : c)))
                      }
                      placeholder="Aktif, Nonaktif"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={col.required}
                      onCheckedChange={(v) =>
                        setDsCols((prev) => prev.map((c, i) => (i === idx ? { ...c, required: v === true } : c)))
                      }
                    />
                    Wajib diisi
                  </label>
                  {dsCols.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-destructive"
                      onClick={() => setDsCols((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="size-3.5" />
                      Hapus
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </FormSheet>

      {/* Add / Edit Row Sheet */}
      <FormSheet
        open={rowSheetOpen}
        onOpenChange={setRowSheetOpen}
        title={editingRowId ? 'Ubah baris' : `Tambah baris — ${activeDs?.name ?? ''}`}
        dirty={rowDirty}
        busy={savingRow}
        onSubmit={saveRow}
      >
        <div className="space-y-4">
          {(activeDs?.columns ?? []).map((col) => (
            <div key={col.key} className="space-y-1.5">
              <Label htmlFor={`row-${col.key}`}>
                {col.label}
                {col.required && <span className="text-destructive"> *</span>}
              </Label>
              {col.type === 'select' ? (
                <select
                  id={`row-${col.key}`}
                  className="flex h-9 w-full rounded-md border bg-background px-2.5 text-sm"
                  value={rowValues[col.key] ?? ''}
                  required={col.required}
                  onChange={(e) => setRowValues((prev) => ({ ...prev, [col.key]: e.target.value }))}
                >
                  <option value="">— Pilih —</option>
                  {(col.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id={`row-${col.key}`}
                  type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : col.type === 'email' ? 'email' : col.type === 'url' ? 'url' : 'text'}
                  required={col.required}
                  value={rowValues[col.key] ?? ''}
                  onChange={(e) => setRowValues((prev) => ({ ...prev, [col.key]: e.target.value }))}
                />
              )}
            </div>
          ))}
        </div>
      </FormSheet>

      {/* Starter PasteImport for CSV/TSV */}
      {activeDs && (
        <PasteImport
          open={importOpen}
          onOpenChange={setImportOpen}
          title={`Impor baris ke ${activeDs.name}`}
          fields={importFields}
          example={importExample}
          preview={async (records: ImportRecord[]) => {
            const res = await request<{ issues: DataSetImportIssue[] }>(
              `/api/alurkerja/datasets/${activeDs.id}/import`,
              'POST',
              { mode: 'preview', records },
            )
            return res.issues
          }}
          commit={async (records: ImportRecord[]) => {
            const res = await request<{ inserted: number }>(
              `/api/alurkerja/datasets/${activeDs.id}/import`,
              'POST',
              { mode: 'commit', records },
            )
            return `${res.inserted} baris berhasil diimpor ke ${activeDs.name}.`
          }}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['/api/alurkerja/datasets'] })
            if (detailUrl) void qc.invalidateQueries({ queryKey: [detailUrl] })
          }}
        />
      )}

      <ConfirmDialog
        open={deleteDsOpen}
        onOpenChange={setDeleteDsOpen}
        title="Hapus Data Set?"
        description={`Data Set "${activeDs?.name ?? ''}" beserta seluruh barisnya akan dihapus permanen.`}
        confirmLabel={deletingDs ? 'Menghapus…' : 'Hapus'}
        destructive
        onConfirm={() => void confirmDeleteDataSet()}
      />
    </div>
  )
}

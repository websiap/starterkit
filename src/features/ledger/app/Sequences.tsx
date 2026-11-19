/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import { sequenceExample, type Sequence } from '../sequences'
import { Field } from './ui'

type Draft = { prefix: string; nextNumber: string; padding: string }
const draftOf = (sequence: Sequence): Draft => ({ prefix: sequence.prefix, nextNumber: String(sequence.nextNumber), padding: String(sequence.padding) })
const numberOf = (text: string) => (/^\d{1,10}$/.test(text.trim()) ? Number(text) : NaN)

/** One document type: its prefix, next number, and digits, with the number it will hand out next. */
function SequenceCard({ sequence }: { sequence: Sequence }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft>(() => draftOf(sequence))
  const [errors, setErrors] = useState<{ prefix?: string; nextNumber?: string; padding?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const id = `sequence-${sequence.docType}`
  const next = numberOf(draft.nextNumber)
  const padding = numberOf(draft.padding)
  const changed = draft.prefix !== sequence.prefix || next !== sequence.nextNumber || padding !== sequence.padding
  const example = Number.isFinite(next) && Number.isFinite(padding) ? sequenceExample({ prefix: draft.prefix.trim(), nextNumber: next, padding: Math.min(Math.max(padding, 1), 10) }) : '—'
  const set = (field: keyof Draft, value: string) => { setDraft({ ...draft, [field]: value }); setErrors({}) }

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request(`/api/admin/ledger/sequences/${encodeURIComponent(sequence.docType)}`, 'PUT', { prefix: draft.prefix, nextNumber: next, padding })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/ledger/sequences'] })
      toast.success(`Penomoran ${sequence.label.toLowerCase()} disimpan.`)
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof Draft }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  return <Card>
    <CardHeader>
      <CardTitle>{sequence.label}</CardTitle>
      <CardDescription>Nomor berikutnya: <span className="font-mono text-foreground">{example}</span></CardDescription>
    </CardHeader>
    <CardContent>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save() }}>
        {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id={`${id}-prefix`} label="Awalan" error={errors.prefix}>
            <Input id={`${id}-prefix`} value={draft.prefix} maxLength={10} aria-invalid={!!errors.prefix} onChange={(event) => set('prefix', event.target.value)} />
          </Field>
          <Field id={`${id}-next`} label="Nomor berikutnya" error={errors.nextNumber}>
            <Input id={`${id}-next`} inputMode="numeric" value={draft.nextNumber} aria-invalid={!!errors.nextNumber} onChange={(event) => set('nextNumber', event.target.value)} />
          </Field>
          <Field id={`${id}-padding`} label="Jumlah digit" error={errors.padding}>
            <Input id={`${id}-padding`} inputMode="numeric" value={draft.padding} aria-invalid={!!errors.padding} onChange={(event) => set('padding', event.target.value)} />
          </Field>
        </div>
        <Button type="submit" size="sm" disabled={busy || !changed || !Number.isFinite(next) || !Number.isFinite(padding)}>Simpan</Button>
      </form>
    </CardContent>
  </Card>
}

/** /admin/sequences: prefix, next number, and digits of every document type's numbers (R-NUM-2). */
export default function Sequences() {
  const { data, isPending, error, refetch } = useQuery<{ items: Sequence[] }>({ queryKey: ['/api/admin/ledger/sequences'] })
  if (isPending) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-40 w-full max-w-3xl" /></div>
  if (error || !data) return <EmptyState title="Gagal memuat penomoran." description={error?.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
  return <div className="space-y-6">
    <PageHeader title="Penomoran" description="Awalan dan urutan nomor tiap jenis dokumen. Nomor yang sudah dipakai dilewati otomatis, dan dokumen lama tidak berubah." />
    <div className="grid max-w-3xl gap-4">{data.items.map((sequence) => <SequenceCard key={`${sequence.docType}:${sequence.prefix}:${sequence.nextNumber}:${sequence.padding}`} sequence={sequence} />)}</div>
  </div>
}

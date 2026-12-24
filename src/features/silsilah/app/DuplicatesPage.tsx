/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { Skeleton } from '@/ui/components/skeleton'
import { RequestError, request } from '@/ui/shared'
import type { DuplicatePair, DuplicateSide, MergeResult } from '../contract'
import { useAccess, useLive } from './api'
import { dateText } from './dateText'

const GENDERS = { female: 'Perempuan', male: 'Laki-laki', unspecified: 'Tidak disebut' } as const

function Side({ side, onKeep }: { side: DuplicateSide; onKeep: () => void }) {
  return <div className="flex flex-1 flex-col gap-3 rounded-lg border p-4">
    <div>
      <Link className="font-medium hover:text-primary hover:underline" to={`/app/orang/${side.id}`}>{side.displayName}</Link>
      <dl className="mt-1 space-y-0.5 text-sm text-muted-foreground">
        <div>{GENDERS[side.gender]}</div>
        <div>{side.birthDate ? `Lahir ${dateText(side.birthDate, side.birthDatePrecision)}` : 'Lahir tidak diketahui'}{side.deathDate ? `, wafat ${dateText(side.deathDate)}` : ''}</div>
        {side.city ? <div>{side.city}</div> : null}
        <div>{side.relationships} hubungan{side.photoKey ? ', ada foto' : ''}</div>
      </dl>
    </div>
    <Button className="mt-auto" onClick={onKeep} size="sm" variant="outline">Pertahankan ini</Button>
  </div>
}

/** People who may be the same person twice. Merging keeps one record, fills its gaps from the other, and moves the links. */
export default function DuplicatesPage() {
  useLive()
  const canEdit = useAccess().data?.me.canEdit
  const pairs = useQuery({ queryKey: ['/api/silsilah/duplicates'], queryFn: () => request<{ pairs: DuplicatePair[] }>('/api/silsilah/duplicates'), enabled: canEdit === true })
  const [choice, setChoice] = useState<{ keep: DuplicateSide; remove: DuplicateSide }>()

  if (canEdit === false) return <PageHeader title="Duplikat" description="Hanya yang boleh menyunting bisa menggabungkan orang." />
  if (pairs.isLoading || canEdit === undefined) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 w-full" /></div>

  async function merge() {
    const { keep, remove } = choice!
    try {
      const result = await request<MergeResult>('/api/silsilah/merge', 'POST', { keepId: keep.id, removeId: remove.id, keepVersion: keep.version, removeVersion: remove.version })
      toast.success(`Digabung. ${result.moved} hubungan dipindahkan${result.skipped ? `, ${result.skipped} dilewati karena sudah ada atau tidak mungkin` : ''}.`)
    } catch (error) {
      void request('/api/silsilah/duplicates').catch(() => undefined)
      throw error instanceof RequestError ? error : new Error('Gagal menggabungkan. Coba lagi.')
    }
  }

  return <div className="space-y-6">
    <PageHeader title="Duplikat" description="Orang dengan nama dan tahun lahir yang mirip. Periksa, lalu gabungkan yang memang sama. Penggabungan tidak bisa diurungkan." />
    {pairs.data?.pairs.length ? <div className="space-y-4">
      {pairs.data.pairs.map((pair) => <Card key={`${pair.a.id}-${pair.b.id}`}>
        <CardContent className="flex flex-col gap-3 sm:flex-row">
          <Side onKeep={() => setChoice({ keep: pair.a, remove: pair.b })} side={pair.a} />
          <Side onKeep={() => setChoice({ keep: pair.b, remove: pair.a })} side={pair.b} />
        </CardContent>
      </Card>)}
    </div> : <p className="text-sm text-muted-foreground">Tidak ada orang yang tampak ganda.</p>}
    {choice ? <ConfirmDialog confirmLabel="Gabungkan" description={`${choice.remove.displayName} dihapus; datanya yang belum ada di ${choice.keep.displayName} dan hubungannya dipindahkan. Ini tidak bisa diurungkan.`}
      destructive onConfirm={merge} onOpenChange={(open) => { if (!open) setChoice(undefined) }} open title={`Pertahankan ${choice.keep.displayName}?`} /> : null}
  </div>
}

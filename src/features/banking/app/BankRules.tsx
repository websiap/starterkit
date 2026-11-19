/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, ArrowUp, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { useMoney } from '@/features/ledger/app/ui'
import { DIRECTION_LABELS, FIELD_LABELS, OP_LABELS, type BankRule, type RuleCondition } from '../contract'
import { RuleSheet } from './RuleSheet'

/** /app/banking/rules: the rules in the order they run (the first that fits a line wins), with their switches, order buttons, and form. */
export default function BankRules() {
  const { format } = useMoney()
  const { data, isPending, error } = useQuery<{ items: BankRule[] }>({ queryKey: ['/api/bank-rules'] })
  const [editing, setEditing] = useState<BankRule | 'new' | null>(null)
  const [removing, setRemoving] = useState<BankRule | null>(null)
  const rules = data?.items ?? []

  const describe = (condition: RuleCondition) => {
    const field = FIELD_LABELS[condition.field]
    if (condition.field !== 'amount') return `${field} ${OP_LABELS[condition.op]} "${condition.value}"`
    return condition.op === 'between' ? `${field} antara ${format(condition.value)} dan ${format(condition.value2 ?? condition.value)}` : `${field} ${OP_LABELS[condition.op]} ${format(condition.value)}`
  }
  const run = async (action: () => Promise<unknown>, failure: string) => { try { await action() } catch (problem) { toast.error(problem instanceof Error ? problem.message : failure) } }

  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/banking', label: 'Kas & Bank' }} title="Aturan bank"
      description="Mengategorikan mutasi bank yang berulang, misalnya biaya administrasi atau bunga. Aturan dijalankan dari atas ke bawah; yang pertama cocok dipakai."
      actions={<Button onClick={() => setEditing('new')}><Plus />Aturan baru</Button>} />
    {error ? <p className="text-sm text-destructive">{error.message}</p> : isPending ? <Skeleton className="h-40 w-full" />
      : rules.length === 0 ? <EmptyState icon={Wand2} title="Belum ada aturan" description="Buat aturan untuk mutasi yang selalu dicatat sama, lalu terapkan saat menempel mutasi atau kapan saja dari tab Mutasi bank."
        action={<Button onClick={() => setEditing('new')}><Plus />Aturan baru</Button>} />
      : <ol className="space-y-3">
        {rules.map((rule, index) => <li key={rule.id} className={`rounded-lg border p-3 sm:p-4 ${rule.active ? '' : 'opacity-60'}`}>
          <div className="flex items-start gap-3">
            <div className="flex shrink-0 flex-col items-center gap-0.5">
              <Button variant="ghost" size="icon" className="size-7" aria-label={`Naikkan ${rule.name}`} disabled={index === 0} onClick={() => void run(() => request(`/api/bank-rules/${rule.id}/move`, 'POST', { direction: 'up' }), 'Gagal memindahkan.')}><ArrowUp /></Button>
              <span className="text-xs text-muted-foreground tabular-nums">{index + 1}</span>
              <Button variant="ghost" size="icon" className="size-7" aria-label={`Turunkan ${rule.name}`} disabled={index === rules.length - 1} onClick={() => void run(() => request(`/api/bank-rules/${rule.id}/move`, 'POST', { direction: 'down' }), 'Gagal memindahkan.')}><ArrowDown /></Button>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="text-left font-medium hover:underline" onClick={() => setEditing(rule)}>{rule.name}</button>
                <Badge variant="secondary">{DIRECTION_LABELS[rule.direction]}</Badge>
                {rule.auto_apply && <Badge variant="outline">Otomatis saat tempel</Badge>}
                {!rule.active && <Badge variant="outline">Nonaktif</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                {rule.conditions.map(describe).join(rule.match === 'all' ? ' dan ' : ' atau ')}
              </p>
              <p className="flex flex-wrap items-center gap-1 text-sm"><ArrowRight className="size-3.5 text-muted-foreground" />{rule.counter_account_name}{rule.contact_name && <span className="text-muted-foreground"> · {rule.contact_name}</span>}</p>
              <p className="text-xs text-muted-foreground">
                {rule.account_name ?? 'Semua rekening'} ·{' '}
                {rule.applied > 0 ? <Link className="underline-offset-2 hover:underline" to={rule.account_id ? `/app/banking/${rule.account_id}?tab=statement&status=categorized` : '/app/banking'}>{rule.applied} mutasi dikategorikan</Link> : 'Belum dipakai'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Switch checked={rule.active} aria-label={`Aktifkan ${rule.name}`} onCheckedChange={(active) => void run(() => request(`/api/bank-rules/${rule.id}/active`, 'POST', { active }), 'Gagal mengubah.')} />
              <RowActions label={`Aksi untuk aturan ${rule.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(rule) }]}
                danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(rule) }]} />
            </div>
          </div>
        </li>)}
      </ol>}
    <RuleSheet rule={editing === 'new' ? undefined : editing ?? undefined} open={editing !== null} onClose={() => setEditing(null)} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus aturan ${removing?.name ?? ''}?`} description="Mutasi yang sudah dikategorikan olehnya tetap dikategorikan; hanya aturannya yang hilang."
      onConfirm={async () => { await request(`/api/bank-rules/${removing!.id}`, 'DELETE'); toast.success('Aturan dihapus.') }} />
  </div>
}

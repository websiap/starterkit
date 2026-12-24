/** @jsxImportSource react */
// `/app/soal`: the banks, grouped by subject (SPEC 6).
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, Eye, EyeOff, Library, Pencil, Plus, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import type { BankSummary } from '../../contract'
import { useWords } from '../words'
import { AskDelete, failed, type Asking } from './Ask'
import { usedText } from './types'

export default function Banks() {
  const { data, error, refetch } = useQuery<{ banks: BankSummary[] }>({ queryKey: ['/api/ujian/banks'] }), navigate = useNavigate()
  const [form, setForm] = useState<BankSummary | 'new' | null>(null), [asking, setAsking] = useState<Asking | null>(null)
  const banks = data?.banks ?? [], on = banks.filter(bank => bank.active), off = banks.filter(bank => !bank.active)
  const subjects = [...new Set(on.map(bank => bank.subject))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b, 'id'))
  const switchTo = async (bank: BankSummary, active: boolean) => { await request(`/api/ujian/banks/${bank.id}`, 'PUT', { active }); toast.success(active ? 'Bank diaktifkan.' : 'Bank dinonaktifkan.', { description: active ? undefined : usedText(bank.used, 'Masih dipakai di ujian yang belum terbit') || undefined }) }
  const copy = async (bank: BankSummary) => { const { id } = await request<{ id: number }>(`/api/ujian/banks/${bank.id}/copy`, 'POST', {}); toast.success('Bank disalin.'); navigate(`/app/soal/${id}`) }
  const remove = (bank: BankSummary) => setAsking({
    title: `Hapus bank ${bank.name}?`, text: `Bank ini dan ${bank.questions} soalnya dihapus. Ujian yang sudah terbit tidak berubah. ${usedText(bank.used, 'Soalnya juga hilang dari ujian yang belum terbit')}`,
    off: bank.active ? () => switchTo(bank, false) : undefined, remove: async () => { await request(`/api/ujian/banks/${bank.id}`, 'DELETE'); toast.success('Bank dihapus.') },
  })
  const row = (bank: BankSummary) => <li key={bank.id} className="flex items-center gap-2 pr-3">
    <Link to={`/app/soal/${bank.id}`} className={`min-w-0 flex-1 rounded-md p-3 pl-4 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 ${bank.active ? '' : 'opacity-60'}`}><span className="block truncate font-medium">{bank.name}</span><span className="text-sm text-muted-foreground">{[`${bank.questions} soal`, bank.own ? bank.shared && 'dibagikan' : `milik ${bank.owner || 'akun yang dihapus'}`].filter(Boolean).join(' · ')}</span></Link>
    <RowActions label={`Pilihan untuk ${bank.name}`} actions={[
      { label: 'Ubah', icon: Pencil, hidden: !bank.mine, onSelect: () => setForm(bank) }, { label: bank.own ? 'Salin' : 'Salin jadi milikku', icon: Copy, onSelect: () => void copy(bank).catch(failed) },
      { label: bank.active ? 'Nonaktifkan' : 'Aktifkan lagi', icon: bank.active ? EyeOff : Eye, hidden: !bank.mine, onSelect: () => void switchTo(bank, !bank.active).catch(failed) },
    ]} danger={[{ label: 'Hapus', icon: Trash2, hidden: !bank.mine, onSelect: () => remove(bank) }]} /></li>
  const add = <Button onClick={() => setForm('new')}><Plus />Buat bank</Button>
  return <div className="space-y-6">
    <PageHeader title="Bank soal" description="Soal disimpan di sini, lalu dipilih untuk ujian." actions={banks.length > 0 && add} />
    {error ? <EmptyState title="Bank soal tidak bisa dimuat." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : !data ? <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
      : !banks.length ? <EmptyState icon={Library} title="Belum ada bank soal." description="Buat satu bank untuk setiap mata pelajaran dan tingkat, misalnya Matematika kelas 7." action={add} />
      : <>{subjects.map(subject => <section key={subject} className="space-y-2"><h2 className="text-sm font-medium text-muted-foreground">{subject || 'Lainnya'}</h2><ul className="divide-y rounded-xl border bg-card">{on.filter(bank => bank.subject === subject).map(row)}</ul></section>)}
        {off.length > 0 && <details className="space-y-2" open={!on.length}><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Nonaktif ({off.length})</summary><ul className="divide-y rounded-xl border bg-card">{off.map(row)}</ul></details>}</>}
    {form && <BankForm key={form === 'new' ? 'new' : form.id} bank={form === 'new' ? null : form} subjects={[...new Set(banks.map(bank => bank.subject).filter(Boolean))]} onClose={() => setForm(null)} onMade={id => navigate(`/app/soal/${id}`)} />}
    <AskDelete asking={asking} onClose={() => setAsking(null)} />
  </div>
}

function BankForm({ bank, subjects, onClose, onMade }: { bank: BankSummary | null; subjects: string[]; onClose: () => void; onMade: (id: number) => void }) {
  const first = { name: bank?.name ?? '', subject: bank?.subject ?? '', shared: bank?.shared ?? false }, words = useWords()
  const [value, setValue] = useState(first), [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function save() {
    if (!value.name.trim()) return setError('Nama bank wajib diisi.')
    setBusy(true)
    try {
      if (bank) await request(`/api/ujian/banks/${bank.id}`, 'PUT', value)
      else { const { id } = await request<{ id: number }>('/api/ujian/banks', 'POST', value); onMade(id) }
      toast.success('Bank disimpan.'); onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={bank ? 'Ubah bank' : 'Bank baru'} dirty={JSON.stringify(first) !== JSON.stringify(value)} busy={busy} onSubmit={() => void save()}>
    <div className="space-y-2"><Label htmlFor="bank-name">Nama bank</Label><Input id="bank-name" autoFocus maxLength={100} value={value.name} onChange={event => { setValue({ ...value, name: event.target.value }); setError('') }} aria-invalid={!!error || undefined} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>
    <div className="space-y-2"><Label htmlFor="bank-subject">{words.subject} (boleh kosong)</Label><Input id="bank-subject" maxLength={60} list="bank-subjects" value={value.subject} onChange={event => setValue({ ...value, subject: event.target.value })} /><datalist id="bank-subjects">{subjects.map(subject => <option key={subject} value={subject} />)}</datalist></div>
    <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={value.shared} onCheckedChange={shared => setValue({ ...value, shared: shared === true })} /><span><b className="block font-medium">Bagikan</b><span className="text-muted-foreground">Pengajar lain bisa melihat, memakai, dan menyalin soalnya. Hanya kamu dan admin yang bisa mengubah.</span></span></label>
  </FormSheet>
}

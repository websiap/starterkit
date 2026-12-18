/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { ShieldBan, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Tombstone } from '@/features/memokit/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { PageHeader, EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { t } from '@/locale'

export default function Tombstones() {
  const [items, setItems] = useState<Tombstone[]>([])
  const [loading, setLoading] = useState(true)
  async function load() { try { setItems(await request<Tombstone[]>('/api/memokit/tombstones')) } catch (error) { toast.error(error instanceof Error ? error.message : t('Permintaan gagal.')) } finally { setLoading(false) } }
  useEffect(() => { void load() }, [])
  async function remove(item: Tombstone) {
    if (!window.confirm(t('Izinkan memori ini disimpan kembali?'))) return
    try { await request(`/api/memokit/tombstones/${item.id}`, 'DELETE'); setItems((current) => current.filter((entry) => entry.id !== item.id)); toast.success(t('Memori dapat disimpan kembali.')) }
    catch (error) { toast.error(error instanceof Error ? error.message : t('Permintaan gagal.')) }
  }
  return <div className="mx-auto w-full max-w-5xl space-y-6"><PageHeader title={t('Daftar Tolak')} description={t('Memori yang ditolak karena keliru tidak akan disimpan kembali sampai Anda menghapus batasannya.')} actions={<Badge variant="secondary">{items.length} {t('entri')}</Badge>} />
    {loading ? <p className="text-sm text-muted-foreground">{t('Memuat Daftar Tolak…')}</p> : items.length ? <div className="grid gap-3">{items.map((item) => <Card key={item.id}><CardContent className="flex min-w-0 items-start justify-between gap-4 p-4"><div className="min-w-0 space-y-2"><div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{item.reason}</Badge><span className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</span></div><p className="break-words text-sm leading-6">{item.preview}</p></div><Button variant="outline" size="sm" className="shrink-0" onClick={() => void remove(item)}><Trash2 />{t('Izinkan lagi')}</Button></CardContent></Card>)}</div> : <EmptyState icon={ShieldBan} title={t('Daftar Tolak masih kosong.')} description={t('Memori yang Anda lupakan dengan alasan keliru akan muncul di sini.')} />}</div>
}

/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2 } from 'lucide-react'
import { toast } from 'sonner'
import type { NewLink, ShareLink } from '@/features/alurkerja/contract-automation'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { CopyOnce } from './CopyOnce'
import { linkState } from './links'

/** Links that let someone without an account fill in and complete one task of a run. */
export function TaskLinks({ runId, taskKey, taskTitle }: { runId: number; taskKey: string; taskTitle: string }) {
  const qc = useQueryClient()
  const url = `/api/alurkerja/links?runId=${runId}`
  const [open, setOpen] = useState(false)
  const [expiresOn, setExpiresOn] = useState('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<string | null>(null)
  const { data } = useQuery<ShareLink[]>({ queryKey: [url], enabled: open })
  const links = (data ?? []).filter((l) => l.taskKey === taskKey)

  async function act(work: () => Promise<void>, failure: string) {
    setBusy(true)
    try {
      await work()
      await qc.invalidateQueries({ queryKey: [url] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failure)
    } finally {
      setBusy(false)
    }
  }
  const create = () => act(async () => {
    const link = await request<NewLink>('/api/alurkerja/links', 'POST', { kind: 'task', runId, taskKey, expiresOn: expiresOn || null })
    setOpen(false)
    setExpiresOn('')
    setMade(link.url)
  }, 'Gagal membuat tautan.')

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Link2 className="size-3.5" />
        Tautan publik
      </Button>
      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title={`Tautan publik: ${taskTitle}`}
        description="Siapa pun yang memegang tautan bisa melihat isian tugas ini, mengisinya, dan menyelesaikannya tanpa akun."
        dirty={expiresOn !== ''}
        busy={busy}
        submitLabel="Buat tautan"
        onSubmit={() => void create()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-link-expires">Berlaku sampai (opsional)</Label>
          <Input id="ak-link-expires" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          <p className="text-xs text-muted-foreground">Tautan berhenti sendiri saat tugas selesai.</p>
        </div>
        {links.length > 0 && (
          <div className="space-y-2">
            <Label>Tautan yang pernah dibuat</Label>
            {links.map((l) => {
              const state = linkState(l)
              return (
                <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <div className="min-w-0">
                    <Badge variant={state.active ? 'default' : 'outline'}>{state.label}</Badge>
                    <p className="mt-1 text-xs text-muted-foreground">Dibuat {l.createdByName}</p>
                  </div>
                  {state.active && (
                    <Button type="button" size="sm" variant="ghost" className="text-destructive" disabled={busy}
                      onClick={() => void act(async () => { await request(`/api/alurkerja/links/${l.id}`, 'DELETE') }, 'Gagal mencabut tautan.')}>
                      Cabut
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </FormSheet>
      <CopyOnce value={made} title="Tautan publik siap" description="Salin sekarang: demi keamanan, tautan ini tidak bisa ditampilkan lagi." onClose={() => setMade(null)} />
    </>
  )
}

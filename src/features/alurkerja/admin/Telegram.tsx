/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import type { TelegramBot } from '@/features/alurkerja/contract-automation'
import { formatMoment } from '@/features/alurkerja/app/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'

const TELEGRAM = '/api/admin/alurkerja/telegram'

/** The organization's bot. Each member links an own chat from the notification bell (app/TelegramConnect.tsx). */
export function Telegram() {
  const qc = useQueryClient()
  const { data, error } = useQuery<{ bot: TelegramBot | null }>({ queryKey: [TELEGRAM] })
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)

  const reload = () => Promise.all([
    qc.invalidateQueries({ queryKey: [TELEGRAM] }),
    qc.invalidateQueries({ queryKey: ['/api/alurkerja/notifications'] }),
  ])

  function start() {
    setToken('')
    setOpen(true)
  }

  async function save() {
    setBusy(true)
    try {
      const { bot } = await request<{ bot: TelegramBot }>(TELEGRAM, 'PUT', { token })
      setOpen(false)
      await reload()
      toast.success(`@${bot.username} terpasang.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memasang bot.')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <Skeleton className="h-32 w-full" />
  const { bot } = data
  return (
    <div className="space-y-3">
      {bot ? (
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div>
            <h2 className="font-medium break-all">@{bot.username}</h2>
            <p className="text-sm break-words text-muted-foreground">
              {bot.linked === 0 ? 'Belum ada anggota yang terhubung' : `${bot.linked} anggota terhubung`} · tautan pesan ke {bot.origin}
            </p>
          </div>
          {bot.lastError && (
            <Alert variant="destructive">
              <AlertDescription>Kiriman terakhir gagal{bot.lastErrorAt === null ? '' : ` (${formatMoment(bot.lastErrorAt)})`}: {bot.lastError}</AlertDescription>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">Setiap anggota menghubungkan Telegram-nya sendiri dari lonceng notifikasi.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={start}>Pasang ulang token</Button>
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRemoving(true)}>Putuskan bot</Button>
          </div>
        </section>
      ) : (
        <EmptyState
          icon={Send}
          title="Belum ada bot Telegram"
          description="Dengan bot, anggota bisa menerima pengingat tenggat dan notifikasi lain di Telegram, juga saat aplikasi tertutup."
          action={<Button size="sm" onClick={start}>Pasang bot</Button>}
        />
      )}
      <p className="text-xs break-words text-muted-foreground">
        Pesan berisi judul yang sama dengan lonceng notifikasi (nama tugas dan eksekusi) dan tautannya, tanpa jawaban isian. Isinya melewati server Telegram.
      </p>
      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title={bot ? 'Pasang ulang token' : 'Pasang bot Telegram'}
        description="Pakai bot khusus untuk aplikasi ini: pesan masuk ke bot akan diarahkan ke sini."
        dirty={token !== ''}
        busy={busy}
        submitLabel="Pasang"
        onSubmit={() => void save()}
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Di Telegram, buka <a className="underline" href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a>{bot ? `, kirim /token, lalu pilih @${bot.username}.` : ' dan kirim /newbot.'}</li>
          <li>{bot ? 'Salin token yang diberikan.' : 'Ikuti pertanyaannya, lalu salin token yang diberikan.'}</li>
          <li>Tempel token itu di bawah ini.</li>
        </ol>
        <div className="space-y-2">
          <Label htmlFor="ak-telegram-token">Token bot</Label>
          <Input id="ak-telegram-token" type="password" autoComplete="off" required maxLength={150} value={token} placeholder="123456:ABC-DEF..." onChange={(e) => setToken(e.target.value)} />
          <p className="text-xs text-muted-foreground">Disimpan terenkripsi dan tidak ditampilkan lagi.</p>
        </div>
      </FormSheet>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Putuskan @${bot?.username ?? ''}?`}
        description={`${bot?.linked ?? 0} anggota yang terhubung berhenti menerima notifikasi di Telegram, dan harus menghubungkan lagi bila bot dipasang kembali.`}
        confirmLabel="Putuskan bot"
        destructive
        onConfirm={async () => {
          await request(TELEGRAM, 'DELETE')
          setRemoving(false)
          await reload()
          toast.success('Bot Telegram diputuskan.')
        }}
      />
    </div>
  )
}

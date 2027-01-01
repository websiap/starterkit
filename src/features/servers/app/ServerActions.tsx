/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, KeyRound, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { RECORDING_DAYS, type ServerView } from '@/features/servers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { RowActions } from '@/ui/RowActions'
import { RequestError, request } from '@/ui/shared'
import { CopyCommand } from './AccessPanel'
import { NewTokenDialog, RenameServerDialog } from './ServerDialogs'

const UNINSTALL_COMMAND = 'sudo websiap-agent uninstall'

type RemoveError = {
  code: string
  message: string
}

const KNOWN_UNINSTALL_CODES = new Set([
  'uninstall_failed',
  'removed_not_deleted',
  'uncertain',
  'offline',
  'unsupported',
  'busy',
  'updating',
  'pending_reinstall',
  'not_found',
])

const UNCERTAIN_FALLBACK_MESSAGE =
  'Jawaban dari server hilang atau tidak dikenali. Belum bisa dipastikan apakah agent sudah tercopot dari server. Anda aman mencoba lagi atau memilih "Hapus dari aplikasi saja".'

/** Classifies a failed uninstall-and-delete response so unknown/network errors are never reported as "failed to remove". */
export function classifyUninstallError(error: unknown): RemoveError {
  if (error instanceof RequestError) {
    const rawCode = (error.data as { code?: unknown } | null)?.code
    if (typeof rawCode === 'string' && KNOWN_UNINSTALL_CODES.has(rawCode)) {
      return { code: rawCode, message: error.message }
    }
    if (error.status === 404) {
      return { code: 'not_found', message: error.message || 'Server tidak ditemukan.' }
    }
    return { code: 'uncertain', message: UNCERTAIN_FALLBACK_MESSAGE }
  }
  return { code: 'uncertain', message: UNCERTAIN_FALLBACK_MESSAGE }
}

/** An admin's menu for one server: rename, new install command, delete (optionally removing the agent first). */
export function ServerActions({ server, afterDelete }: { server: ServerView; afterDelete?: string }) {
  const [open, setOpen] = useState<'rename' | 'token' | 'delete' | null>(null)
  const navigate = useNavigate()
  return <>
    <RowActions label={`Aksi untuk ${server.name}`}
      actions={[
        { label: 'Ganti nama', icon: Pencil, onSelect: () => setOpen('rename') },
        { label: 'Pasang ulang agent', icon: KeyRound, onSelect: () => setOpen('token') },
      ]}
      danger={[{ label: 'Hapus server', icon: Trash2, onSelect: () => setOpen('delete') }]} />
    {open === 'rename' && <RenameServerDialog server={server} onClose={() => setOpen(null)} />}
    {open === 'token' && <NewTokenDialog server={server} onClose={() => setOpen(null)} />}
    {open === 'delete' && <DeleteServerDialog server={server} afterDelete={afterDelete} navigate={navigate} onClose={() => setOpen(null)} />}
  </>
}

function DeleteServerDialog({
  server, afterDelete, navigate, onClose,
}: { server: ServerView; afterDelete?: string; navigate: ReturnType<typeof useNavigate>; onClose: () => void }) {
  const canUninstall = server.online && server.self_uninstall_supported
  const oldOnlineAgent = server.online && !server.self_uninstall_supported
  const [uninstallAgent, setUninstallAgent] = useState(canUninstall)
  const [busy, setBusy] = useState<'uninstall' | 'app-only' | null>(null)
  const [failure, setFailure] = useState<RemoveError | null>(null)

  const wantsUninstall = canUninstall && uninstallAgent

  async function runDelete(withUninstall: boolean) {
    setBusy(withUninstall ? 'uninstall' : 'app-only')
    try {
      const path = withUninstall ? `/api/admin/servers/${server.id}?uninstall=1` : `/api/admin/servers/${server.id}`
      const result = await request<{ deleted: true; uninstalled?: boolean }>(path, 'DELETE')
      setFailure(null)
      toast.success(result.uninstalled ? `${server.name} dihapus dan agent dicopot dari server.` : `${server.name} dihapus.`)
      onClose()
      if (afterDelete) navigate(afterDelete)
    } catch (error) {
      if (withUninstall) {
        setFailure(classifyUninstallError(error))
        return
      }
      toast.error(error instanceof Error ? error.message : 'Gagal menghapus server.')
    } finally {
      setBusy(null)
    }
  }

  const removedNotDeleted = failure?.code === 'removed_not_deleted'
  const uncertain = failure?.code === 'uncertain'
  const isAmber = uncertain || removedNotDeleted
  const showManualCommand = !canUninstall || failure?.code === 'offline' || failure?.code === 'unsupported'
  const showRetry = !!failure && !removedNotDeleted && failure.code !== 'pending_reinstall' && failure.code !== 'offline' && failure.code !== 'unsupported' && failure.code !== 'not_found'
  const failureTitle = removedNotDeleted
    ? 'Agent sudah dicopot, tetapi server belum terhapus.'
    : uncertain
      ? 'Status pencopotan belum bisa dipastikan.'
      : failure?.code === 'not_found'
        ? 'Server sudah tidak ada di daftar.'
        : 'Agent belum berhasil dicopot.'
  const checkboxId = `uninstall-agent-${server.id}`

  return <AlertDialog open onOpenChange={(value) => { if (!value && !busy) onClose() }}>
    <AlertDialogContent className="max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto p-4 sm:gap-4 sm:p-6">
      <AlertDialogHeader className="place-items-start gap-1 text-left">
        <AlertDialogTitle>Hapus {server.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          Server akan dihapus dari daftar. Riwayat sesi dan rekamannya tetap tersimpan di &ldquo;Server yang dihapus&rdquo; hingga {RECORDING_DAYS} hari setelah sesi berakhir.
        </AlertDialogDescription>
      </AlertDialogHeader>

      <div className="space-y-2.5 text-sm sm:space-y-3">
        <Alert className="py-2.5 sm:py-3">
          <AlertTriangle />
          <AlertDescription className="text-xs sm:text-sm">
            <ul className="list-disc space-y-0.5 pl-4 text-left sm:space-y-1">
              <li>Terminal web ke server ini akan hilang. Pastikan Anda masih bisa masuk lewat SSH atau konsol provider VPS.</li>
              <li>Program yang dijalankan dari terminal web bisa ikut berhenti (termasuk sesi tmux, screen, atau nohup di dalamnya).</li>
              <li>Akun Linux, data, dan program lain di server tidak disentuh.</li>
            </ul>
          </AlertDescription>
        </Alert>

        {canUninstall && !failure && <label htmlFor={checkboxId} className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3">
          <Checkbox id={checkboxId} checked={uninstallAgent} disabled={!!busy}
            onCheckedChange={(checked) => setUninstallAgent(checked === true)} className="mt-0.5" />
          <span className="min-w-0 space-y-1 leading-snug">
            <span className="block font-medium">Copot juga agent dari server</span>
            <span className="block text-xs text-muted-foreground">
              Agent menghapus berkas dan layanannya sendiri lalu mengirim konfirmasi. Server baru dihapus setelah konfirmasi diterima.
            </span>
          </span>
        </label>}

        {failure && <Alert variant={isAmber ? 'default' : 'destructive'} role="alert"
          className={isAmber ? 'border-amber-500/50 py-2.5 text-amber-900 dark:text-amber-200 sm:py-3 [&>svg]:text-amber-600' : 'py-2.5 sm:py-3'}>
          <AlertTriangle />
          <AlertDescription className={isAmber ? 'space-y-0.5 text-xs text-amber-900 dark:text-amber-200 sm:space-y-1 sm:text-sm' : 'space-y-0.5 text-xs sm:space-y-1 sm:text-sm'}>
            <p className="font-medium">{failureTitle}</p>
            <p>{failure.message}</p>
            {failure.code !== 'not_found' && <p className="text-xs opacity-90">Server belum dihapus dari daftar.</p>}
          </AlertDescription>
        </Alert>}

        {showManualCommand && <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {oldOnlineAgent
              ? 'Agent di server ini masih versi lama sehingga belum bisa dicopot dari aplikasi. Jalankan “Perbarui agent” terlebih dahulu agar bisa dicopot dari sini, atau jalankan perintah ini lewat SSH sebelum menghapus server:'
              : 'Untuk membersihkan agent di server, jalankan perintah ini lewat SSH sebelum menghapus server:'}
          </p>
          <CopyCommand command={UNINSTALL_COMMAND} />
        </div>}
      </div>

      <AlertDialogFooter className="sm:flex-wrap">
        <AlertDialogCancel disabled={!!busy}>Batal</AlertDialogCancel>
        {failure ? <>
          {failure.code !== 'not_found' && <Button type="button" variant="outline" disabled={!!busy} onClick={() => void runDelete(false)}>
            {busy === 'app-only' ? 'Menghapus…' : 'Hapus dari aplikasi saja'}
          </Button>}
          {showRetry && <Button type="button" variant="destructive" disabled={!!busy} onClick={() => void runDelete(true)}>
            {busy === 'uninstall' ? 'Mencopot agent…' : 'Coba lagi'}
          </Button>}
        </> : <Button type="button" variant="destructive" disabled={!!busy} onClick={() => void runDelete(wantsUninstall)}>
          {busy === 'uninstall' ? 'Mencopot agent…' : busy === 'app-only' ? 'Menghapus…' : wantsUninstall ? 'Copot & hapus' : 'Hapus'}
        </Button>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

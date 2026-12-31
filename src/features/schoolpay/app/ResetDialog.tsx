/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { NO_OWN_PASSWORD } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { RESET_WORD } from '../contract'
import { Field } from './fields'
import { ME_URL, loadMe } from './me'

export const RESET_URL = '/api/schoolpay/onboarding/reset'

/**
 * After the school's data changed wholesale (a reset, sample data): reload the role, then drop every cached answer and
 * refetch what is on screen (`clear()` would leave mounted queries showing their old data).
 */
export async function refreshAll() {
  await loadMe(true)
  await queryClient.resetQueries({ predicate: query => query.queryKey[0] !== ME_URL })
}

/** After a reset: back to Beranda, where the wizard starts again. */
export async function afterReset(navigate: (to: string) => void) {
  await refreshAll()
  navigate('/app')
}

/**
 * "Mulai ulang dari awal" (SPEC 13.3): the bendahara retypes their password and types RESET. Offered on sample data and
 * on a school where no money has moved yet; the server checks both again.
 */
export function ResetDialog({ demo, onClose }: { demo: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const outlet = useOutletContext<Workspace | null>()
  const noPassword = outlet?.user?.has_password === false
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  return (
    <FormDialog title={demo ? 'Hapus data contoh' : 'Mulai ulang dari awal'} destructive
      description={demo ? 'Semua data contoh dihapus, lalu panduan awal dimulai lagi untuk mengisi data asli sekolah.' : 'Semua data yang sudah diisi dihapus, lalu panduan awal dimulai lagi. Hanya bisa selama belum ada transaksi.'}
      submit="Hapus dan mulai ulang" busyLabel="Menghapus…" canSubmit={!noPassword && password.length > 0 && confirm === RESET_WORD} onClose={onClose}
      onSubmit={async () => {
        await request(RESET_URL, 'POST', { password, confirm })
        toast.success(demo ? 'Data contoh dihapus. Silakan mulai dengan data asli.' : 'Data sekolah dihapus. Silakan mulai lagi.')
        onClose()
        await afterReset(navigate)
      }}>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-md border border-destructive/40 p-3">
          <p className="font-medium">Dihapus</p>
          <p className="text-muted-foreground">Tahun ajaran, kelas, siswa, jenis pembayaran, tagihan, transaksi, tabungan, beasiswa, transfer wali dan buktinya, log audit, akun wali{demo ? ', akun kasir contoh' : ''}.</p>
        </div>
        <div className="rounded-md border p-3">
          <p className="font-medium">Tetap ada</p>
          <p className="text-muted-foreground">Akun bendahara, akun kasir yang dibuat sendiri, profil sekolah, dan semua pengaturan.</p>
        </div>
      </div>
      {noPassword ? (
        <Alert role="note"><AlertDescription>{NO_OWN_PASSWORD}</AlertDescription></Alert>
      ) : (
        <Field label="Kata sandi Anda" htmlFor="reset-password">
          <Input id="reset-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
        </Field>
      )}
      <Field label={<>Ketik <span className="font-mono font-semibold">{RESET_WORD}</span> untuk melanjutkan</>} htmlFor="reset-confirm">
        <Input id="reset-confirm" autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)} required />
      </Field>
    </FormDialog>
  )
}

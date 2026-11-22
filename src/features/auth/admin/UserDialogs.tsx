/** @jsxImportSource react */
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { LOGIN, NORMALIZE_USERNAME, PASSWORD_MIN, PROJECT, USERNAME_LABEL } from '@/app.config'

type Done = (message: string) => void

/** A modal form. Errors stay inside the dialog so they sit next to the fields that caused them. Plugins may use it. */
export function FormDialog({ title, description, submit, busyLabel, destructive, canSubmit = true, onClose, onSubmit, children }: {
  title: string; description: ReactNode; submit: string; busyLabel: string; destructive?: boolean; canSubmit?: boolean
  onClose: () => void; onSubmit: (data: FormData) => Promise<void>; children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The dialog has no Radix trigger (callers open it by state), so remember what had focus and give it back on close.
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null)
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await onSubmit(new FormData(event.currentTarget)) }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus() }}>
      <form onSubmit={handle} className="grid gap-4">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <fieldset disabled={busy} className="grid gap-4">{children}</fieldset>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy || !canSubmit}>{busy ? busyLabel : submit}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function CreateUserDialog({ adminOnly = false, onClose, onDone }: { adminOnly?: boolean; onClose: () => void; onDone: Done }) {
  return <FormDialog title={adminOnly ? 'Tambah admin' : 'Tambah pengguna'} description="Akun baru memakai kata sandi sementara yang wajib diganti saat masuk pertama kali."
    submit={adminOnly ? 'Tambah admin' : 'Tambah pengguna'} busyLabel="Menambah…" onClose={onClose}
    onSubmit={async (data) => {
      await request('/api/admin/users', 'POST', { username: data.get('username'), password: data.get('password'), role: adminOnly ? 'admin' : data.get('role') })
      onDone(`Pengguna ${data.get('username')} ditambahkan.`)
    }}>
    <div className="space-y-2">
      {LOGIN === 'email' ? <>
        <Label htmlFor="new-username">Email</Label>
        <Input id="new-username" name="username" type="email" required maxLength={254} autoComplete="off" />
      </> : <>
        <Label htmlFor="new-username">{USERNAME_LABEL}</Label>
        <Input id="new-username" name="username" required inputMode={PROJECT.username?.inputMode} autoComplete="off" aria-describedby="new-username-help"
          {...NORMALIZE_USERNAME ? { maxLength: 80 } : { minLength: 3, maxLength: 40, pattern: '[a-z0-9_\\-]{3,40}' }} />
        <p id="new-username-help" className="text-xs text-muted-foreground">{PROJECT.username?.hint ?? '3–40 karakter: huruf kecil, angka, _ atau -.'}</p>
      </>}
    </div>
    <div className="space-y-2">
      <Label htmlFor="new-password">Kata sandi sementara</Label>
      <Input id="new-password" name="password" type="password" required minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" aria-describedby="new-password-help" />
      <p id="new-password-help" className="text-xs text-muted-foreground">{PASSWORD_MIN}–128 karakter.</p>
    </div>
    {!adminOnly && <div className="space-y-2">
      <Label htmlFor="new-role">Peran</Label>
      <Select name="role" defaultValue="member">
        <SelectTrigger id="new-role" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="member">Member</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
      </Select>
    </div>}
  </FormDialog>
}

export function ResetPasswordDialog({ user, onClose, onDone }: { user: Pick<AuthUser, 'id' | 'username' | 'display_name' | 'email'>; onClose: () => void; onDone: Done }) {
  const [password, setPassword] = useState('')
  const [generated, setGenerated] = useState(false)
  return <FormDialog title={`Reset kata sandi ${user.display_name || user.username}`} description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}Kata sandi sementara wajib diganti saat pengguna masuk berikutnya. Sesi aktifnya berakhir.</>}
    submit="Reset kata sandi" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { password: data.get('password') })
      onDone(`Kata sandi ${user.display_name || user.username} direset.`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="reset-password">Kata sandi sementara baru</Label>
      <Input id="reset-password" name="password" type={generated ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" aria-describedby="reset-password-help" />
      <Button type="button" variant="outline" onClick={() => { setPassword(crypto.randomUUID().replaceAll('-', '')); setGenerated(true) }}>Generate acak</Button>
      <p id="reset-password-help" className="text-xs text-muted-foreground">{PASSWORD_MIN}–128 karakter.</p>
    </div>
  </FormDialog>
}

/** Deleting is permanent and removes the user's data too, so the username must be typed. */
export function DeleteUserDialog({ user, onClose, onDone }: { user: AuthUser; onClose: () => void; onDone: Done }) {
  const [typed, setTyped] = useState('')
  return <FormDialog title={`Hapus ${user.display_name || user.username} secara permanen?`} description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}Semua data dan sesi milik pengguna ini ikut terhapus. Tindakan ini tidak bisa dibatalkan. Untuk menahan akses saja, pilih Nonaktifkan.</>}
    submit="Hapus pengguna" busyLabel="Menghapus…" destructive canSubmit={typed === user.username} onClose={onClose}
    onSubmit={async () => {
      await request(`/api/admin/users/${user.id}`, 'DELETE')
      onDone(`Pengguna ${user.display_name || user.username} dihapus.`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="confirm-username">Ketik <strong>{user.username}</strong> untuk konfirmasi</Label>
      <Input id="confirm-username" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
    </div>
  </FormDialog>
}

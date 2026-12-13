/** @jsxImportSource react */
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { LOGIN, NORMALIZE_USERNAME, PROJECT, USERNAME_LABEL, pinOf, secretLabel, secretWord } from '@/app.config'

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
  const [login, setLogin] = useState('')
  const [role, setRole] = useState<AuthRole>(adminOnly ? 'admin' : 'member')
  return <FormDialog title={adminOnly ? 'Tambah admin' : 'Tambah pengguna'} description={`Akun baru memakai ${secretWord(role)} sementara yang wajib diganti saat masuk pertama kali.`}
    submit={adminOnly ? 'Tambah admin' : 'Tambah pengguna'} busyLabel="Menambah…" onClose={onClose}
    onSubmit={async (data) => {
      await request('/api/admin/users', 'POST', { username: data.get('username'), password: data.get('password'), role, display_name: data.get('display_name') })
      onDone(`Pengguna ${data.get('username')} ditambahkan.`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="new-display-name">Nama (opsional)</Label>
      <Input id="new-display-name" name="display_name" maxLength={200} autoComplete="off" />
    </div>
    <div className="space-y-2">
      {LOGIN === 'email' ? <>
        <Label htmlFor="new-username">Email</Label>
        <Input id="new-username" name="username" type="email" required maxLength={254} autoComplete="off" onChange={(event) => setLogin(event.target.value)} />
      </> : <>
        <Label htmlFor="new-username">{USERNAME_LABEL}</Label>
        <Input id="new-username" name="username" required inputMode={PROJECT.username?.inputMode} autoComplete="off" aria-describedby="new-username-help" onChange={(event) => setLogin(event.target.value)}
          {...NORMALIZE_USERNAME ? { maxLength: 80 } : { minLength: 3, maxLength: 40, pattern: '[a-z0-9_\\-]{3,40}' }} />
        <p id="new-username-help" className="text-xs text-muted-foreground">{PROJECT.username?.hint ?? '3–40 karakter: huruf kecil, angka, _ atau -.'}</p>
      </>}
    </div>
    {!adminOnly && <div className="space-y-2">
      <Label htmlFor="new-role">Peran</Label>
      <Select name="role" value={role} onValueChange={(value) => setRole(value as AuthRole)}>
        <SelectTrigger id="new-role" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="member">Member</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
      </Select>
    </div>}
    <div className="space-y-2">
      <Label htmlFor="new-password">{secretLabel(role)} sementara</Label>
      <NewPasswordField key={secretWord(role)} pin={pinOf(role)} id="new-password" name="password" required login={login} hint="Pengguna wajib menggantinya saat masuk pertama kali." />
    </div>
  </FormDialog>
}

/** The name shown instead of the login name. Its owner may change it on their profile. */
export function RenameUserDialog({ user, onClose, onDone }: { user: AuthUser; onClose: () => void; onDone: Done }) {
  return <FormDialog title={`Ubah nama ${user.display_name || user.username}`} description={`Nama yang tampil di aplikasi. Pengguna tetap masuk dengan ${user.username}.`}
    submit="Simpan nama" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { display_name: data.get('display_name') })
      onDone(`Nama ${user.username} disimpan.`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="display-name">Nama</Label>
      <Input id="display-name" name="display_name" defaultValue={user.display_name} maxLength={200} autoComplete="off" aria-describedby="display-name-help" />
      <p id="display-name-help" className="text-xs text-muted-foreground">Kosongkan untuk menampilkan {user.username}.</p>
    </div>
  </FormDialog>
}

/** A temporary PIN of `digits` digits, each equally likely. */
function randomPin(digits: number) {
  const pin: number[] = []
  while (pin.length < digits) for (const byte of crypto.getRandomValues(new Uint8Array(digits))) if (byte < 250 && pin.length < digits) pin.push(byte % 10)
  return pin.join('')
}

/** Sets a temporary password or PIN. With `newRole`, changes the role in the same step (ProjectConfig `memberPin`: the other role signs in with the other kind). */
export function ResetPasswordDialog({ user, newRole, onClose, onDone }: { newRole?: AuthRole; user: Pick<AuthUser, 'id' | 'username' | 'display_name' | 'email'> & { role?: AuthRole }; onClose: () => void; onDone: Done }) {
  const [password, setPassword] = useState('')
  const [generated, setGenerated] = useState(false)
  const role = newRole ?? user.role
  const pin = pinOf(role)
  const [word, label] = [secretWord(role), secretLabel(role)]
  const name = user.display_name || user.username
  return <FormDialog title={newRole ? `Ubah peran ${name} ke ${newRole === 'admin' ? 'Admin' : 'Member'}` : `Reset ${word} ${name}`} description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}{newRole && `Peran ini masuk dengan ${word}. `}{label} sementara wajib diganti saat pengguna masuk berikutnya. Sesi aktifnya berakhir.</>}
    submit={newRole ? 'Ubah peran' : `Reset ${word}`} busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { password: data.get('password'), ...(newRole ? { role: newRole } : {}) })
      onDone(newRole ? `Peran ${name} diubah ke ${newRole === 'admin' ? 'Admin' : 'Member'}.` : `${label} ${name} direset.`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="reset-password">{label} sementara baru</Label>
      <NewPasswordField pin={pin} id="reset-password" name="password" required login={user.username} reveal={generated} value={password} onChange={(event) => setPassword(event.target.value)}
        hint="Pengguna wajib menggantinya saat masuk berikutnya." />
      <Button type="button" variant="outline" onClick={() => { setPassword(pin ? randomPin(pin) : crypto.randomUUID().replaceAll('-', '')); setGenerated(true) }}>Generate acak</Button>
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

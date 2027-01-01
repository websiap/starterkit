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
import { LOGIN, NORMALIZE_USERNAME, PROJECT, USERNAME_LABEL, pinOf, roleTitle, secretLabel, secretWord } from '@/app.config'
import { OwnPasswordField, useConfirmsAdminChanges } from './OwnPassword'
import { t } from '@/locale'
import { rich } from '@/ui/rich'

type Done = (message: string) => void

/** `current_password` when the dialog asked for it (`OwnPasswordField`). */
const ownPassword = (data: FormData) => data.has('current_password') ? { current_password: data.get('current_password') } : {}

/** A modal form. Errors stay inside the dialog so they sit next to the fields that caused them. Plugins may use it. */
export function FormDialog({ title, description, submit, busyLabel: _busyLabel, destructive, canSubmit = true, onClose, onSubmit, children }: {
  title: string; description: ReactNode; submit: string; busyLabel?: string; destructive?: boolean; canSubmit?: boolean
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
    catch (error) { setError(error instanceof Error ? error.message : t('Gagal menyimpan.')); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus() }}>
      <form onSubmit={handle} className="grid gap-4">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <fieldset disabled={busy} className="grid gap-4">{children}</fieldset>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('Batal')}</Button>
          <Button type="submit" variant={destructive ? 'destructive' : 'default'} loading={busy} disabled={!canSubmit}>{submit}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** `googleOnly` (the login mode): a member is added by the Google email it will sign in with, an admin with a temporary password. */
export function CreateUserDialog({ googleOnly = false, onClose, onDone }: { googleOnly?: boolean; onClose: () => void; onDone: Done }) {
  const [login, setLogin] = useState('')
  const [role, setRole] = useState<AuthRole>('member')
  const byGoogle = googleOnly && role === 'member'
  const confirms = useConfirmsAdminChanges() && role === 'admin'
  return <FormDialog title={t('Tambah pengguna')} description={byGoogle ? t('Orang ini masuk dengan akun Google-nya, tanpa kata sandi.') : t('Akun baru memakai {word} sementara yang wajib diganti saat masuk pertama kali.', { word: secretWord(role) })}
    submit={t('Tambah pengguna')} busyLabel={t('Menambah…')} onClose={onClose}
    onSubmit={async (data) => {
      const display_name = data.get('display_name')
      if (byGoogle) {
        const email = String(data.get('google_email')).trim()
        await request('/api/admin/users', 'POST', { google_email: email, display_name })
        onDone(t('{email} ditambahkan. Minta orangnya masuk dengan Google memakai email itu.', { email }))
        return
      }
      await request('/api/admin/users', 'POST', { username: String(data.get('username')), password: data.get('password'), role, display_name, ...ownPassword(data) })
      onDone(t('Pengguna {username} ditambahkan.', { username: String(data.get('username')) }))
    }}>
    <div className="space-y-2">
      <Label htmlFor="new-display-name">{t('Nama (opsional)')}</Label>
      <Input id="new-display-name" name="display_name" maxLength={200} autoComplete="off" />
    </div>
    {/* Keyed: what was typed as an email must not carry over into the username when the role changes. */}
    <div key={byGoogle ? 'google' : 'login'} className="space-y-2">
      {byGoogle ? <>
        <Label htmlFor="new-google-email">{t('Email Google')}</Label>
        <Input id="new-google-email" name="google_email" type="email" required maxLength={254} autoComplete="off" aria-describedby="new-google-email-help" />
        <p id="new-google-email-help" className="text-xs text-muted-foreground">{t('Tulis persis seperti di akun Google-nya. Yang bisa: alamat @gmail.com, atau email kantor atau sekolah yang dikelola Google.')}</p>
      </> : LOGIN === 'email' ? <>
        <Label htmlFor="new-username">{t('Email')}</Label>
        <Input id="new-username" name="username" type="email" required maxLength={254} autoComplete="off" onChange={(event) => setLogin(event.target.value)} />
      </> : <>
        <Label htmlFor="new-username">{USERNAME_LABEL}</Label>
        <Input id="new-username" name="username" required inputMode={PROJECT.username?.inputMode} autoComplete="off" aria-describedby="new-username-help" onChange={(event) => setLogin(event.target.value)}
          {...NORMALIZE_USERNAME ? { maxLength: 80 } : { minLength: 3, maxLength: 40, pattern: '[a-z0-9_\\-]{3,40}' }} />
        <p id="new-username-help" className="text-xs text-muted-foreground">{PROJECT.username?.hint ?? t('3–40 karakter: huruf kecil, angka, _ atau -.')}</p>
      </>}
    </div>
    <div className="space-y-2">
      <Label htmlFor="new-role">{t('Peran')}</Label>
      <Select name="role" value={role} onValueChange={(value) => setRole(value as AuthRole)}>
        <SelectTrigger id="new-role" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="member">{roleTitle('member')}</SelectItem><SelectItem value="admin">{roleTitle('admin')}</SelectItem></SelectContent>
      </Select>
    </div>
    {!byGoogle && <div className="space-y-2">
      <Label htmlFor="new-password">{t('{label} sementara', { label: secretLabel(role) })}</Label>
      <NewPasswordField key={secretWord(role)} pin={pinOf(role)} id="new-password" name="password" required login={login} hint={t('Pengguna wajib menggantinya saat masuk pertama kali.')} />
    </div>}
    {confirms && <OwnPasswordField />}
  </FormDialog>
}

/** The name shown instead of the login name. Its owner may change it on their profile. */
export function RenameUserDialog({ user, onClose, onDone }: { user: AuthUser; onClose: () => void; onDone: Done }) {
  return <FormDialog title={t('Ubah nama {name}', { name: user.display_name || user.username })} description={t('Nama yang tampil di aplikasi. Pengguna tetap masuk dengan {username}.', { username: user.username })}
    submit={t('Simpan nama')} busyLabel={t('Menyimpan…')} onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { display_name: data.get('display_name') })
      onDone(t('Nama {username} disimpan.', { username: user.username }))
    }}>
    <div className="space-y-2">
      <Label htmlFor="display-name">{t('Nama')}</Label>
      <Input id="display-name" name="display_name" defaultValue={user.display_name} maxLength={200} autoComplete="off" aria-describedby="display-name-help" />
      <p id="display-name-help" className="text-xs text-muted-foreground">{t('Kosongkan untuk menampilkan {username}.', { username: user.username })}</p>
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
export function ResetPasswordDialog({ user, newRole, onClose, onDone }: { newRole?: AuthRole; user: Pick<AuthUser, 'id' | 'username' | 'display_name' | 'email' | 'google_waiting'> & { role?: AuthRole }; onClose: () => void; onDone: Done }) {
  const [password, setPassword] = useState('')
  const [generated, setGenerated] = useState(false)
  const role = newRole ?? user.role
  const confirms = useConfirmsAdminChanges() && (role === 'admin' || user.role === 'admin')
  const pin = pinOf(role)
  const [word, label] = [secretWord(role), secretLabel(role)]
  const name = user.display_name || user.username
  return <FormDialog title={newRole ? t('Ubah peran {name} ke {role}', { name, role: roleTitle(newRole) }) : t('Reset {word} {name}', { word, name })} description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}{newRole && `${t('Peran ini masuk dengan {word}.', { word })} `}{user.google_waiting ? t('Akun ini belum pernah masuk dengan Google. Setelah {word} dipasang, orangnya masuk dengan {username} dan {word} itu, bukan lewat Google.', { word, username: user.username }) : t('{label} sementara wajib diganti saat pengguna masuk berikutnya. Sesi aktifnya berakhir.', { label })}</>}
    submit={newRole ? t('Ubah peran') : t('Reset {word}', { word })} busyLabel={t('Menyimpan…')} onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { password: data.get('password'), ...(newRole ? { role: newRole } : {}), ...ownPassword(data) })
      onDone(newRole ? t('Peran {name} diubah ke {role}.', { name, role: roleTitle(newRole) }) : t('{label} {name} direset.', { label, name }))
    }}>
    <div className="space-y-2">
      <Label htmlFor="reset-password">{t('{label} sementara baru', { label })}</Label>
      <NewPasswordField pin={pin} id="reset-password" name="password" required login={user.username} reveal={generated} value={password} onChange={(event) => setPassword(event.target.value)}
        hint={t('Pengguna wajib menggantinya saat masuk berikutnya.')} />
      <Button type="button" variant="outline" onClick={() => { setPassword(pin ? randomPin(pin) : crypto.randomUUID().replaceAll('-', '')); setGenerated(true) }}>{t('Generate acak')}</Button>
    </div>
    {confirms && <OwnPasswordField />}
  </FormDialog>
}

/** Makes a member an admin, with the acting admin's own password (`auth.confirmAdminChanges`). */
export function MakeAdminDialog({ user, onClose, onDone }: { user: AuthUser; onClose: () => void; onDone: Done }) {
  const name = user.display_name || user.username
  return <FormDialog title={t('Ubah peran {name} ke {role}', { name, role: roleTitle('admin') })} description={t('Orang ini bisa mengelola pengguna dan pengaturan aplikasi. Sesi aktifnya berakhir.')}
    submit={t('Ubah peran')} busyLabel={t('Menyimpan…')} onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/users/${user.id}`, 'PUT', { role: 'admin', ...ownPassword(data) })
      onDone(t('Peran {name} diubah ke {role}.', { name, role: roleTitle('admin') }))
    }}>
    <OwnPasswordField />
  </FormDialog>
}

/** Deleting is permanent and removes the user's data too, so the username must be typed. */
export function DeleteUserDialog({ user, onClose, onDone }: { user: AuthUser; onClose: () => void; onDone: Done }) {
  const [typed, setTyped] = useState('')
  return <FormDialog title={t('Hapus {name} secara permanen?', { name: user.display_name || user.username })} description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}{t('Semua data dan sesi milik pengguna ini ikut terhapus. Tindakan ini tidak bisa dibatalkan. Untuk menahan akses saja, pilih Nonaktifkan.')}</>}
    submit={t('Hapus pengguna')} busyLabel={t('Menghapus…')} destructive canSubmit={typed === user.username} onClose={onClose}
    onSubmit={async () => {
      await request(`/api/admin/users/${user.id}`, 'DELETE')
      onDone(t('Pengguna {name} dihapus.', { name: user.display_name || user.username }))
    }}>
    <div className="space-y-2">
      <Label htmlFor="confirm-username">{rich('Ketik {username} untuk konfirmasi', { username: <strong>{user.username}</strong> })}</Label>
      <Input id="confirm-username" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
    </div>
  </FormDialog>
}

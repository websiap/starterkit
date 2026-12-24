/** @jsxImportSource react */
import { useState } from 'react'
import { secretLabel, pinOf, you } from '@/app.config'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import { clients } from '@/ui/clients'
import { logoutThrough } from '@/ui/pages'
import { rich } from '@/ui/rich'
import { request } from '@/ui/shared'
import { t } from '@/locale'
import { FormDialog } from './admin/UserDialogs'
import { DELETE_WORD, type AuthUser, type DeleteAccountInput } from './contract'

/** "Hapus akun" on the profile page (ProjectConfig `deleteOwnAccount`). `asksPassword`: the account has one it can sign in with. */
export function DeleteAccount({ user, asksPassword }: { user: AuthUser; asksPassword: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const word = typed.trim().toUpperCase()
  const close = () => { setOpen(false); setTyped('') }

  async function remove(data: FormData) {
    const input: DeleteAccountInput = { id: user.id, confirm: word, ...(asksPassword ? { password: String(data.get('password')) } : {}) }
    // Through the plugins' logout hooks, so what they keep in this browser goes too. False: one kept the user signed in.
    const done = await logoutThrough(clients, user, async () => { await request('/api/auth/account', 'DELETE', input) })
    if (done) window.location.assign('/login')
    else close()
  }

  return <Card>
    <CardHeader>
      <CardTitle>{t('Hapus akun')}</CardTitle>
      <CardDescription>{you('Hapus akun Anda beserta datanya secara permanen.', 'Hapus akunmu beserta datanya secara permanen.')}</CardDescription>
    </CardHeader>
    <CardContent>
      <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setOpen(true)}>{t('Hapus akun')}</Button>
      {open && <FormDialog title={t('Hapus {name} secara permanen?', { name: user.display_name || user.username })}
        description={<>{user.email && <span className="mb-2 block break-words">{user.email}</span>}{you('Semua data akun Anda ikut terhapus, dan Anda keluar dari semua perangkat. Tindakan ini tidak bisa dibatalkan.', 'Semua data akunmu ikut terhapus, dan kamu keluar dari semua perangkat. Tindakan ini tidak bisa dibatalkan.')}</>}
        submit={t('Hapus akun')} busyLabel={t('Menghapus…')} destructive canSubmit={word === DELETE_WORD} onClose={close} onSubmit={remove}>
        {asksPassword && <div className="space-y-2">
          <Label htmlFor="delete-password">{t('{label} saat ini', { label: secretLabel(user.role) })}</Label>
          <PasswordInput pin={pinOf(user.role)} id="delete-password" name="password" autoComplete="current-password" required maxLength={128} />
        </div>}
        <div className="space-y-2">
          <Label htmlFor="delete-word">{rich('Ketik {word} untuk konfirmasi', { word: <strong>{DELETE_WORD}</strong> })}</Label>
          <Input id="delete-word" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        </div>
      </FormDialog>}
    </CardContent>
  </Card>
}

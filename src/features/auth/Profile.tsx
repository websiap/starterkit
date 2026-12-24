/** @jsxImportSource react */
import { useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PROJECT, USERNAME_LABEL, secretWord } from '@/app.config'
import { date, request, type Workspace } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/ui/components/avatar'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PasswordForm } from '@/ui/Password'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/ui/components/dialog'
import { t } from '@/locale'
import { DeleteAccount } from './DeleteAccount'

export default function Profile() {
  const { user, refresh, roleLabel } = useOutletContext<Workspace>()
  const [name, setName] = useState(user.display_name || user.username)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [nameOpen, setNameOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const passwordSaving = useRef(false)
  const accountName = user.display_name || user.username
  const hasPassword = !!user.has_password && (user.role === 'admin' || getPublicSettings()['auth.loginMode'] !== 'google-only')

  function changeNameOpen(open: boolean) {
    if (saving.current) return
    setNameOpen(open)
    setName(accountName)
    setError('')
  }

  function changePasswordOpen(open: boolean) {
    if (passwordSaving.current) return
    setPasswordOpen(open)
    setPasswordBusy(false)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    setError(''); setSuccess(false)
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 200 || /[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) {
      setError(t('Nama tampilan wajib diisi, maksimal 200 karakter, dan tidak boleh mengandung karakter kontrol.'))
      return
    }
    saving.current = true
    setBusy(true)
    try {
      await request('/api/auth/profile', 'PUT', { display_name: trimmed })
      await refresh()
      setName(trimmed)
      setSuccess(true)
      setNameOpen(false)
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Gagal menyimpan profil. Coba lagi.'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <div className="max-w-xl space-y-6">
    <div>
      <h1 className="text-3xl font-semibold">{t('Profil akun')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('Kelola nama tampilan dan lihat informasi akun Anda.')}</p>
    </div>
    <Card>
      <CardHeader><CardTitle>{t('Informasi akun')}</CardTitle></CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center gap-4">
          <Avatar className="size-16">
            {user.avatar_url && <AvatarImage src={user.avatar_url} alt={t('Foto profil {accountName}', { accountName })} referrerPolicy="no-referrer" />}
            <AvatarFallback aria-label={t('Inisial {accountName}', { accountName })}>{accountName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="break-words font-medium">{accountName}</p>
            <p className="text-sm text-muted-foreground">{roleLabel}</p>
          </div>
        </div>
        {success && <Alert role="status"><AlertDescription>{t('Profil berhasil disimpan.')}</AlertDescription></Alert>}
        <div className="border-t" role="separator" />
        <dl className="space-y-4">
          <div>
            <dt className="text-muted-foreground">{t('Nama tampilan')}</dt>
            <dd className="mt-1 flex items-start justify-between gap-4">
              <span className="min-w-0 break-words font-medium">{accountName}</span>
            <Dialog open={nameOpen} onOpenChange={changeNameOpen}>
              <DialogTrigger asChild><Button variant="outline" size="sm">{t('Edit')}</Button></DialogTrigger>
              <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" showCloseButton={!busy}>
                <DialogHeader>
                  <DialogTitle>{t('Edit nama tampilan')}</DialogTitle>
                  <DialogDescription>{t('Ubah nama yang ditampilkan pada akun Anda. {label} tidak berubah.', { label: USERNAME_LABEL })}</DialogDescription>
                </DialogHeader>
                <form onSubmit={save} aria-busy={busy}>
                  <fieldset disabled={busy} className="space-y-5">
                    <div className="space-y-2">
                      <Label htmlFor="profile-display-name">{t('Nama tampilan')}</Label>
                      <Input id="profile-display-name" name="display_name" autoComplete="name" required maxLength={200}
                        value={name} onChange={(event) => { setName(event.target.value); setError('') }}
                        aria-describedby={error ? 'profile-name-help profile-error' : 'profile-name-help'} aria-invalid={error ? true : undefined} />
                      <p id="profile-name-help" className="text-xs text-muted-foreground">{t('Maksimal 200 karakter.')}</p>
                    </div>
                    {error && <Alert id="profile-error" variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="outline" onClick={() => changeNameOpen(false)}>{t('Batal')}</Button>
                      <Button type="submit">{busy ? t('Menyimpan…') : t('Simpan profil')}</Button>
                    </div>
                  </fieldset>
                </form>
              </DialogContent>
            </Dialog>
            </dd>
          </div>
          <div><dt className="text-muted-foreground">{USERNAME_LABEL}</dt><dd className="mt-1 break-words font-medium">{user.username}</dd></div>
          <div><dt className="text-muted-foreground">{t('Email')}</dt><dd className="mt-1 break-words font-medium">{user.email || t('Belum tersedia')}</dd></div>
          <div><dt className="text-muted-foreground">{t('Peran')}</dt><dd className="mt-1 font-medium">{roleLabel}</dd></div>
          <div><dt className="text-muted-foreground">{t('Bergabung')}</dt><dd className="mt-1 font-medium">{date.format(new Date(user.created_at))}</dd></div>
        </dl>
        {hasPassword && <Dialog open={passwordOpen} onOpenChange={changePasswordOpen}>
          <DialogTrigger asChild><Button variant="outline">{t('Ganti {word}', { word: secretWord(user.role) })}</Button></DialogTrigger>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" showCloseButton={!passwordBusy}>
            <DialogHeader>
              <DialogTitle>{t('Ganti {word}', { word: secretWord(user.role) })}</DialogTitle>
              <DialogDescription>{t('Setelah berhasil, semua sesi akan berakhir. Masuk kembali dengan {word} baru.', { word: secretWord(user.role) })}</DialogDescription>
            </DialogHeader>
            {passwordOpen && <PasswordForm login={user.username} role={user.role} onBusyChange={(value) => { passwordSaving.current = value; setPasswordBusy(value) }} />}
            <Button type="button" variant="outline" disabled={passwordBusy} onClick={() => changePasswordOpen(false)}>{t('Batal')}</Button>
          </DialogContent>
        </Dialog>}
      </CardContent>
    </Card>
    {PROJECT.deleteOwnAccount && <DeleteAccount user={user} asksPassword={hasPassword} />}
  </div>
}

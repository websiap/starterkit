/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { request } from '@/admin/shared'
import type { AuthUser } from '@/features/auth/contract'
import { Button } from '@/admin/components/ui/button'
import { Input } from '@/admin/components/ui/input'
import { Label } from '@/admin/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'

const selectClass = 'h-9 rounded-md border bg-background px-3 text-sm'
export default function Users() {
  const { user } = useOutletContext<{ user: AuthUser }>()
  const [users, setUsers] = useState<AuthUser[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (user.role !== 'admin') return
    let active = true
    request<{ users: AuthUser[] }>('/api/users').then((data) => { if (active) { setUsers(data.users); setLoaded(true) } }).catch((error) => { if (active) setError(error instanceof Error ? error.message : 'Gagal memuat pengguna.') })
    return () => { active = false }
  }, [user.role])
  if (user.role !== 'admin') return <Alert variant="destructive" role="alert"><AlertDescription>Hanya admin yang dapat mengelola pengguna.</AlertDescription></Alert>
  async function mutate(path: string, method: string, body: unknown, form?: HTMLFormElement) {
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await request(path, method, body)
      form?.reset()
      if (path === `/api/users/${user.id}`) { window.location.assign('/admin/login'); return }
      const data = await request<{ users: AuthUser[] }>('/api/users')
      setUsers(data.users); setLoaded(true); setNotice('Perubahan pengguna berhasil disimpan.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan pengguna.') }
    finally { setBusy(false) }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    void mutate('/api/users', 'POST', { username: values.get('username'), password: values.get('password'), role: values.get('role') }, form)
  }
  return <div className="space-y-6"><div><h1 className="text-3xl font-semibold">Pengguna.</h1><p className="mt-2 text-sm text-muted-foreground">Admin dan editor dapat mengelola seluruh konten. Hanya admin yang dapat mengelola akun. Kata sandi sementara wajib diganti saat masuk.</p></div>{error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}<Card><CardHeader><CardTitle>Tambah pengguna</CardTitle></CardHeader><CardContent><form onSubmit={create}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="username">Nama pengguna</Label><Input id="username" name="username" required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" aria-describedby="username-help" /><p id="username-help" className="text-xs text-muted-foreground">3–40 karakter: huruf kecil, angka, _ atau -.</p></div><div className="space-y-2"><Label htmlFor="temporary-password">Kata sandi sementara</Label><Input id="temporary-password" name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /><p className="text-xs text-muted-foreground">12–128 karakter.</p></div><div className="space-y-2"><Label htmlFor="role">Peran</Label><select id="role" name="role" className={selectClass} defaultValue="editor"><option value="editor">Editor</option><option value="admin">Admin</option></select></div><Button className="self-end" type="submit">{busy ? 'Menyimpan…' : 'Tambah pengguna'}</Button></fieldset></form></CardContent></Card><div className="space-y-4" aria-busy={!loaded}>{!loaded && !error && <p role="status">Memuat pengguna…</p>}{users.map((account) => <Card key={account.id}><CardHeader><CardTitle>{account.username}{account.id === user.id ? ' (Anda)' : ''}</CardTitle><p className="text-sm text-muted-foreground">{account.active ? 'Aktif' : 'Nonaktif'} · {account.must_change_password ? 'Wajib mengganti kata sandi' : 'Kata sandi sudah diatur'}</p></CardHeader><CardContent className="space-y-4"><fieldset disabled={busy} className="flex flex-wrap items-end gap-3"><div className="space-y-2"><Label htmlFor={`role-${account.id}`}>Peran {account.username}</Label><select id={`role-${account.id}`} className={selectClass} value={account.role} onChange={(event) => void mutate(`/api/users/${account.id}`, 'PUT', { role: event.target.value })}><option value="editor">Editor</option><option value="admin">Admin</option></select></div><Button type="button" variant="outline" onClick={() => void mutate(`/api/users/${account.id}`, 'PUT', { active: !account.active })}>{account.active ? 'Nonaktifkan' : 'Aktifkan kembali'}</Button></fieldset><form onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; void mutate(`/api/users/${account.id}`, 'PUT', { password: new FormData(form).get('password') }, form) }}><fieldset disabled={busy} className="flex flex-wrap items-end gap-3"><div className="space-y-2"><Label htmlFor={`password-${account.id}`}>Kata sandi sementara baru (12–128 karakter)</Label><Input id={`password-${account.id}`} name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></div><Button type="submit" variant="outline">Reset kata sandi</Button></fieldset></form></CardContent></Card>)}</div></div>
}

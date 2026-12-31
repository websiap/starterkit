/** @jsxImportSource react */
import { ADDS_BY_GOOGLE, navLabel, roleLabel } from '@/app.config'
import { registry } from '@/features/settings/registry'
import { usePublicSettings } from '@/ui/site'
import { t } from '@/locale'

/** Whether an admin can open signup at all: not in a project that hides the setting (`Registry.fixed`). */
export const SIGNUP_CAN_OPEN = !registry.fixed.has('auth.publicSignup')

/** How somebody new gets in through Google: by the ways this project and its login mode have. */
export function NewGoogleMembers() {
  const googleOnly = usePublicSettings()['auth.loginMode'] === 'google-only'
  return <>
    {ADDS_BY_GOOGLE && <p>{googleOnly
      ? t('Untuk menerima orang baru, tambahkan email Google-nya di halaman {users}.', { users: navLabel('/admin/users', t('Pengguna')) })
      : t('Untuk menerima orang baru, pilih mode Google-only di Akun & Login. Lalu tambahkan email Google-nya di halaman {users}.', { users: navLabel('/admin/users', t('Pengguna')) })}</p>}
    {SIGNUP_CAN_OPEN && <p>{t('Untuk menerima siapa saja, aktifkan Pendaftaran publik di Akun & Login. Siapa pun lalu bisa mendaftar sendiri, langsung menjadi {member}, dan melihat semua yang bisa dilihat {member}.', { member: roleLabel('member') })}</p>}
  </>
}

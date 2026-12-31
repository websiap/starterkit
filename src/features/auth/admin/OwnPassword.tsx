/** @jsxImportSource react */
import type { ComponentProps } from 'react'
import { useOutletContext } from 'react-router-dom'
import { roleLabel, you } from '@/app.config'
import { NO_OWN_PASSWORD, type AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Label } from '@/ui/components/label'
import { PasswordInput } from '@/ui/PasswordInput'
import type { Workspace } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { t } from '@/locale'

/** Whether changes to admin accounts ask for the acting admin's own password (`auth.confirmAdminChanges`). The server decides. */
export const useConfirmsAdminChanges = () => usePublicSettings()['auth.confirmAdminChanges'] !== false

/**
 * The signed-in admin's own password, sent as `current_password`. An admin without one (Google) reads how to get it
 * instead. `user`: the signed-in admin, for a page outside the starter's layouts, whose outlet context has it otherwise.
 */
export function OwnPasswordField({ user, ...props }: Pick<ComponentProps<typeof PasswordInput>, 'value' | 'onChange'> & { user?: Pick<AuthUser, 'has_password'> }) {
  const outlet = useOutletContext<Workspace | null>() // null outside an outlet, never an error
  if ((user ?? outlet?.user)?.has_password === false) return <Alert role="note"><AlertDescription>{NO_OWN_PASSWORD}</AlertDescription></Alert>
  return <div className="space-y-2">
    <Label htmlFor="own-password">{you('Kata sandi Anda', 'Kata sandimu')}</Label>
    <PasswordInput {...props} id="own-password" name="current_password" autoComplete="current-password" required maxLength={128} aria-describedby="own-password-help" />
    <p id="own-password-help" className="text-xs text-muted-foreground">{t('Diminta karena ini menyangkut akses {admin}. Lupa? Minta pemilik akun Cloudflare aplikasi ini membuka pemulihan admin.', { admin: roleLabel('admin') })}</p>
  </div>
}

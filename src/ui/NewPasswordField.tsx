/** @jsxImportSource react */
// The field for a new password: a strength meter and a checklist that update while typing. Only the length is
// required (the server's rule); the rest is advice. Plugins may use it for their own password forms.
import { useState, type ComponentProps } from 'react'
import { CircleAlert, CircleCheck, CircleMinus } from 'lucide-react'
import { LOGIN, PASSWORD_MIN, USERNAME_LABEL } from '@/app.config'
import { passwordChecks, passwordStrength } from '@/ui/password-strength'
import { PasswordInput } from '@/ui/PasswordInput'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

type Props = Omit<ComponentProps<typeof PasswordInput>, 'minLength' | 'maxLength' | 'autoComplete'> & {
  id: string
  /** The account's login name (or email): the checklist advises against using it. */
  login?: string
  /** Advice under the checklist. */
  hint?: string | null
}

const SEGMENT = ['', 'bg-destructive', 'bg-warning', 'bg-success', 'bg-success']

const ADVICE = t('Gabungan beberapa kata lebih mudah diingat dan sulit ditebak, misalnya “kopi pagi di teras”.')

/** With `pin` (ProjectConfig `memberPin`), a field for a PIN of that many digits: no strength meter. */
export function NewPasswordField({ id, login, hint, value, onChange, ...props }: Props) {
  if (props.pin) return <div className="space-y-2">
    <PasswordInput {...props} id={id} value={value} onChange={onChange} autoComplete="new-password" placeholder={props.placeholder ?? t('{pin} angka', { pin: props.pin })} aria-describedby={`${id}-checks`} />
    <p id={`${id}-checks`} className="text-xs text-muted-foreground">{hint ?? t('Tepat {pin} angka.', { pin: props.pin })}</p>
  </div>
  return <StrengthField {...props} id={id} login={login} hint={hint === undefined ? ADVICE : hint} value={value} onChange={onChange} />
}

function StrengthField({ id, login, hint, value, onChange, ...props }: Props) {
  const [typed, setTyped] = useState('')
  const password = typeof value === 'string' ? value : typed
  const strength = passwordStrength(password, PASSWORD_MIN, login)
  const checks = passwordChecks(password, PASSWORD_MIN, login, LOGIN === 'email' ? t('alamat email') : USERNAME_LABEL.toLowerCase())
  return <div className="space-y-2">
    <PasswordInput {...props} id={id} value={value} autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={128}
      placeholder={props.placeholder ?? t('Minimal {passwordMin} karakter', { passwordMin: PASSWORD_MIN })} aria-describedby={`${id}-checks`}
      onChange={(event) => { setTyped(event.target.value); onChange?.(event) }} />
    <div className="flex items-center gap-3" aria-hidden={password === ''}>
      <div className="grid flex-1 grid-cols-4 gap-1">
        {[1, 2, 3, 4].map(step => <div key={step} className={cn('h-1 rounded-full bg-muted transition-colors', strength.score >= step && SEGMENT[strength.score])} />)}
      </div>
      <span className="w-24 text-right text-xs text-muted-foreground" aria-live="polite">{password && strength.label}</span>
    </div>
    <ul id={`${id}-checks`} className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
      {checks.map(check => {
        const Icon = check.ok ? CircleCheck : check.required || !password ? CircleMinus : CircleAlert
        return <li key={check.label} className={cn('flex items-center gap-1.5', check.ok ? 'text-success' : check.required || !password ? 'text-muted-foreground' : 'text-warning')}>
          <Icon className="size-3.5 shrink-0" aria-hidden />{check.label}<span className="sr-only">{` (${check.ok ? t('terpenuhi') : check.required ? t('belum') : t('saran')})`}</span>
        </li>
      })}
      {hint && <li className="text-muted-foreground sm:col-span-2">{hint}</li>}
    </ul>
  </div>
}

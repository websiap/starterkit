// Feedback while a new password is typed. The server checks only the length (ProjectConfig `passwordMinLength` to
// 128 characters); everything else here is advice: it colours the meter but never blocks the form.
import { t } from '@/locale'

export type PasswordCheck = { label: string; ok: boolean; required: boolean }

export type PasswordStrength = {
  /** 0: shorter than the minimum. 1–4: weak to very strong. */
  score: 0 | 1 | 2 | 3 | 4
  label: string
}

export const STRENGTH_LABELS = [t('Terlalu pendek'), t('Lemah'), t('Cukup'), t('Kuat'), t('Sangat kuat')] as const

const COMMON = ['password', 'passw0rd', 'katasandi', 'sandi', 'qwerty', 'asdf', 'admin', 'welcome', 'rahasia', 'bismillah', 'indonesia', 'letmein']

/** The part of a login name a password should not contain: the local part of an email, or the whole name. */
export function nameToken(login: string | undefined): string {
  const name = (login ?? '').trim().toLowerCase()
  const token = name.includes('@') ? name.slice(0, name.indexOf('@')) : name
  return token.length >= 3 ? token : ''
}

/** Runs of 4+ ascending or descending characters ("1234", "dcba"). */
function hasSequence(text: string) {
  let run = 1
  let step = 0
  for (let i = 1; i < text.length; i++) {
    const diff = text.charCodeAt(i) - text.charCodeAt(i - 1)
    if ((diff === 1 || diff === -1) && (run === 1 || diff === step)) { run++; step = diff }
    else { run = 1; step = 0 }
    if (run >= 4) return true
  }
  return false
}

export function passwordStrength(password: string, min: number, login?: string): PasswordStrength {
  const score = rawScore(password, min, nameToken(login))
  return { score, label: STRENGTH_LABELS[score] }
}

function rawScore(password: string, min: number, name: string): PasswordStrength['score'] {
  if (password.length < min) return 0
  const lower = password.toLowerCase()
  let score = password.length >= 20 ? 3 : password.length >= 16 ? 2 : 1
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z\d\s]/, /\s/].filter(kind => kind.test(password)).length
  if (kinds >= 3) score++
  if (new Set(lower).size < Math.max(4, password.length / 3)) score--
  if (hasSequence(lower) || COMMON.some(word => lower.includes(word))) score--
  if (name && lower.includes(name)) score = Math.min(score, 1)
  return Math.max(1, Math.min(4, score)) as PasswordStrength['score']
}

/** The checklist under the field: the length (required), and not containing the login name (advice). */
export function passwordChecks(password: string, min: number, login?: string, nameLabel = t('nama pengguna')): PasswordCheck[] {
  const checks: PasswordCheck[] = [{ label: t('Minimal {min} karakter', { min }), ok: password.length >= min, required: true }]
  const name = nameToken(login)
  if (name) checks.push({ label: t('Tidak memuat {nameLabel}', { nameLabel }), ok: password !== '' && !password.toLowerCase().includes(name), required: false })
  return checks
}

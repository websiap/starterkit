// The app's secrets (decision 9): generated in the browser from the release's .dev.vars.example directives, or typed
// by the user, sent once as `secret_text` bindings, and never stored by the installer. The recovery kit holds them all;
// it is kept in the user's own Workers KV (deploy/kit.ts), or downloaded when that is not possible.
import { generators } from '../../../../scripts/lib/dev-vars-template'
import type { Release, ReleaseSecret } from '../contract'

/** Set on every installed app: creating its first admin needs this code (main's auth). */
export const SETUP_CODE = 'SETUP_CODE'

/** Secrets the user must type: those the release does not generate. */
export const typedSecrets = (release: Release) => release.secrets.filter(secret => !secret.generate)

/** The problem with a typed value, or null. */
export function secretProblem(secret: ReleaseSecret, value: string) {
  if (!value.trim()) return 'Wajib diisi.'
  if (value.length < secret.min) return `Minimal ${secret.min} karakter.`
  if (/[\r\n]/.test(value)) return 'Tidak boleh berisi baris baru.'
  return null
}

const randomHex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('')

/**
 * Every secret of the release, generated or from `typed`, plus SETUP_CODE. Throws when a typed one is missing or
 * invalid, a generator is unknown, or the Worker requires a secret the release does not describe.
 *
 * `existing` (an upgrade): the secret names the Worker has already. Those are never made again, and SETUP_CODE is not
 * added (the first admin exists), so the result holds only what a newer release needs on top.
 */
export function makeSecrets(release: Release, required: string[], typed: Record<string, string>, existing?: string[]): Record<string, string> {
  const values: Record<string, string> = {}
  const has = (name: string) => !!existing?.includes(name)
  for (const secret of release.secrets) {
    if (has(secret.name)) continue
    if (secret.generate) {
      const generator = generators[secret.generate]
      if (!generator) throw new Error(`Generator rahasia "${secret.generate}" (${secret.name}) belum didukung installer ini.`)
      values[secret.name] = generator.generate()
    } else {
      const value = typed[secret.name] ?? ''
      const problem = secretProblem(secret, value)
      if (problem) throw new Error(`${secret.name}: ${problem}`)
      values[secret.name] = value
    }
  }
  const missing = required.filter(name => !(name in values) && !has(name))
  if (missing.length) throw new Error(`Rilis ini membutuhkan rahasia yang tidak dijelaskan: ${missing.join(', ')}.`)
  if (!existing) values[SETUP_CODE] = randomHex(16)
  return values
}

/** One secret in the recovery kit. */
export type KitSecret = { name: string; value: string; help: string }

/**
 * The recovery kit as kept in the user's own Workers KV (deploy/kit.ts): every secret the installer made or was given
 * for one Worker. The downloadable text is made from it (`recoveryKit`).
 */
export type KitData = { format: 1; title: string; version: string; workerName: string; accountId: string; updatedAt: string; secrets: KitSecret[] }

export type KitInfo = { release: Release; workerName: string; accountId: string; now: Date }

/** The kit of the secrets just made for `info.release`. */
export function kitData(info: KitInfo, secrets: Record<string, string>): KitData {
  const help = new Map(info.release.secrets.map(secret => [secret.name, secret.help]))
  help.set(SETUP_CODE, 'Kode untuk membuat admin pertama. Tidak dibutuhkan lagi setelah admin pertama dibuat.')
  return {
    format: 1, title: info.release.title ?? info.release.usecase, version: info.release.version, workerName: info.workerName, accountId: info.accountId,
    updatedAt: info.now.toISOString(), secrets: Object.entries(secrets).map(([name, value]) => ({ name, value, help: help.get(name) ?? '' })),
  }
}

/** `next` on top of the kit kept before (an upgrade adds secrets): the old values stay, new names are added. */
export function mergeKit(old: KitData | null, next: KitData): KitData {
  if (!old) return next
  const names = new Set(old.secrets.map(secret => secret.name))
  return { ...next, secrets: [...old.secrets, ...next.secrets.filter(secret => !names.has(secret.name))] }
}

/** Whether a value read back from KV is a kit this installer wrote. */
export const isKitData = (value: unknown): value is KitData =>
  !!value && (value as KitData).format === 1 && Array.isArray((value as KitData).secrets)
    && (value as KitData).secrets.every(secret => typeof secret?.name === 'string' && typeof secret.value === 'string')

/** The recovery kit as a .dev.vars file with comments, to download. */
export function recoveryKit(kit: KitData) {
  const comment = (text: string) => text.split('\n').map(line => `# ${line}`.trimEnd()).join('\n')
  return [
    comment([
      `Kit pemulihan ${kit.title} ${kit.version}`,
      `Worker: ${kit.workerName} (akun Cloudflare ${kit.accountId})`,
      `Diperbarui: ${kit.updatedAt}`,
      '',
      'Simpan berkas ini di tempat aman dan jangan bagikan. Installer tidak menyimpan nilai-nilai ini.',
      'Tanpa berkas ini, kata sandi dan pengaturan terenkripsi tidak bisa dipulihkan bila aplikasi dipindah ke akun lain.',
      'Format berkas ini sama dengan .dev.vars, untuk `wrangler secret bulk` atau `bun run deploy`.',
    ].join('\n')),
    ...kit.secrets.map(secret => `\n${secret.help ? comment(secret.help) + '\n' : ''}${secret.name}=${secret.value}`),
    '',
  ].join('\n')
}

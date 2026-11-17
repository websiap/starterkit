// Shapes shared by the installer's routes and its page.

/** A secret of a release, from its .dev.vars.example (scripts/lib/dev-vars-template.ts). */
export type ReleaseSecret = { name: string; generate: string | null; prompt: boolean; min: number; help: string }

/** release.json, written by scripts/release.ts. */
export type Release = {
  format: 1
  usecase: string
  version: string
  commit: string
  title: string | null
  description: string | null
  workerName: string
  migrations: string[]
  secrets: ReleaseSecret[]
  r2Buckets: { binding: string; bucketName: string }[]
  durableObjects: { name: string; class_name: string }[]
  worker: { gzipBytes: number; freePlan: boolean }
}

/** GET /api/releases: the latest listed release of each usecase. */
export type Catalog = { releases: Release[] }

/** GET /api/installer/config. */
export type InstallerConfig = { oauthClientId: string | null }

/** GET /api/probe?host=...: what the installed app's /api/version answered (`version` null when it did not). */
export type Probe = { status: number | null; version: { usecase: string | null; version: string; commit: string; migrations: string[] } | null }

export const USECASE = /^[a-z0-9][a-z0-9-]*$/
export const VERSION = /^\d+\.\d+\.\d+$/
export const ACCOUNT_ID = /^[0-9a-f]{32}$/
export const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** An app a member installed or upgraded through the installer: metadata only, never a token or a secret. */
export type Installation = {
  id: number
  account_id: string
  account_name: string
  worker_name: string
  usecase: string
  version: string
  host: string
  created_at: string
  updated_at: string
}

/** POST /api/installations, after an install or upgrade succeeded. The server checks it against Cloudflare. */
export type InstallationInput = { accountId: string; workerName: string; usecase: string; version: string }

/** What the server records once Cloudflare confirmed the input. */
export type InstallationRecord = InstallationInput & { accountName: string; host: string }

/** Validates untrusted input. Null when a field is missing or malformed. */
export function parseInstallationInput(value: unknown): InstallationInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { accountId, workerName, usecase, version } = value as Record<string, unknown>
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) return null
  if (typeof workerName !== 'string' || !WORKER_NAME.test(workerName)) return null
  if (typeof usecase !== 'string' || !USECASE.test(usecase) || usecase.length > 63) return null
  if (typeof version !== 'string' || !VERSION.test(version) || version.length > 32) return null
  return { accountId, workerName, usecase, version }
}

/** Compares two MAJOR.MINOR.PATCH versions. */
export function compareVersions(a: string, b: string) {
  const [x, y] = [a, b].map(version => version.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! - y![i]!
  return 0
}

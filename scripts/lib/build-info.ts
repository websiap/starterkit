// The identity of a build, injected as `__APP_BUILD__` by vite.config.ts and vitest.config.ts and answered by
// GET /api/version (src/features/site/routes/api/version.ts). The release workflow (.github/workflows/release.yml)
// sets RELEASE_USECASE and RELEASE_VERSION from the tag `<usecase>/v<semver>`; elsewhere the build is a dev build.
import { execFileSync } from 'node:child_process'

export type BuildInfo = { usecase: string | null; version: string; commit: string }

const SEMVER = /^\d+\.\d+\.\d+$/
const USECASE = /^[a-z0-9][a-z0-9-]*$/

function gitCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'unknown'
  }
}

export function buildInfo(env: Record<string, string | undefined> = process.env): BuildInfo {
  const version = env.RELEASE_VERSION || '0.0.0-dev'
  if (env.RELEASE_VERSION && !SEMVER.test(version)) throw new Error(`RELEASE_VERSION "${version}" is not MAJOR.MINOR.PATCH.`)
  const usecase = env.RELEASE_USECASE || null
  if (usecase && !USECASE.test(usecase)) throw new Error(`RELEASE_USECASE "${usecase}" is not a usecase name.`)
  return { usecase, version, commit: env.GITHUB_SHA || gitCommit() }
}

/** The `define` entry both Vite configs add. */
export const buildDefine = () => ({ __APP_BUILD__: JSON.stringify(buildInfo()) })

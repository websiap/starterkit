// Writes dist/client/_headers on the client build so content-hashed files under /assets/* are cached for a year.
// Lives in a build plugin instead of public/_headers so projects with their own public/_headers never conflict.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'

export const ASSET_HEADERS = `/assets/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`

/** Joins a project's public/_headers (verbatim, first) with the starter's /assets/* cache rule. */
export function mergeHeaders(project: string | null): string {
  if (!project) return ASSET_HEADERS
  const sep = project.endsWith('\n') ? '\n' : '\n\n'
  return `${project}${sep}${ASSET_HEADERS}`
}

/** Vite plugin that writes dist/client/_headers after public/ is copied, for the client build only. */
export function assetHeadersPlugin(): Plugin {
  return {
    name: 'websiap-asset-headers',
    apply: 'build',
    closeBundle() {
      if (this.environment.name !== 'client') return
      const publicDir = this.environment.config.publicDir
      const projectPath = publicDir ? join(publicDir, '_headers') : null
      const project = projectPath && existsSync(projectPath) ? readFileSync(projectPath, 'utf8') : null
      const outDir = resolve(this.environment.config.root, this.environment.config.build.outDir)
      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, '_headers'), mergeHeaders(project))
    },
  }
}

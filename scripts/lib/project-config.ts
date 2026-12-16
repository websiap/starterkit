// src/project/config.ts for the Vite configs, which need it before the app is built.
import { existsSync } from 'node:fs'
import { runnerImport } from 'vite'
import type { ProjectConfig } from '../../src/server/plugin'

/** The project's config, or `{}` when there is none (the starter itself). */
export const projectConfig = async (): Promise<ProjectConfig> => existsSync('./src/project/config.ts')
  ? (await runnerImport<{ default: ProjectConfig }>('./src/project/config.ts')).module.default
  : {}

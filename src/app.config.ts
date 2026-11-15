// Build-time constants. A project sets them in src/project/config.ts (see ProjectConfig in src/server/plugin.ts),
// a file `main` does not have, so this file never changes on a project branch.
import type { ProjectConfig } from '@/server/plugin'

const found = import.meta.glob<{ default: ProjectConfig }>('/src/project/config.ts', { eager: true })

/** The project's config, or `{}` when the project has none. */
export const PROJECT: ProjectConfig = Object.values(found)[0]?.default ?? {}

/** Display name. Also the session cookie prefix (lowercased, non-alphanumerics → `_`). */
export const APP_NAME = PROJECT.appName ?? 'Starter'

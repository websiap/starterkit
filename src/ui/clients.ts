import { PROJECT } from '@/app.config'
import { clientHooks, type ClientPlugin } from '@/ui/pages'

/** Every plugin's `client.ts`, then the project's: the SPA's one place that finds them. */
export const clientModules = import.meta.glob<{ default: ClientPlugin }>(['/src/features/*/client.{ts,tsx}', '/src/project/client.{ts,tsx}'], { eager: true })
/** The enabled clients, in hook order (plugins by name, then the project). */
export const clients = clientHooks(clientModules, PROJECT)

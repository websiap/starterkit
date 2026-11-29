// Which public paths file routes already serve (Worker side). A binding they would shadow can never answer, so
// activation refuses it (SPEC §5). Uses the file names only: no route module is imported here.
import { RESERVED_SEGMENTS } from '@/features/cms/entries/contract'
import { routePath } from '@/server/routes'
import { plugins } from '@/server/plugins'

const active = new Set(plugins.active.map(plugin => plugin.name))
const files = Object.keys(import.meta.glob('/src/features/*/routes/public/**/*.tsx'))
/** Public file route paths of enabled plugins (`/posts/:slug`), without the data fallbacks. */
export const FILE_ROUTES = files.flatMap(file => {
  const match = /^\/src\/features\/([^/]+)\/routes\/public\/(.+)\.tsx$/.exec(file)
  if (!match || !active.has(match[1]!) || /\[\.\.\.\w+\]/.test(match[2]!)) return []
  return [routePath('public', match[2]!)]
})

const matches = (route: string, path: string) => {
  const [a, b] = [route.split('/'), path.split('/')]
  return a.length === b.length && a.every((part, index) => part.startsWith(':') || part === b[index])
}

/** The file route or app path a binding pattern would be shadowed by, or null. */
export function fileRouteConflict(pattern: string): string | null {
  const first = pattern.split('/')[1] ?? ''
  if ((RESERVED_SEGMENTS as readonly string[]).includes(first)) return `/${first}`
  // Sample paths the pattern answers: a parameter stands for one segment, *path also for two.
  const samples = pattern.includes('*path') ? [pattern.replace('*path', 'x'), pattern.replace('*path', 'x/y')] : [pattern.replace(':slug', 'x')]
  for (const sample of samples) {
    const route = FILE_ROUTES.find(path => matches(path, sample))
    if (route) return route
  }
  return null
}

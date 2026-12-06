// Which first path segments are taken, so a page slug cannot shadow them (SPEC §1 "Pages"). Worker side: computed from
// the file names of enabled plugins' public routes, as usecase/cms `templates/routes.ts` does, plus the paths the
// starter serves outside file routes. No route module is imported here.
import { plugins } from '@/server/plugins'

/** Paths the starter serves without a public route file (src/index.tsx, the MCP plugin). */
const APP_SEGMENTS = ['admin', 'api', 'app', 'assets', 'login', 'mcp', 'oauth', 'password', 'recover', 'setup', 'signup', 'src', 'node_modules', '@vite', '@fs', '@id', 'cdn-cgi']

const active = new Set(plugins.active.map((plugin) => plugin.name))
const files = Object.keys(import.meta.glob('/src/features/*/routes/public/**/*.tsx'))

/** First segments of the public file routes of enabled plugins (`p`, `kategori`, `feed.xml`), without fallbacks. */
export const ROUTE_SEGMENTS = [...new Set(files.flatMap((file) => {
  const match = /^\/src\/features\/([^/]+)\/routes\/public\/(.+)\.tsx$/.exec(file)
  if (!match || !active.has(match[1]!) || /\[\.\.\.\w+\]/.test(match[2]!)) return []
  const first = match[2]!.split('/')[0]!
  return first === 'index' || first.startsWith('[') ? [] : [first]
}))]

export const RESERVED_SEGMENTS: string[] = [...new Set([...APP_SEGMENTS, ...ROUTE_SEGMENTS])].sort()

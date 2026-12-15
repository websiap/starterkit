// The documents a new project starts with (templates/project): where each one goes in the project, and its
// placeholders. Pure text in, text out. Used by scripts/new-project.ts and tests/templates.test.ts.
//
// templates/project/AGENTS.project.md -> AGENTS.project.md
// templates/project/docs/<path>       -> docs/<worker>/<path>  (SPEC, PLAN, HANDOFF, phases/, prototypes/)

export const TEMPLATE_ROOT = 'templates/project/'

export type TemplateValues = {
  /** The Worker name, e.g. `absensi`: the docs folder and the prototypes' storage key. */
  project: string
  /** The app's name as users see it, e.g. `Absensi Sekolah`. */
  appName: string
  /** The day the project starts, `YYYY-MM-DD`. */
  date: string
}

export const PLACEHOLDERS = ['project', 'appName', 'date'] as const satisfies readonly (keyof TemplateValues)[]

const PLACEHOLDER = /\{\{(\w+)\}\}/g

/** The names between `{{` and `}}` in a template, each once. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]))]
}

/** Fills every `{{name}}`; throws on a name that is not one of PLACEHOLDERS, so a typo never reaches a project. */
export function fillTemplate(text: string, values: TemplateValues): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    if (!(PLACEHOLDERS as readonly string[]).includes(name)) throw new Error(`Unknown placeholder ${whole}.`)
    return values[name as keyof TemplateValues]
  })
}

/** Where a template file (its path under templates/project/) goes in the project. */
export function templateTarget(path: string, project: string): string {
  if (path.startsWith('docs/')) return `docs/${project}/${path.slice('docs/'.length)}`
  if (path === 'AGENTS.project.md') return path
  throw new Error(`No place for template ${path}: add it to templateTarget (scripts/lib/templates.ts).`)
}

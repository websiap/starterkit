// The names that make a project out of the starter: the Worker name, the Durable Object class behind the `DB`
// binding, the package name, and the app name (`appName` in src/project/config.ts, a file `main` does not have).
// Pure text in, text out, so tests can run it on the real files.
// Used by scripts/init-project.mjs and tests/project-identity.test.ts.

export type IdentityFiles = {
  wrangler: string
  durableObjects: string
  packageJson: string
  /** src/project/config.ts, or '' when the project has none yet. */
  projectConfig: string
}

export type Identity = {
  worker: string
  dbClass: string
  exportedAs: string | undefined
  v1Classes: string[]
  packageName: string | undefined
  appName: string | undefined
}

const stripComments = (jsonc: string) => jsonc.replace(/^\s*\/\/.*$/gm, '')
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const EXPORT_LINE = /export \{ Db(?: as (\w+))? \} from '@\/server\/db'/
const APP_NAME_LINE = /^\s*appName: '((?:[^'\\]|\\.)*)',?$/m
const PROJECT_CONFIG = (appName: string) => `// This project's choices. \`main\` does not have this file, so merging the starter never conflicts with it.
import type { ProjectConfig } from '@/server/plugin'

export default {
  appName: '${appName}',
} satisfies ProjectConfig
`

/** The Worker name (`name`) in a wrangler.jsonc, or undefined when the text has none or does not parse. */
export function readWorker(wrangler: string): string | undefined {
  try {
    const name = (JSON.parse(stripComments(wrangler)) as { name?: unknown }).name
    return typeof name === 'string' ? name : undefined
  } catch { return undefined }
}

export function readIdentity(files: IdentityFiles): Identity {
  const config = JSON.parse(stripComments(files.wrangler)) as {
    name: string
    durable_objects?: { bindings?: { name: string, class_name: string }[] }
    migrations?: { tag: string, new_sqlite_classes?: string[] }[]
  }
  const exported = files.durableObjects.match(EXPORT_LINE)
  return {
    worker: config.name,
    dbClass: config.durable_objects?.bindings?.find((binding) => binding.name === 'DB')?.class_name ?? '',
    exportedAs: exported ? exported[1] ?? 'Db' : undefined,
    v1Classes: config.migrations?.find((migration) => migration.tag === 'v1')?.new_sqlite_classes ?? [],
    packageName: files.packageJson.match(/"name"\s*:\s*"([^"]*)"/)?.[1],
    appName: files.projectConfig.match(APP_NAME_LINE)?.[1]?.replace(/\\(.)/g, '$1'),
  }
}

/** What would break the deploy or the Worker: an empty list means the files agree with each other. */
export function identityProblems(files: IdentityFiles): string[] {
  const identity = readIdentity(files)
  const problems: string[] = []
  if (!identity.dbClass) problems.push('wrangler.jsonc has no Durable Object binding named DB.')
  if (identity.exportedAs === undefined) problems.push("src/durable-objects.ts must export the class with `export { Db } from '@/server/db'` or `export { Db as MyAppDb } from '@/server/db'`.")
  else if (identity.exportedAs !== identity.dbClass) problems.push(`src/durable-objects.ts exports the class as ${identity.exportedAs}, but wrangler.jsonc binds DB to class_name ${identity.dbClass}.`)
  if (identity.dbClass && !identity.v1Classes.includes(identity.dbClass)) problems.push(`The v1 migration in wrangler.jsonc must list ${identity.dbClass} in new_sqlite_classes (it lists ${JSON.stringify(identity.v1Classes)}).`)
  return problems
}

/** Worker names: lowercase letters, digits, and dashes, not at either end, at most 63 characters. */
export const isWorkerName = (name: string) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)
export const isClassName = (name: string) => /^[A-Z][A-Za-z0-9]*$/.test(name)

/** `qris-bridge` → `QrisBridgeDb`. */
export const defaultClassName = (worker: string) =>
  worker.split('-').filter(Boolean).map((part) => part[0]!.toUpperCase() + part.slice(1)).join('') + 'Db'

export type Rename = { worker: string, dbClass: string, appName?: string }

/** Returns the files with the new names. Throws when a file does not have the shape it expects, or when the result is inconsistent. */
export function applyIdentity(files: IdentityFiles, rename: Rename): IdentityFiles {
  if (!isWorkerName(rename.worker)) throw new Error(`"${rename.worker}" is not a valid Worker name: use lowercase letters, digits, and dashes (not at either end), at most 63 characters.`)
  if (!isClassName(rename.dbClass)) throw new Error(`"${rename.dbClass}" is not a valid class name: start with an uppercase letter, then letters and digits.`)
  const current = readIdentity(files)

  const replaceOnce = (text: string, pattern: RegExp, replacement: string, what: string) => {
    if (!pattern.test(text)) throw new Error(`Could not find ${what}.`)
    return text.replace(pattern, replacement)
  }

  let wrangler = replaceOnce(files.wrangler, new RegExp(`("name"\\s*:\\s*)"${escape(current.worker)}"`), `$1"${rename.worker}"`, 'the Worker name in wrangler.jsonc')
  wrangler = replaceOnce(wrangler, /("name"\s*:\s*"DB"\s*,\s*"class_name"\s*:\s*)"[^"]*"/, `$1"${rename.dbClass}"`, 'the DB binding (`"name": "DB", "class_name": ...`) in wrangler.jsonc')
  wrangler = replaceOnce(wrangler, new RegExp(`("tag"\\s*:\\s*"v1"\\s*,\\s*"new_sqlite_classes"\\s*:\\s*\\[[^\\]]*?)"${escape(current.dbClass)}"`), `$1"${rename.dbClass}"`, `${current.dbClass} in the v1 migration (\`"tag": "v1", "new_sqlite_classes": [...]\`) in wrangler.jsonc`)

  const durableObjects = replaceOnce(files.durableObjects, EXPORT_LINE, `export { Db${rename.dbClass === 'Db' ? '' : ` as ${rename.dbClass}`} } from '@/server/db'`, 'the `export { Db ... }` line in src/durable-objects.ts')
  const packageJson = replaceOnce(files.packageJson, /("name"\s*:\s*)"[^"]*"/, `$1"${rename.worker}"`, 'the name in package.json')
  let projectConfig = files.projectConfig
  if (rename.appName !== undefined) {
    const quoted = rename.appName.replace(/[\\']/g, '\\$&')
    if (!projectConfig.trim()) projectConfig = PROJECT_CONFIG(quoted)
    else if (APP_NAME_LINE.test(projectConfig)) projectConfig = projectConfig.replace(APP_NAME_LINE, (line) => line.replace(/'(?:[^'\\]|\\.)*'/, () => `'${quoted}'`))
    else projectConfig = replaceOnce(projectConfig, /export default \{\n/, `export default {\n  appName: '${quoted}',\n`, '`export default {` in src/project/config.ts')
  }

  const result = { wrangler, durableObjects, packageJson, projectConfig }
  const problems = identityProblems(result)
  if (problems.length) throw new Error(`The rename left the files inconsistent:\n- ${problems.join('\n- ')}`)
  return result
}

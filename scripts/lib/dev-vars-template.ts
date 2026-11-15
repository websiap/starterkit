// Reads `.dev.vars.example`, the one place that says how each secret is produced. Used by
// `scripts/setup-dev-vars.mjs` (local dev) and `scripts/deploy.mjs` (production). No Node or Bun APIs, so tests can import it.
//
// Directives sit on the comment lines directly above a key:
//   # @generate [generator] [ci]   fill with a random value. Default generator: hex32. `ci` marks a secret that is
//                                  safe to generate without anyone seeing or backing up the value.
//   # @prompt                      ask for the value in the terminal
//   # @min <n>                     shortest value `deploy` accepts when one is supplied (default 1)
// All other comment lines above the key are its explanation; `deploy` shows them when it generates the secret.

export type Generator = { name: string; /** Characters in a generated value. */ length: number; generate: () => string }

const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('')

export const generators: Record<string, Generator> = {
  hex32: { name: 'hex32', length: 64, generate: () => hex(32) },
}

export type TemplateEntry = {
  name: string
  /** Text after `=` in the template. Usually empty. */
  value: string
  /** Comment lines directly above the key, as written (with the leading `#`). Directive lines are not included. */
  comments: string[]
  generate?: { generator: Generator; ci: boolean }
  prompt: boolean
  min: number
}

const KEY_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/
const DIRECTIVE_LINE = /^\s*#\s*@(\w+)(.*)$/

/** Comment lines of an entry without the leading `#` and spaces, ready to print. */
export const commentLines = (entry: TemplateEntry) => entry.comments.map(line => line.replace(/^\s*#\s?/, '').trim())

/** Throws an error naming the line for any directive that is unknown or malformed. */
export function parseTemplate(text: string, source = '.dev.vars.example'): TemplateEntry[] {
  const entries: TemplateEntry[] = []
  let comments: string[] = []
  let generate: TemplateEntry['generate']
  let prompt = false
  let min = 1
  const reset = () => { comments = []; generate = undefined; prompt = false; min = 1 }

  text.split('\n').forEach((line, index) => {
    const bad = (message: string): never => { throw new Error(`${source} line ${index + 1}: ${message}`) }
    const key = KEY_LINE.exec(line)
    const directive = DIRECTIVE_LINE.exec(line)
    if (key) {
      entries.push({ name: key[1]!, value: key[2]!.trim(), comments, generate, prompt, min })
      reset()
    } else if (directive) {
      const [, name, rest] = directive
      const words = rest!.split(/\s+/).filter(Boolean)
      if (name === 'generate') {
        if (generate || prompt) bad('use only one of @generate and @prompt per key.')
        const ci = words.filter(word => word === 'ci')
        const names = words.filter(word => word !== 'ci')
        if (ci.length > 1 || names.length > 1) bad('expected `@generate [generator] [ci]`.')
        const generator = generators[names[0] ?? 'hex32']
        if (!generator) bad(`unknown generator "${names[0]}". Known: ${Object.keys(generators).join(', ')}.`)
        generate = { generator: generator!, ci: ci.length === 1 }
      } else if (name === 'prompt') {
        if (generate || prompt) bad('use only one of @generate and @prompt per key.')
        if (words.length) bad('@prompt takes no arguments.')
        prompt = true
      } else if (name === 'min') {
        if (words.length !== 1 || !/^[1-9]\d*$/.test(words[0]!)) bad('expected `@min <positive integer>`.')
        min = Number(words[0])
      } else bad(`unknown directive @${name}.`)
    } else if (line.trim().startsWith('#')) comments.push(line.trim())
    else reset() // a blank or other line ends the block
  })
  return entries
}

/**
 * Fixed values for every key, for the test Worker (vitest.config.ts), so a project's own secrets need no test setup:
 * a generated key gets a hex pattern of the generator's length, any other `test-<name>` padded to its `@min`.
 */
export function testBindings(entries: TemplateEntry[]): Record<string, string> {
  const pattern = (length: number) => '00112233445566778899aabbccddeeff'.repeat(Math.ceil(length / 32)).slice(0, length)
  return Object.fromEntries(entries.map(entry => [entry.name, entry.generate ? pattern(entry.generate.generator.length) : `test-${entry.name.toLowerCase()}`.padEnd(entry.min, '0')]))
}

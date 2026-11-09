// `bun run dev` / `bun run preview` run this first: build .dev.vars from .dev.vars.example.
// Per key in the template, a directive on the line above says how to fill an empty value (see scripts/lib/dev-vars-template.ts):
//   # @generate hex32   a random value (64 hex characters)
//   # @prompt           ask in the terminal (when there is one)
// Values that are already filled in, or set in the environment, are never changed.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseTemplate } from './lib/dev-vars-template.ts'

const root = resolve(import.meta.dir, '..')
const file = join(root, '.dev.vars')
const read = async (name) => (existsSync(join(root, name)) ? readFile(join(root, name), 'utf8') : '')

const keyLine = (line) => line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)

const entries = parseTemplate(await read('.dev.vars.example'))
const config = JSON.parse((await read('wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, ''))
const required = config.secrets?.required ?? []
const lines = existsSync(file) ? (await read('.dev.vars')).split('\n') : []
if (lines.at(-1) === '') lines.pop()
const created = !lines.length
let changed = created
const filled = []
const unfilled = []

for (const { name, value: fallback, comments, generate, prompt: asks } of entries) {
  let at = lines.findIndex((line) => keyLine(line)?.[1] === name)
  if (at < 0) {
    if (lines.length) lines.push('')
    lines.push(...comments, `${name}=`)
    at = lines.length - 1
    changed = true
  }
  if (keyLine(lines[at])[2].trim() !== '' || process.env[name]) continue

  let value = fallback
  if (!value && generate) value = generate.generator.generate()
  if (!value && asks && process.stdin.isTTY) value = (prompt(`${name}:`) ?? '').trim()
  if (!value) { unfilled.push(name); continue }
  lines[at] = `${name}=${value}`
  filled.push(name)
  changed = true
}

// A required secret the template does not know about would be missing at runtime without any hint.
const known = new Set(entries.map((entry) => entry.name))
for (const name of required) {
  if (!known.has(name) && !process.env[name]) console.warn(`${name} is required by wrangler.jsonc but missing from .dev.vars.example.`)
}

if (changed) await writeFile(file, lines.join('\n') + '\n')
if (filled.length) console.log(`${created ? 'Created' : 'Updated'} .dev.vars. Filled in: ${filled.join(', ')}`)
if (unfilled.length) console.warn(`Fill these in .dev.vars yourself: ${unfilled.join(', ')}`)

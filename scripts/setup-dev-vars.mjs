// `bun run dev` / `bun run preview` run this first: build .dev.vars from .dev.vars.example.
// Per key in the template, a directive on the line above says how to fill an empty value:
//   # @generate hex32   a random value (64 hex characters)
//   # @prompt           ask in the terminal (when there is one)
// Values that are already filled in, or set in the environment, are never changed.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const file = join(root, '.dev.vars')
const read = async (name) => (existsSync(join(root, name)) ? readFile(join(root, name), 'utf8') : '')

const generators = { hex32: () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex') }
const keyLine = (line) => line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/)
const directiveLine = (line) => line.match(/^\s*#\s*@(generate|prompt)(?:\s+(\w+))?\s*$/)

/** The template as a list of keys, each with its comment lines, its directive and its default value. */
function parseTemplate(text) {
  const entries = []
  let comments = []
  let directive
  for (const line of text.split('\n')) {
    const key = keyLine(line)
    if (key) entries.push({ name: key[1], value: key[2].trim(), comments, directive }), (comments = []), (directive = undefined)
    else if (directiveLine(line)) directive = directiveLine(line).slice(1)
    else if (line.trim().startsWith('#')) comments.push(line)
    else (comments = []), (directive = undefined) // a blank line ends the block
  }
  return entries
}

const entries = parseTemplate(await read('.dev.vars.example'))
const config = JSON.parse((await read('wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, ''))
const required = config.secrets?.required ?? []
const lines = existsSync(file) ? (await read('.dev.vars')).split('\n') : []
if (lines.at(-1) === '') lines.pop()
const created = !lines.length
let changed = created
const filled = []
const unfilled = []

for (const { name, value: fallback, comments, directive } of entries) {
  let at = lines.findIndex((line) => keyLine(line)?.[1] === name)
  if (at < 0) {
    if (lines.length) lines.push('')
    lines.push(...comments, `${name}=`)
    at = lines.length - 1
    changed = true
  }
  if (keyLine(lines[at])[2].trim() !== '' || process.env[name]) continue

  let value = fallback
  if (!value && directive?.[0] === 'generate') value = generators[directive[1] ?? 'hex32']?.() ?? ''
  if (!value && directive?.[0] === 'prompt' && process.stdin.isTTY) value = (prompt(`${name}:`) ?? '').trim()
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

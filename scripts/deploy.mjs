// `bun run deploy [--generate-missing]`: make sure every R2 bucket and every secret the Worker needs exists, build, then `wrangler deploy`.
// The buckets come from `r2_buckets` and the secret names from `secrets.required` in wrangler.jsonc. How each one is produced (generator, minimum
// length, explanation) comes from .dev.vars.example, the same file `bun run dev` uses (scripts/lib/dev-vars-template.ts).
//   --generate-missing   without asking and without a terminal, generate the missing secrets the template marks
//                        `@generate ... ci`, and do not print their values. Other secrets still need a value.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { commentLines, parseTemplate } from './lib/dev-vars-template.ts'
import { bucketNames, ensureBuckets } from './lib/r2.ts'

const fail = (message) => { console.error(`\n${message}`); process.exit(1) }

const generateMissing = process.argv.includes('--generate-missing')
const unknownOptions = process.argv.slice(2).filter((argument) => argument !== '--generate-missing')
if (unknownOptions.length) fail(`Unknown option: ${unknownOptions.join(' ')}\nUsage: bun run deploy [--generate-missing]`)

const root = resolve(import.meta.dir, '..')
// Strip // comment lines before parsing, as scripts/recover-admin.mjs does.
const config = JSON.parse((await readFile(join(root, 'wrangler.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''))
const required = config.secrets?.required ?? []
const interactive = process.stdin.isTTY === true
const templateFile = join(root, '.dev.vars.example')
/** A secret without an entry in the template only has to be non-empty and is entered by hand. */
const template = existsSync(templateFile) ? parseTemplate(await readFile(templateFile, 'utf8')) : []

function wrangler(args, options = {}) {
  return Bun.spawn(['bunx', '--no-install', 'wrangler', ...args], { cwd: root, ...options })
}

/** Runs wrangler and collects its output instead of printing it. */
async function capture(args) {
  const child = wrangler(args, { stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { out, err, code }
}

async function existingSecrets() {
  const child = wrangler(['secret', 'list', '--format', 'json'], { stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  if (code === 0) return new Set(JSON.parse(out).map((secret) => secret.name))
  // Before the first deploy the Worker does not exist yet, so it has no secrets.
  if (/10007|not found|doesn't seem to be a worker/i.test(out + err)) return new Set()
  return fail(`Could not list the secrets of "${config.name}". Run \`bunx wrangler login\` if you are not signed in.\n${(err || out).trim()}`)
}

async function putSecret(name, value) {
  const child = wrangler(['secret', 'put', name], { stdin: new Blob([value]), stdout: 'inherit', stderr: 'inherit' })
  if (await child.exited !== 0) fail(`Could not set ${name}.`)
}

async function ensureSecrets() {
  if (!required.length) return
  const existing = await existingSecrets()
  const missing = required.filter((name) => !existing.has(name))
  if (!missing.length) return console.log(`Secrets present on "${config.name}": ${required.join(', ')}`)
  console.log(`Missing secrets on "${config.name}": ${missing.join(', ')}`)

  for (const name of missing) {
    const entry = template.find((candidate) => candidate.name === name)
    const min = entry?.min ?? 1
    const generate = entry?.generate
    const explanation = entry ? commentLines(entry) : []
    const supplied = process.env[name]
    if (supplied !== undefined) {
      if (supplied.length < min) fail(`${name} from the environment must have at least ${min} characters.`)
      await putSecret(name, supplied)
    } else if (generateMissing && generate?.ci) {
      await putSecret(name, generate.generator.generate())
      console.log(`Generated ${name} and stored it on the Worker. The value is not shown.`)
      for (const line of explanation) console.log(`  ${line}`)
    } else if (!interactive) {
      fail(`${name} is missing and there is no terminal to ask. Run \`bunx wrangler secret put ${name}\`, set ${name} in the environment and run again${generate?.ci ? ', or run `bun run deploy --generate-missing`' : ''}.`)
    } else if (generate && confirm(`Generate a random ${name} and store it on the Worker?`)) {
      const value = generate.generator.generate()
      await putSecret(name, value)
      // Secrets cannot be read back from Cloudflare. This is the only time the value is shown.
      console.log(`\n${name}: this is the only time the value is shown.`)
      for (const line of explanation) console.log(`  ${line}`)
      console.log(`${value}\n`)
    } else {
      console.log(`Enter the value for ${name}.`)
      if (await wrangler(['secret', 'put', name], { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' }).exited !== 0) fail(`Could not set ${name}.`)
    }
  }
}

async function run(command) {
  if (await Bun.spawn(command, { cwd: root, stdout: 'inherit', stderr: 'inherit' }).exited !== 0) process.exit(1)
}

await ensureBuckets(bucketNames(config), capture).catch((error) => fail(error.message))
await ensureSecrets()
await run(['bun', 'run', 'build'])
await run(['bunx', '--no-install', 'wrangler', 'deploy'])

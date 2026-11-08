// `bun run deploy`: make sure every R2 bucket and every secret the Worker needs exists, build, then `wrangler deploy`.
// The secret names come from `secrets.required` and the buckets from `r2_buckets` in wrangler.jsonc, so the lists live in one place.
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { bucketNames, ensureBuckets } from './r2.ts'

const root = resolve(import.meta.dir, '..')
// Strip // comment lines before parsing, as scripts/recover-admin.mjs does.
const config = JSON.parse((await readFile(join(root, 'wrangler.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''))
const required = config.secrets?.required ?? []
const interactive = process.stdin.isTTY === true

/** Per-secret rules. A secret without an entry only has to be non-empty and is entered by hand. */
const rules = {
  AUTH_PEPPER: { min: 32, generate: () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex') },
}

const fail = (message) => { console.error(`\n${message}`); process.exit(1) }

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
    const rule = rules[name] ?? { min: 1 }
    const supplied = process.env[name]
    if (supplied !== undefined) {
      if (supplied.length < rule.min) fail(`${name} from the environment must have at least ${rule.min} characters.`)
      await putSecret(name, supplied)
    } else if (!interactive) {
      fail(`${name} is missing and there is no terminal to ask. Run \`bunx wrangler secret put ${name}\`, or set ${name} in the environment and run again.`)
    } else if (rule.generate && confirm(`Generate a random ${name} and store it on the Worker?`)) {
      const value = rule.generate()
      await putSecret(name, value)
      // Secrets cannot be read back from Cloudflare. This is the only time the value is shown.
      console.log(`\n${name} (store it in a password manager; if it is lost, existing passwords stop working):\n${value}\n`)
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

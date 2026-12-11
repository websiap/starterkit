// `bun scripts/starter.ts ref|remote <ref>|is-main|worker`: the rules of scripts/lib/upstream.ts for shell scripts
// (sync-main.sh) and workflows.
//   ref          prints the starter's ref: upstream/main, origin/main, or main
//   remote <ref> prints the remote to fetch before merging <ref>, or nothing for a local branch
//   is-main      exits 0 on the starter's own main, 1 elsewhere
//   worker       prints the Worker name; `starter` in the starter itself, the project's name elsewhere
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { readIdentity } from './lib/project-identity'
import { isStarterMain, remoteOf, starterRef } from './lib/upstream'

const git = (...args: string[]) => {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  return { ok: result.status === 0, out: (result.stdout ?? '').trim() }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const worker = () => readIdentity({
  wrangler: read('wrangler.jsonc'),
  durableObjects: read('src/durable-objects.ts'),
  packageJson: read('package.json'),
  projectConfig: '', // only the app name lives there
}).worker
const remotes = git('remote').out.split('\n').filter(Boolean)
const [command, argument] = process.argv.slice(2)

if (command === 'ref') console.log(starterRef(remotes, git('rev-parse', '--verify', '--quiet', 'origin/main').ok))
else if (command === 'remote' && argument) { const remote = remoteOf(argument, remotes); if (remote) console.log(remote) }
else if (command === 'is-main') process.exit(isStarterMain(git('branch', '--show-current').out, remotes) ? 0 : 1)
else if (command === 'worker') console.log(worker())
else { console.error('Usage: bun scripts/starter.ts ref | remote <ref> | is-main | worker'); process.exit(2) }

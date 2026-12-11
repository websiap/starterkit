// `bun scripts/starter.ts ref|remote <ref>|is-main`: the rules of scripts/lib/upstream.ts for shell scripts (sync-main.sh).
//   ref          prints the starter's ref: upstream/main, origin/main, or main
//   remote <ref> prints the remote to fetch before merging <ref>, or nothing for a local branch
//   is-main      exits 0 on the starter's own main, 1 elsewhere
import { spawnSync } from 'node:child_process'
import { isStarterMain, remoteOf, starterRef } from './lib/upstream'

const git = (...args: string[]) => {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  return { ok: result.status === 0, out: (result.stdout ?? '').trim() }
}
const remotes = git('remote').out.split('\n').filter(Boolean)
const [command, argument] = process.argv.slice(2)

if (command === 'ref') console.log(starterRef(remotes, git('rev-parse', '--verify', '--quiet', 'origin/main').ok))
else if (command === 'remote' && argument) { const remote = remoteOf(argument, remotes); if (remote) console.log(remote) }
else if (command === 'is-main') process.exit(isStarterMain(git('branch', '--show-current').out, remotes) ? 0 : 1)
else { console.error('Usage: bun scripts/starter.ts ref | remote <ref> | is-main'); process.exit(2) }

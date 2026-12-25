# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-25.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`. Last release `vaultkit/v0.4.0` (accounts tied to the
  starter). The user's deploy `https://vaultkit.websiap-dev.workers.dev` runs v0.2.1 or later.
- **PLAN stage 1 (web vault) is built and committed locally, not pushed, not released.** The owner opens and manages the
  vault at `/app` without a Bitwarden app: unlock and lock, automatic lock, list with search and filters, view, copy, create,
  edit, folders, favourites, trash, TOTP codes, password generator. `/app/connect` holds the app set-up help. Both APIs restore
  from the trash and refuse stale saves; sign-in tries are limited.
- `bun run check`, `bun run init-project --check`, and the full test suite pass. Tried in a browser (360 px and 1280 px),
  on a production build, and with the `bw` CLI both ways.
- **Not proven:** that the web opens the items the Android app made on the deploy (expected: field by field with their own
  key, like the CLI's; SPEC "What the web can read"). An item it cannot open is listed as "Item tidak terbaca" and is never
  saved over.
- **Needs the starter** (reported to the user, not made): a way for a project to set response headers on SPA pages, for
  `frame-ancestors 'none'` / `X-Frame-Options` (SPEC "Pages' protection").
- **Next**: the user reviews, then push and release. After the upgrade: open the vault on the deploy's web and check the
  Android items. Then PLAN stage 2 (import, export, change the master password).

## Good to know

- Dev: `bun run dev -- --port 5188 --strictPort`. Local admin: `admin@vaultkit.test` / `Password123!@#` (its vault's master
  password, local only: `kopi pagi di teras belakang`). The local vault holds test items, three of them forged on purpose:
  an unreadable one, a passport (type 8), and an SSH key.
- Clients refuse `http://`, so put the HTTPS proxy in front: make a cert (command at the top of
  `src/features/vaultkit/scripts/https-proxy.mjs`), then `bun src/features/vaultkit/scripts/https-proxy.mjs`.
- CLI: `npm i @bitwarden/cli` in a scratch folder, then run it with `BITWARDENCLI_APPDATA_DIR=<folder>/data
  NODE_EXTRA_CA_CERTS=<cert>`, `bw config server https://localhost:9443`. The CLI prints "decryption operation failed" for the
  forged unreadable item; that is expected.
- The page policy (CSP) is only in the built app: `bun run dev` does not show what it blocks. Check a new outside resource
  with `bun run preview` (not next to `dev`).
- This machine (WSL) crashed when the suite ran as four parallel processes: run it as shards one after the other
  (`bunx vitest run --shard=1/6 --maxWorkers=2`, ...), and nothing heavy beside it.
- The starter's phone sidebar stays open after choosing a page (seen at 360 px); that is the starter's, not changed here.
- A vault is turned on from `/app` by a signed-in starter account (`POST /api/vaultkit/setup`); Bitwarden's "Create account"
  answers 403.
- The deploy: migration `vaultkit_0003_accounts` gives its only admin the vault's email, so after the upgrade from v0.2.1 the
  user signs in to `/login` with that email and their account password.
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden source for protocol shapes: `~/.opensrc/repos/github.com/shuaiplus/NodeWarden/main` (reference only, LGPL).

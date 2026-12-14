# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-14.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`, pushed. Preview release `vaultkit/v0.1.0`
  (the spike) is tagged for trying deploy and the web installer.
- PLAN step 0 is done except the user's review. The spike (`8a8bf3a`) has a minimal vault API in
  `src/features/vaultkit/`. The official `bw` CLI logs in, syncs, and edits items through it ([SPIKE.md](./SPIKE.md)).
- `bun run check` and `bun run test` pass. One test is an expected failure (`it.fails`): the browser-extension
  preflight, blocked on the `main` change in PLAN step 2.
- SPEC and PLAN were reviewed; the findings are folded in (PLAN Log, 2026-12-14).
- SPEC open decisions 1–2 are accepted.
- **Next**: the user deploys or installs `vaultkit/v0.1.0`. Then PLAN step 1: a test Worker (needs the user's go-ahead)
  and desktop/mobile clients against it, for go/no-go. The one `main` change (CORS headers) is step 2.

## Good to know

- Dev: `bun run dev -- --port 5188 --strictPort`. Clients refuse `http://`, so put the HTTPS proxy in front:
  make a cert (command at the top of `src/features/vaultkit/scripts/https-proxy.mjs`), then
  `bun src/features/vaultkit/scripts/https-proxy.mjs`.
- CLI: `npm i @bitwarden/cli` in a scratch folder (used `/tmp/vk-bw`), then run it with
  `BITWARDENCLI_APPDATA_DIR=/tmp/vk-bw/data NODE_EXTRA_CA_CERTS=/tmp/vk-cert.pem`,
  `bw config server https://localhost:9443/api/bw`. `/tmp` is wiped on reboot: reinstall the CLI and remake the cert
  if they are gone.
- Until PLAN step 3, a vault account is made with
  `bun src/features/vaultkit/scripts/register.ts http://localhost:5188/api/bw <email> <master-password>`. Only the
  first vault account may register. Local data has one: `spike@vaultkit.test`.
- On a deployed preview, the first caller of `/api/bw/identity/accounts/register` owns the vault (spike rule, until
  PLAN step 3). Register with `scripts/register.ts https://<host>/api/bw ...` right after deploying.
- No starter admin exists in local data yet (`/setup`). Use `admin` / `Password123!@#` when making it (AGENTS.md).
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden source for protocol shapes: `~/.opensrc/repos/github.com/shuaiplus/NodeWarden/main`.

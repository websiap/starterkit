# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-15.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`, pushed. Releases: `vaultkit/v0.1.0` (spike,
  server URL `https://<host>/api/bw`), `vaultkit/v0.2.0` (server URL at the root, `https://<host>`),
  `vaultkit/v0.2.1` (cipher shapes of other clients, field-level errors).
- The user deployed v0.1.0 at `https://vaultkit.websiap-dev.workers.dev`: Firefox extension and Android log in and
  sync (SPEC "Compatibility").
- Server URL at the root: `serverApi.rootPaths` on `main` (PRs #21, #22); VaultKit claims its root paths in
  `plugin.ts`. `/api/bw` still works.
- `bun run check` and `bun run test` pass. One expected failure (`it.fails`): the browser-extension preflight,
  blocked on the CORS change in PLAN step 2 (Chrome; Firefox already works).
- v0.2.0 at the root URL: extension and Android log in and sync; creating an item on Android answered "Item tidak
  valid". v0.2.1 accepts a null `name` with an encrypted `data` (the likely cause, from `bitwarden/android`).
- v0.2.1 deployed: Firefox extension and Android log in, sync, and create items at the root URL.
- **Next**: go/no-go with the user (PLAN step 1; desktop and iOS still untried). On go: step 2 (CORS on `main`, for
  Chrome), then step 3 (accounts tied to the starter, which closes the first-caller registration). Then go/no-go (PLAN step 1), then step 2 (CORS on `main`) and step 3 (accounts tied to the starter).

## Good to know

- Dev: `bun run dev -- --port 5188 --strictPort`. Clients refuse `http://`, so put the HTTPS proxy in front:
  make a cert (command at the top of `src/features/vaultkit/scripts/https-proxy.mjs`), then
  `bun src/features/vaultkit/scripts/https-proxy.mjs`.
- CLI: `npm i @bitwarden/cli` in a scratch folder (used `/tmp/vk-bw`), then run it with
  `BITWARDENCLI_APPDATA_DIR=/tmp/vk-bw/data NODE_EXTRA_CA_CERTS=/tmp/vk-cert.pem`,
  `bw config server https://localhost:9443` (or `.../api/bw`). `/tmp` is wiped on reboot: reinstall the CLI and remake the cert
  if they are gone.
- Until PLAN step 3, a vault account is made with
  `bun src/features/vaultkit/scripts/register.ts http://localhost:5188/api/bw <email> <master-password>`. Only the
  first vault account may register. Local data has one: `spike@vaultkit.test`.
- On a deployed preview, the first caller of `/api/bw/identity/accounts/register` owns the vault (spike rule, until
  PLAN step 3). Register with `scripts/register.ts https://<host>/api/bw ...` right after deploying. The deploy at
  `vaultkit.websiap-dev.workers.dev` already has its vault.
- No starter admin exists in local data yet (`/setup`). Use `admin` / `Password123!@#` when making it (AGENTS.md).
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden source for protocol shapes: `~/.opensrc/repos/github.com/shuaiplus/NodeWarden/main`.

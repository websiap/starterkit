# VaultKit: project notes

A Bitwarden-compatible password vault for one person or a small team, on one Worker. Official Bitwarden clients
(browser extension, desktop, mobile, `bw` CLI) talk to it; the starter's `/app` and `/admin` manage it.
Protocol reference: NodeWarden (`shuaiplus/NodeWarden`, LGPL-3.0) and Vaultwarden.

Reading order: `docs/vaultkit/HANDOFF.md`, `docs/vaultkit/SPEC.md`, `docs/vaultkit/PLAN.md`, then
`docs/vaultkit/SPIKE.md` for the spike's findings.

## Rules

- **Server URL is `https://<host>`**, like Vaultwarden. Routes live under the plugin's `serverApi` prefix `/api/bw`
  (`routes/api/bw/**`), so the starter's session, Origin, and JSON checks skip them and each route checks its Bearer
  token with `bearerAccount` (`src/features/vaultkit/http.ts`). `serverApi.rootPaths` serves them at the root too
  (`/identity/...`, `/api/sync`); `https://<host>/api/bw` still works as a server URL. Under `/api` the plugin claims
  each Bitwarden `api/<x>` by name (`plugin.ts`); a new Bitwarden endpoint under a new `/api/<x>` needs its name added
  there. A starter or plugin route under a claimed `/api/<x>` takes it from the vault: the guard test in
  `vaultkit.test.ts` fails when it happens.
- **Zero-knowledge.** The server never sees the master password or plaintext. Keys, names, notes, and cipher fields
  are EncStrings stored and returned as they come. Never log request bodies.
- **A vault belongs to one starter account** (`vaultkit_accounts.user_id`, cascade on delete). Accounts sign in by
  email (`login: 'email'`); the vault's email is the account's and is the KDF salt. The account password opens
  `/app`; the master password (never sent, client-side KDF) opens the vault. A vault is turned on only from
  `/app` (`app/crypto.ts` makes the keys in the browser); Bitwarden's "Create account" answers 403. Login,
  refresh, and Bearer checks find accounts through `accountByEmail`/`accountById` in `server.ts`, which refuse an
  unlinked or disabled vault and an inactive starter account.
- **Web vault** (`/app`, SPEC "Web vault"). The user key and plaintext live only in the memory of `app/session.ts`, never in
  storage, the URL, a request, or a log. An edit goes through `sealForm` (`app/items.ts`), which starts from the server's
  JSON and replaces only what changed; never build a cipher from the form alone. Web routes are session routes under
  `/api/vaultkit/**` (`web-routes.ts`); a write sends the `revisionDate` it read.
- **The vault's stamp** (SPEC). A web write that stores encrypted data sends the stamp its key was opened with (`X-Vault-Stamp`, `forUser(..., stamp)`);
  a Bearer write goes through `forBearer`. A new write path without it could store items under a replaced key, which nobody can open.
- **What replaces the master password or the key** goes through `proofAttempt`, the Worker's hash check, and `replaceSecret` (`server.ts`): one
  statement that applies only to the row that was checked. Test the refused cases first (`password.test.ts`, `api.test.ts`).
- **Files** (`app/plain.ts`, `app/import-file.ts`, `app/export-file.ts`) are read and made in the browser only. Whatever a file loses is named to the
  person, never dropped silently. Property names the web does not know are shown, their values are not sent.
- Access tokens are HS256 JWTs (clients decode them), keyed by HKDF of `AUTH_PEPPER` (info `vaultkit-jwt`); no own
  secret. Rotating `AUTH_PEPPER` signs every client out.
- Cipher JSON is stored whole (`vaultkit_ciphers.data`) minus server-computed fields (`cipherData`), so new client
  fields round-trip without a migration.
- Responses use the shapes in `http.ts` (camelCase, plus PascalCase aliases some clients read). Check a new shape
  against NodeWarden before inventing one.
- HTTPS is required by every client; local testing uses `scripts/https-proxy.mjs`.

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
- **Vault accounts are not starter accounts.** A vault account is an email + master password (client-side KDF);
  a starter account signs in to `/app` and `/admin`. SPEC proposes a 1:1 link (open decision 1).
- Access tokens are HS256 JWTs (clients decode them), keyed by HKDF of `AUTH_PEPPER` (info `vaultkit-jwt`); no own
  secret. Rotating `AUTH_PEPPER` signs every client out.
- Cipher JSON is stored whole (`vaultkit_ciphers.data`) minus server-computed fields (`cipherData`), so new client
  fields round-trip without a migration.
- Responses use the shapes in `http.ts` (camelCase, plus PascalCase aliases some clients read). Check a new shape
  against NodeWarden before inventing one.
- HTTPS is required by every client; local testing uses `scripts/https-proxy.mjs`.

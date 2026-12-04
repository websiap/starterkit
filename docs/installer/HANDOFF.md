# Installer handoff

## Where the work stands

- Latest work (pushed on `usecase/installer`, not released or deployed): the installer installs releases that use **Workers AI** (the `ai` binding) and **Vectorize** (`vectorize` bindings). The first user is `usecase/feedback` (help center search: `AI` with `@cf/google/embeddinggemma-2`, one 256-dimension cosine index with a number metadata index on `product_id`). Nothing of it has run against a real Cloudflare account yet; see "Not yet checked" below.
- Before it: the merge of `origin/usecase/installer` (CI's merge of `main`) with the local docs commit about app deletion. Also not pushed.
- Next: push, allow `vectorize.write` on the OAuth client **before** deploying the installer (see below), deploy, then install the feedback app once it is released with `vectorize` in its release.json.

## Workers AI and Vectorize (this change)

- Contract: `release.json` has an optional `vectorize: { binding, dimensions, metric, metadataIndexes: { propertyName, indexType }[] }[]` (type `VectorizeIndex` in `contract.ts`; written by `scripts/release.ts` on `main` from `src/project/installer.json`). Workers AI needs nothing there: the installer reads `wrangler.ai.binding`. A `vectorize` binding with no shape in release.json is refused with an Indonesian message (`vectorizeIndexes` in `deploy/script.ts`) when the release is loaded, and again at upload.
- Index name per installation (`vectorizeIndexName`): `<worker>-<binding>`, the binding lowercased with runs of other characters turned into `-`; `v-` in front when the Worker name starts with a digit (an index name must start with a letter: OpenAPI pattern `^([a-z]+[a-z0-9_-]*[a-z0-9]+)$`; at most 64 bytes per the Vectorize limits page); past 64 characters, the first 55 plus `-` and an 8-hex FNV-1a hash of the full name. Never the name in wrangler.json. Deterministic, so an upgrade finds the same index.
- Script upload: `{ type: 'vectorize', name, index_name }` and `{ type: 'ai', name }` (OpenAPI `workers_binding_kind_vectorize`, `workers_binding_kind_ai`).
- Install (`deploy/install.ts`, in the "Menyiapkan penyimpanan (R2, Vectorize)" step, after the R2 buckets and before the script upload): `GET /accounts/:id/vectorize/v2/indexes/:name`; when that fails and the account's list (`GET .../vectorize/v2/indexes`) does not have the name, `POST .../vectorize/v2/indexes` with `{ name, description, config: { dimensions, metric } }`. An existing index with other dimensions or metric stops the install (neither can change in place). Then `GET .../:name/metadata_index/list`, and `POST .../:name/metadata_index/create` (`{ propertyName, indexType }`) for each one missing; one with the same property and another type stops the install. Creating one is asynchronous: when the create is refused, the list is read again (three times, 2 s apart) and the step passes once it shows up with the right type (a retry after a metadata index was made but not yet listed). Same on upgrade, so a version can add a metadata index.
- Permission check up front: when the release has an index, the verify step lists the account's indexes, and a 401/403 stops the install with `VECTORIZE_PERMISSION` ("Vectorize: Edit") before anything changes. The token probe (`inspectToken`) tests `GET /accounts/:id/vectorize/v2/indexes`, shown as "pencarian AI (Vectorize)" in the token sheet. The install page refuses at "Lanjut", and the Perbarui tab shows the connect panel (`NeedsToken need="vectorize"`), when the token was not found able to use Vectorize. A connection saved before this change has no `vectorize` key and counts as unable (it came from the old link, which had no Vectorize permission).
- Relay: five rules, all under `/accounts/:account/vectorize/v2/indexes` (list, get one, create, list and create metadata indexes). No delete, no vectors, not the deprecated v1 API.
- Permissions: the API token link adds `{ key: 'vectorize', type: 'edit' }`. OAuth `SCOPES` adds `vectorize.write` (the scope the OpenAPI spec gives for every call above). A Workers AI binding needs no permission: deploying a Worker with bindings needs no permission on the bound resources (Workers docs, "Workers roles and permissions").
- Uninstall keeps the indexes, like R2 buckets, and names them in the answer (`UninstallResult.indexes`) and the toast.
- The install form, the Perbarui tab, the catalog card, and the landing page say which R2 buckets and Vectorize indexes an app gets and that it uses Workers AI, with a note that both have a free allowance on Workers Free.

## Not yet checked on a real account

- **`vectorize.write` must be allowed on the OAuth client before this is deployed**, or every OAuth sign-in fails with `invalid_scope` (DEPLOY.md, section 3).
- The `vectorize` short key in the API token link: Cloudflare's list of template keys does not include Vectorize, and a user-token link drops an unknown key silently. Open the link and check that "Vectorize: Edit" is preselected; if not, find the right key (or move to an account-token link, which takes permission group IDs).
- The status Cloudflare answers for a missing index (the code does not rely on 404: it checks the list), and how soon `metadata_index/list` shows a metadata index after it is created (a refused create waits up to 6 s for it).
- Uploading a script with a `vectorize` binding right after creating its index, and the upload with an `ai` binding from an OAuth token (expected to need no extra scope).
- From before: the backup export on a real account, including how long a new secret takes to reach the Worker; the R2, KV, and Zone permission probes (especially `GET /zones` for a token without Zone read); the OAuth return to a sheet tab.

## What exists

- `Aplikasi saya` (`/app`) is a launcher; each app opens a sheet (`?view=<id>&tab=`) with its Cloudflare account and token at the top (`AccountBar`), then Ringkasan (with the danger zone: Hapus dari daftar, Hapus aplikasi), Perbarui (`app/Upgrade.tsx`, reusing `install()`), Domain, Backup, Kit, and Admin tabs. `/app/pasang` installs new apps and still upgrades when the typed Worker name runs an older version. `/app/domain`, `/app/kit`, and `/app/recover` redirect to the matching tab.
- Cloudflare tokens live only in the browser (`deploy/connections.ts`), one per account, per tab or remembered per member; logout clears both. One API token link has every permission the installer uses.
- Backup (`codes.ts`, `BACKUP_EXPORT_CODE`), app deletion (`uninstall.ts`, checked on a real account on 2026-12-01), and the release dashboard's **Ikuti rilis terbaru** switch: see [Accounts, installations, and managed releases](accounts-and-releases.md).

## Good to know

- Checked for this change: `bun run check` and `bun run test`, all passing. `deploy.test.ts` covers install, retry, upgrade (a new metadata index, an index first brought by an upgrade), a mismatched index, a missing permission, a missing index answering 410, the name rule, and the bindings sent; `relay.test.ts` the new rules; `installations.test.ts` the kept indexes on uninstall.
- Sources: the Cloudflare OpenAPI spec (`https://github.com/cloudflare/api-schemas`, `openapi.json`: Vectorize v2 paths, `x-forge-oauth-scopes`, binding kinds), `https://developers.cloudflare.com/vectorize/platform/limits/`, `https://developers.cloudflare.com/vectorize/best-practices/create-indexes/`, `https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/`, `https://developers.cloudflare.com/workers/authorization/workers/`.

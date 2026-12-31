# Handoff: Memokit

## Where the work stands (2026-12-31)

- Branch `usecase/memokit`, worktree `../websiap-starterkit-memokit`. Released up to `memokit/v0.1.7` (`6c0649d`). **v0.1.8 is ready to release: committed locally, not pushed, not tagged, no package kept.** Notes are in `src/project/release-notes.md`; this branch keeps no version number elsewhere.
- v0.1.8 changes (from starter sync up to `main` `38c03d5139`; no changes inside `src/features/memokit/` except the new `upgrade.test.ts`):
  - One new migration: `mcp_0004_token_names` (adds `name` defaulting to `''` to `mcp_grants`), so an updated install cannot go back to 0.1.7. `src/features/memokit/upgrade.test.ts` rewinds a fresh DB to the 0.1.7 schema, seeds accounts, settings, starter data tables, MCP grants/tokens, and every `mk_*` table, runs `applyMigrations` twice, and verifies all rows, FTS5 search, MCP OAuth/manual/Claude Code/Codex tokens, and API keys still work.
  - Admin actions that open admin access (adding an admin, making a member an admin, resetting/changing an admin's password, turning off `auth.confirmAdminChanges`) now ask for the acting admin's own password (`auth.confirmAdminChanges`, default on, in Pengaturan → Akun & Login). Wrong current passwords during profile password change are now rate-limited per session.
  - DataTable keeps overlapping URL updates and clears unsent search text on "Atur ulang" (affects `Memori` and `Pengguna`).
  - `Koneksi MCP` now shows "Cara memasang" tabs for allowed AI apps, opens the manual token dialog from "Buat token" at the top (with optional name up to 60 chars and lifetime 7/30/90 days, or 1 year read-only), and displays Claude Code and Codex under their own names.
  - Internal starter fixes: `brand` files skip `publicSettings()` DO RPC, fallback routes answer `HEAD`, and router links across `/app` and `/admin` reload into the target bundle.
- `bun run check`, `bun run init-project --check`, and `bun run test` pass.
- **Emptying a real index is still untried** (from 0.1.7). If Vectorize refuses, the app retries every hour (sooner after a save) and goes on where it stopped; notes and documents are not touched, and Perawatan keeps saying that the index is being emptied. Nothing has been tried against a real Vectorize index or Workers AI yet (tests use `setVectorStoreDouble`). In the browser, "emptying" and "empty" on `/app/maintenance` were only seen with a mocked status answer.

## Next

- Release v0.1.8 (`websiap-release`) when the user asks: push, wait for checks, build the package, tag.
- Review/fix `consent` texts in `src/features/memokit/tools.ts`: `consent.write` does not mention `Daftar Tolak` (`memokit.forget` with `reason: 'wrong'` and `memokit.tombstone_remove`) or that `memokit.link` (`supersedes`) closes the target's validity, and says MCP deletes spaces and documents even though there are no delete tools for them; `consent.read` omits the tombstone count returned by `memokit.stats`.
- Align the menu instructions in `src/features/memokit/app/McpOnboarding.tsx` with the updated steps in `src/features/mcp/app/InstallGuide.tsx`.
- After the release, on a test install with real bindings: turn semantic search off and see `/app/maintenance` say the index is empty, then on, and see it fill.
- Calibrate `memokit.semanticMinScore` (default `0.5`, unmeasured) on `test2-memokit` (which still ran v0.1.2 on 2026-12-19): set it to `0`, run unrelated queries and paraphrases, read the similarity badges, and put the floor between them. Baseline of 36 queries on v0.1.2: rank 1 for 58%, top 5 for 92%, MRR 0.72. Test data there: 72 memories (tag `eval-vektor`), document `eval-panduan-onboarding`, space `eval-sandbox`.
- Still open: paraphrases over documents are weak (1 of 3 at rank 1).

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts` (memories), `knowledge.ts` (spaces, documents, graph), `semantic.ts` (ranking, sync, emptying, alarm), `ops.ts` (JSONL, keys), `privacy.ts` with `spoken-secrets.ts`, `tools.ts` (MCP tools), `upgrade.test.ts` (0.1.7 → 0.1.8 upgrade verification).
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata, release notes. `home`, `notes`, and `mail` are disabled; `/` and `/admin` lead to `/app`.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys, maintenance runs, and vector state are left out of backups.

## Good to know

- Unclear sentences that stay as typed, on purpose: a plain word after "adalah" ("kata sandi wifi adalah melati"), several words, no link word ("password wifi melati123"), "kata sandi wifi - melati123". Known limit, kept on purpose (decided 2026-12-27): the older rule for `password:`, `token:`, and `secret:` hides the rest of the line, also ordinary text ("password: diganti tiap bulan").
- Filling the index reads all notes of an account per batch of 32, so refilling thousands of notes costs many rows read on the Free Plan (about 1.5 million for 5,000 notes). Emptying does not.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota. Local search is FTS5 only.
- Do not run `dev` and `preview` together or reset local state. `.mcp.json` and `.omp/` in the worktree are the user's: leave them untracked.
- JSONL imports: 512 KiB for the whole request; a tombstone conflict aborts the batch.
- Embedding model: `@cf/google/embeddinggemma-2` (256 dimensions, active; replaced deprecated `@cf/google/embeddinggemma-300m`).

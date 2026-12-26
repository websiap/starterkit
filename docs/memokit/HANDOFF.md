# Handoff: Memokit

## Where the work stands (2026-12-27)

- Branch `usecase/memokit`, worktree `../websiap-starterkit-memokit`. Released up to `memokit/v0.1.6` (`2e44dcf`). **v0.1.7 is ready to release: committed locally, not pushed, not tagged, no package built.** Notes are in `src/project/release-notes.md`; this branch keeps no version number elsewhere.
- v0.1.7 changes:
  - `spoken-secrets.ts` hides passwords, PINs, and codes in ordinary Indonesian, Malay, and English sentences on every way in. `privacy.test.ts` holds the list of sentences to hide and the list to leave whole; add a case there first when changing a pattern.
  - Turning `memokit.semanticSearch` off empties the Vectorize index (`emptyIndex` in `semantic.ts`), also for installs of 0.1.6 where it was off already. No migration of ours: progress is in `ctx.storage.kv`.
  - The starter brought the migrations `auth_0006` and `auth_0007`, so an updated install cannot go back.
- `bun run check`, `bun run test`, and `bun run init-project --check` pass.
- **Emptying a real index is still untried.** If Vectorize refuses, the app retries every hour (sooner after a save) and goes on where it stopped; notes and documents are not touched, and Perawatan keeps saying that the index is being emptied. A test covers the retry and the notes. Nothing else was tried against a real Vectorize index or Workers AI either (tests use the double in `setVectorStoreDouble`). In the browser, "emptying" and "empty" on `/app/maintenance` were seen with a mocked status answer, because a local copy has no index.

## Next

- Release v0.1.7 (`websiap-release`) when the user asks: push, wait for checks, build the package, tag.
- After the release, on a test install with real bindings: turn semantic search off and see `/app/maintenance` say the index is empty, then on, and see it fill.
- Calibrate `memokit.semanticMinScore` (default `0.5`, unmeasured) on `test2-memokit`, which still ran v0.1.2 on 2026-12-19: set it to `0`, run unrelated queries and paraphrases, read the similarity badges, and put the floor between them. Baseline of 36 queries on v0.1.2: rank 1 for 58%, top 5 for 92%, MRR 0.72. The test data there: 72 memories (tag `eval-vektor`), document `eval-panduan-onboarding`, space `eval-sandbox`.
- Still open: paraphrases over documents are weak (1 of 3 at rank 1); the steps per AI client in `app/McpOnboarding.tsx` came from memory, so verify the menu names.

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts` (memories), `knowledge.ts` (spaces, documents, graph), `semantic.ts` (ranking, sync, emptying, alarm), `ops.ts` (JSONL, keys), `privacy.ts` with `spoken-secrets.ts`, `tools.ts` (MCP tools).
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata, release notes. `home`, `notes`, and `mail` are disabled; `/` and `/admin` lead to `/app`.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys, maintenance runs, and vector state are left out of backups.

## Good to know

- Unclear sentences that stay as typed, on purpose: a plain word after "adalah" ("kata sandi wifi adalah melati"), several words, no link word ("password wifi melati123"), "kata sandi wifi - melati123". Known limit, kept on purpose (decided 2026-12-27): the older rule for `password:`, `token:`, and `secret:` hides the rest of the line, also ordinary text ("password: diganti tiap bulan").
- Filling the index reads all notes of an account per batch of 32, so refilling thousands of notes costs many rows read on the Free Plan (about 1.5 million for 5,000 notes). Emptying does not.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota. Local search is FTS5 only.
- Do not run `dev` and `preview` together or reset local state. `.mcp.json` and `.omp/` in the worktree are the user's: leave them untracked.
- JSONL imports: 512 KiB for the whole request; a tombstone conflict aborts the batch.

# Resto handoff

## Status

Local `usecase/resto` worktree: `/Users/fadlee/Projects/fullstack-hono-react-cf-resto`. Merged main through `a76932c166` without conflicts. The subsequent repair commit contains `package.json`, README and this handoff. User requested committing and pushing all repairs; no deployment requested. Feature progress remains in [PLAN.md](PLAN.md).

## Repair

`bun run test` now runs `vitest run --maxWorkers=2` rather than using the host-dependent default (seven workers here). Account-heavy fixtures still use real APIs, real 100,000-iteration password hashing and per-file isolated workerd runtimes. No retries, skipped tests, longer timeouts or application changes were added. Temporary diagnostic instrumentation in `test-helpers.ts` was removed.

## Evidence

The recorded cross-branch run had nine five-second timeouts across seven restaurant test files. Those seven files passed all 158 tests when run together; a later full diagnostic suite at default concurrency moved the timeout to `scope.test.ts` (5064ms), with 564/565 tests passing. Another suite ran concurrently during part of that diagnostic run, so external host load also matters. This supports resource contention rather than a fixed failure in the original nine operations; per-helper console timings were unavailable.

With the two-worker script, identity/core-edit checks and `bun run check` passed; the complete Worker suite passed all 565 tests. The slowest test still took 4925ms against the unchanged 5000ms limit: this successful run is not proof against heavier host contention. Existing native-config, secret-discovery, event-handler and intentional backup-stream warnings remain.

## Next

Do not weaken production auth or inflate timeouts to hide slow fixture setup. If timeouts recur, profile the account setup cost under the actual host load before changing fixtures or scheduling again.

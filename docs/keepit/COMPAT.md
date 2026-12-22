# Keepit: compatibility with the Karakeep app

- App version checked: **1.16.0** (`apps/mobile/app.config.js`).
- Reference: `karakeep-app/karakeep`, branch `main`, fetched 2026-12-05T19:16Z with `opensrc` (it keeps no Git history,
  so there is no commit id to name).

Every procedure the app calls, itself or through the `shared-react` hooks it imports. `bun scripts/keepit-compat.ts`
compares this list with a checkout of the reference; `src/features/keepit/compat.test.ts` checks that the rows marked
`done` are exactly the procedures our router has. Phases: [PLAN.md](PLAN.md). A stub answers an empty result of the right
shape (SPEC "Stubs"); mark a row `done` once the router answers it, a stub included, and keep the note.

| Procedure | Phase | Status | Note |
|---|---|---|---|
| `config.clientConfig` | 0 | done |  |
| `apiKeys.exchange` | 1a | planned |  |
| `apiKeys.validate` | 1a | planned |  |
| `apiKeys.revoke` | 1a | planned |  |
| `users.whoami` | 0 | done |  |
| `users.settings` | 1a | planned |  |
| `users.updateSettings` | 1a | planned |  |
| `users.stats` | 1a | planned |  |
| `users.deleteAccount` | 1b | planned |  |
| `bookmarks.createBookmark` | 1a | planned | assets in 1b |
| `bookmarks.updateBookmark` | 1a | planned |  |
| `bookmarks.deleteBookmark` | 1a | planned |  |
| `bookmarks.getBookmark` | 1a | planned |  |
| `bookmarks.getBookmarks` | 1a | planned |  |
| `bookmarks.updateTags` | 1a | planned |  |
| `bookmarks.searchBookmarks` | 1b | planned |  |
| `bookmarks.recrawlBookmark` | 2 | planned |  |
| `bookmarks.updateReadingProgress` | 2 | planned |  |
| `bookmarks.getReadingProgress` | 2 | planned | stub in 1a |
| `bookmarks.summarizeBookmark` | 4 | planned |  |
| `bookmarks.preserveOfflineCopy` | 1a | planned | always refused (`BAD_REQUEST`) |
| `bookmarks.preserveVideo` | 1a | planned | always refused (`BAD_REQUEST`) |
| `tags.list` | 1a | planned |  |
| `tags.get` | 1a | planned |  |
| `tags.create` | 1a | planned |  |
| `tags.update` | 1a | planned |  |
| `tags.delete` | 1a | planned |  |
| `lists.list` | 1a | planned |  |
| `lists.get` | 1a | planned |  |
| `lists.addToList` | 1a | planned |  |
| `lists.removeFromList` | 1a | planned |  |
| `lists.getListsOfBookmark` | 1a | planned |  |
| `lists.stats` | 1a | planned |  |
| `lists.delete` | 1a | planned |  |
| `lists.create` | 1a | planned | smart lists in 2 |
| `lists.edit` | 1a | planned | smart lists in 2 |
| `lists.getCollaborators` | 3 | planned | stub in 1a |
| `lists.getPendingInvitations` | 3 | planned | stub in 1a |
| `lists.addCollaborator` | 3 | planned |  |
| `lists.removeCollaborator` | 3 | planned |  |
| `lists.updateCollaboratorRole` | 3 | planned |  |
| `lists.acceptInvitation` | 3 | planned |  |
| `lists.declineInvitation` | 3 | planned |  |
| `lists.revokeInvitation` | 3 | planned |  |
| `lists.leaveList` | 3 | planned |  |
| `highlights.getForBookmark` | 2 | planned | stub in 1a |
| `highlights.getAll` | 2 | planned | stub in 1a |
| `highlights.create` | 2 | planned |  |
| `highlights.update` | 2 | planned |  |
| `highlights.delete` | 2 | planned |  |
| `prompts.list` | 4 | planned | stub in 1a |
| `prompts.create` | 4 | planned |  |
| `prompts.update` | 4 | planned |  |
| `prompts.delete` | 4 | planned |  |
| `subscriptions.getSubscriptionStatus` | 1a | planned | stub only |
| `subscriptions.getQuotaUsage` | 1a | planned | stub only |
| `subscriptions.syncWithRevenueCat` | 1a | planned | stub only |

REST paths the app calls: `GET /api/health` (done), `GET /api/version` (starter), `POST /api/assets` and
`GET /api/assets/:id` (1b).

## Findings from real devices

None yet: the first pass with the app ends phase 1a.

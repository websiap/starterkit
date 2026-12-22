# Keepit: compatibility with the Karakeep app

- App version checked: **1.17.0**. The list below was made from 1.16.0; the two releases were compared on GitHub
  (`310dd2e156` to `7e5d87b0fb`, 2026-12-22): nothing changed in what the app calls or in the shapes. In the app only
  version numbers and a keyboard library; on the server performance work and a removed procedure we never had.
- Reference: `karakeep-app/karakeep`, branch `main`, fetched 2026-12-05T19:16Z with `opensrc` (it keeps no Git history,
  so there is no commit id to name).

Every procedure the app calls, itself or through the `shared-react` hooks it imports. `bun scripts/keepit-compat.ts`
compares this list with a checkout of the reference; `src/features/keepit/compat.test.ts` checks that the rows marked
`done` are exactly the procedures our router has. Phases: [PLAN.md](PLAN.md). A stub answers an empty result of the right
shape (SPEC "Stubs"); mark a row `done` once the router answers it, a stub included, and keep the note.

| Procedure | Phase | Status | Note |
|---|---|---|---|
| `config.clientConfig` | 0 | done |  |
| `apiKeys.exchange` | 1a | done |  |
| `apiKeys.validate` | 1a | done |  |
| `apiKeys.revoke` | 1a | done |  |
| `users.whoami` | 0 | done |  |
| `users.settings` | 1a | done |  |
| `users.updateSettings` | 1a | done |  |
| `users.stats` | 1a | done |  |
| `users.deleteAccount` | 1b | done | not for admins |
| `bookmarks.createBookmark` | 1a | done | assets in 1b |
| `bookmarks.updateBookmark` | 1a | done |  |
| `bookmarks.deleteBookmark` | 1a | done |  |
| `bookmarks.getBookmark` | 1a | done |  |
| `bookmarks.getBookmarks` | 1a | done |  |
| `bookmarks.updateTags` | 1a | done |  |
| `bookmarks.searchBookmarks` | 1b | done | `fts` only until phase 4 |
| `bookmarks.recrawlBookmark` | 1b | done |  |
| `bookmarks.updateReadingProgress` | 2a | done |  |
| `bookmarks.getReadingProgress` | 2a | done |  |
| `bookmarks.summarizeBookmark` | 4 | planned |  |
| `bookmarks.preserveOfflineCopy` | 1a | done | always refused (`BAD_REQUEST`) |
| `bookmarks.preserveVideo` | 1a | done | always refused (`BAD_REQUEST`) |
| `tags.list` | 1a | done |  |
| `tags.get` | 1a | done |  |
| `tags.create` | 1a | done |  |
| `tags.update` | 1a | done |  |
| `tags.delete` | 1a | done |  |
| `lists.list` | 1a | done |  |
| `lists.get` | 1a | done |  |
| `lists.addToList` | 1a | done |  |
| `lists.removeFromList` | 1a | done |  |
| `lists.getListsOfBookmark` | 1a | done |  |
| `lists.stats` | 1a | done |  |
| `lists.delete` | 1a | done |  |
| `lists.create` | 1a | done | smart lists since 2a |
| `lists.edit` | 1a | done | smart lists since 2a |
| `lists.getCollaborators` | 3 | done | stub |
| `lists.getPendingInvitations` | 3 | done | stub |
| `lists.addCollaborator` | 3 | planned |  |
| `lists.removeCollaborator` | 3 | planned |  |
| `lists.updateCollaboratorRole` | 3 | planned |  |
| `lists.acceptInvitation` | 3 | planned |  |
| `lists.declineInvitation` | 3 | planned |  |
| `lists.revokeInvitation` | 3 | planned |  |
| `lists.leaveList` | 3 | planned |  |
| `highlights.getForBookmark` | 2a | done |  |
| `highlights.getAll` | 2a | done |  |
| `highlights.create` | 2a | done |  |
| `highlights.update` | 2a | done |  |
| `highlights.delete` | 2a | done |  |
| `prompts.list` | 4 | done | stub |
| `prompts.create` | 4 | planned |  |
| `prompts.update` | 4 | planned |  |
| `prompts.delete` | 4 | planned |  |
| `subscriptions.getSubscriptionStatus` | 1a | done | stub only |
| `subscriptions.getQuotaUsage` | 1a | done | stub only |
| `subscriptions.syncWithRevenueCat` | 1a | done | stub only |

REST paths the app calls: `GET /api/health` (done), `GET /api/version` (starter), `POST /api/assets` and
`GET /api/assets/:id` (done).

## Findings from real devices

- 2026-12-22, Android, phase 1a: the user went through the app and reported no errors. The installed app was 1.17.0. iPhone not tried.
- 2026-12-22, Android, app 1.17.0, phase 1b: an image, a PDF, links with title and picture, search, deleting a member
  account. The user reported no errors.
- 2026-12-22, Android, app 1.17.0, phase 2a: reader view, highlights, continue reading, a smart list. All worked. The
  app offers to continue only from 10 % to 99 % of the text, and not when the article is opened from a highlight (read in
  the 1.16.0 sources): at 1 % of a long page no offer appeared, at 27 % it did.

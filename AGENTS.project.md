# Mailbox project notes

Read in this order: [docs/mailbox/HANDOFF.md](docs/mailbox/HANDOFF.md), [docs/mailbox/SPEC.md](docs/mailbox/SPEC.md), [docs/mailbox/PLAN.md](docs/mailbox/PLAN.md).

- A receive-only mailbox on Cloudflare Email Routing, rebuilt from mailsiap (base) and mailnest (features). One domain per installation. **One shared inbox**: every signed-in user sees and organises all mail (read, starred, archived, trashed, and labels are shared); only the aliases are admin-only. One combined menu (`areas: 'combined'`).
- Plugins: `mailbox` (ingest through the `email` hook, mail, aliases, labels, live updates, trash purge alarm); `mailbox-telegram` (one chat; which messages and in what format is a rule's choice; called by the mailbox's handler through `waitUntil`; Bot API calls only in the Worker; its settings only on `/admin/telegram`); `mailbox-rules` (first matching rule decides, asked first in the mailbox's handler, on headers only, before the recipient is resolved).
- RPC methods start with `mailbox`, migrations with `mailbox_`. Alias writes check the caller's role in `server.ts` (`forbidden`, 403 for a member); everything else is open to every signed-in user. Mail, aliases, and labels belong to no account: never add a `user_id` back.
- Mail bodies are hostile: serve them only under the CSP in SPEC.md ("Reading mail safely"), never inline them in the SPA's own origin.
- R2 keys are `mail/<email_id>/...` (older mail keeps `<user_id>/<email_id>/...`; rows store the full key, so always find files through the row). Deleting an account deletes no mail or files.
- `/admin/settings` is served by the mailbox (the starter's form under the Email Routing banner), `replace` in `src/project/config.ts`.
- Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count: an account sees all mail, so only an admin adds people.
- UI wording: a message is "email" ("Email baru", "Semua email"), never "surat" (asked by the user, 2026-11-23).

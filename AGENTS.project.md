# Mailbox project notes

Read in this order: [docs/mailbox/HANDOFF.md](docs/mailbox/HANDOFF.md), [docs/mailbox/SPEC.md](docs/mailbox/SPEC.md), [docs/mailbox/PLAN.md](docs/mailbox/PLAN.md).

- A receive-only mailbox on Cloudflare Email Routing, rebuilt from mailsiap (base) and mailnest (features). One domain per installation. Several accounts; each owns its aliases and their mail. A member reads only their own; an admin reads and acts on every account's mail (read state stays the owner's).
- Plugins: `mailbox` (ingest through the `email` hook, mail, aliases, labels, live updates, trash purge alarm); later `mailbox-telegram` and `mailbox-rules`.
- RPC methods start with `mailbox`, migrations with `mailbox_`. Ownership is checked in `server.ts` from the caller's id and role; for a member, another account's record answers 404.
- Mail bodies are hostile: serve them only under the CSP in SPEC.md ("Reading mail safely"), never inline them in the SPA's own origin.
- R2 keys start with the user id (`<user_id>/<email_id>/...`), so `userDeleted` deletes by prefix.

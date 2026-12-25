# Handoff: UrunJawab

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Branch `usecase/urunjawab`, pushed to origin. Released as 0.1.0 (`urunjawab/v0.1.0`, 2026-12-24) in the installer catalog; the user installs it from websiap.
- Phases 0 to 9 of `PLAN.md` are done: the public site, the app's pages, moderation, settings, quota limits, and the install steps in `README.md`.
- Since 0.1.0, not released: "Sunting" on the question page opens a sheet (`EditSheet` in `site/forms.tsx`); `/tanya?sunting=<id>` stays as the page. The public header links admins to `/admin` and moderators to `/app/moderasi`.
- Checks: `bun run check`, `bun run test`, and `bun run init-project --check` pass.

## Next

1. The user's first install from websiap. Setup steps: `README.md`, "UrunJawab".
2. After it, check by hand what tests cannot: a real Google login by a new member, and Turnstile with the site's own keys (Cloudflare's test keys worked locally, 2026-12-24).
3. Fixes from that install go into 0.1.1; tag only when asked.

## What exists

- One plugin, `src/features/urunjawab/`. In the Durable Object: `posts.ts`, `reactions.ts`, `moderation.ts`, `queries.ts`, `profiles.ts`, `notifications.ts`, `viewer.ts` (rights), `cache.ts`, `rate.ts`. The public site: `site/` and `routes/public/`. The app: `app/`, `admin/`, `client.ts`.
- `home`, `notes`, and `mcp` of the starter are disabled in `src/project/config.ts`.
- Prototypes of every screen: `docs/urunjawab/prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#`. Demo data: `bun scripts/seed-urunjawab-demo.ts http://localhost:<port>` with `SEED_USER` and `SEED_PASSWORD`; it makes members `budi`, `sari`, `agus`, `rina` (moderator), and `dewi` (not yet approved) with one password, in the script.
- `setStatus` in `posts.ts` is the only writer of a post's status; counts, points, and the search row follow from it. `expectCountsRight` in `test-helpers.ts` recounts them.
- Visitors get public pages from a 30-second cache in the Worker; a signed-in person sees their own write at once.
- A new query on a public page gets a line in `rows.test.ts`.
- On a busy computer, `bunx vitest run --maxWorkers=2` avoids timeouts.
- Apache Answer's source, for behaviour only: `opensrc path apache/answer`.

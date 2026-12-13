# PintasLink handoff

Updated 2026-12-13.

## Where the work stands

- A personal tool for the owner, not a product for others.
- Documents only; no feature code. Read [SPEC.md](SPEC.md), then [PLAN.md](PLAN.md).
- Branch `usecase/pintaslink`, worktree `../websiap-starterkit-pintaslink`, made from `origin/main` at `55b7076ad`. Named with `init-project` (Worker `pintaslink`, class `PintaslinkDb`).
- Committed locally, not pushed: the names (`wrangler.jsonc`, `package.json`, `src/durable-objects.ts`, `src/project/config.ts`), `AGENTS.project.md`, and this folder.

## Next

1. Confirm with the user that a deleted code is never reused (SPEC 12).
2. Start Phase 1 with `contract.ts` and its tests.

## Good to know

- `routes/public/[code].tsx` must call `next()` for anything that is not a live link. Plugin routes are registered before `/login`, `/app` and `/admin`.
- Leave `home` enabled until the plugin serves `/`, `/app` and `/admin`.
- The probe that proved routing and write cost was temporary and is removed; Phases 1 and 3 turn it into real tests.
- `index.tsx` reads `publicSettings` for every page, so a redirect costs three Durable Object requests. Avoiding that needs a change on `main`; not planned.
- Reuse (copy the approach, never import across branches): `usecase/ulaslink` `routes/public/q/[code].tsx` (redirect and record), `usecase/qris-bridge` `src/features/gb/qr-png.ts` (PNG), `usecase/shopkit` `src/features/shopkit/expiry.ts` (scheduling the alarm), `usecase/cms` `entries/contract.ts` (reserved words).
- Domains `pintaslink.com` and `pintaslink.id` were unregistered in RDAP on 2026-12-13. Not bought. A shorter domain may suit short links better; the owner decides before any QR is printed.
- No `.dev.vars`, local database or dev server here yet: `bun run dev` creates the first two, then make the admin account on `/setup`.

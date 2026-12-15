# Flexible app grouping (tags) plan

**Status:** Implemented and verified (`bun run check`, `bun run test`, `bun run init-project --check`, `bun run build`). Browser visual check pending. [Spec](./SPEC.md) · [Handoff](../HANDOFF.md)

## 0. Setup

- [x] Spec approved by user (`docs/installer/tags/SPEC.md`).
- [x] Confirmed no starter files need modification (`src/features/installer/` and `scripts/demo.ts` only).

## 1. Data model, caching, and contract

Plugin: `src/features/installer/` (`plugin.ts`, `contract.ts`, `icons.ts`, `server.ts`, `releases.ts`).

- [x] Add `'tag'` Lucide icon to `icons.ts` (`APP_ICONS` and `DEFAULT_TAG_ICON`).
- [x] Add `Tag`, `PublicTag`, `AdminTag`, `TagInput`, `TagUpdateInput`, `TAG_LIMITS`, `TAG_SLUG`, `slugifyTag`, `parseTagInput`, `parseTagUpdateInput` to `contract.ts`; replace `category` with `tags: string[]` on `AppSettings`, `AppInput`, `Offer`, and add `tags: PublicTag[]` to `Catalog`.
- [x] Add `installer_0007_tags` migration in `plugin.ts` (tables, indexes, seed 5 legacy categories as `pinned = 1`, migrate existing `installer_apps.category` rows).
- [x] Implement tag CRUD, `saveApp` tag replacement/validation, `WeakMap<SqlStorage, ...>` cache + synchronous invalidation on writes, and `installerCatalogState` / `installerListTags` / `installerCreateTag` / `installerUpdateTag` / `installerDeleteTag` RPCs.
- [x] Update `releases.ts` (`offerOf`, `catalog`) to attach `tags` and return `{ releases, tags }`.

Exit: Typecheck passes; DO RPCs manage tags and cache consistently.
Tests: `TC-01`, `TC-03`, `TC-04`, `TC-05`.

## 2. API routes, public landing, member catalog, and admin UI

Plugin: `src/features/installer/` (`routes/`, `landing/`, `app/`, `admin/`, `client.ts`) and `scripts/demo.ts`.

- [x] Add `/api/admin/tags` (`GET`, `POST`) and `/api/admin/tags/[slug]` (`PUT`, `DELETE`).
- [x] Update `PUT /api/admin/releases/[usecase]`, `GET /api/admin/releases`, `GET /api/releases`, and `GET /` (`routes/public/index.tsx`).
- [x] Update `landing/Landing.tsx` and `landing/landing.css` to render pinned filter chips (`/?tag=<slug>#aplikasi`), active unpinned filter chip, and clickable tag pills on app cards.
- [x] Update `app/Catalog.tsx` and `app/AppIcon.tsx` to filter by pinned/unpinned tags, render tag badges, allow clicking tags in detail drawer, and include tags in search.
- [x] Update `admin/Releases.tsx` to pick existing tags or queue/create new tags inline; create `admin/Tags.tsx` + `routes/admin/tag.tsx` + nav item in `client.ts`.
- [x] Update `scripts/demo.ts` to use `tags`.

Exit: All screens render and function without errors at desktop and 360px widths.
Tests: `TC-02`, `TC-06`, `TC-07`.

## 3. Verification and handoff

- [x] Update `src/features/installer/releases.test.ts` and `src/features/installer/pages.test.ts` to cover `TC-01` through `TC-07`.
- [x] Run `bun run check`, `bun run test`, and `bun run init-project --check`.
- [x] Tick completed steps, update `docs/installer/HANDOFF.md`.

## Progress log

- 2026-12-16: Created `docs/installer/tags/SPEC.md` and `docs/installer/tags/PLAN.md` after user approval.
- 2026-12-16: Implemented `installer_0007_tags`, tag CRUD + `WeakMap` cache, landing/catalog/admin UI, and updated `scripts/demo.ts`, `releases.test.ts`, and `pages.test.ts`. Verified with `bun run check`, `bun run init-project --check`, and `bun run test` (66/66 test files, 655 passed, 1 skipped).

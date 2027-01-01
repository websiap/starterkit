# Shared UI Components — Handoff

Stage 1 (`feat/ui-forms`) and stage 2 (`feat/ui-tables`) of improving the shared UI components in `src/ui/` are complete.

## Stage 2 — What is done

1. **`DataTable` opt-in mobile cards & 360 px empty/error fix** (`src/ui/data-table/DataTable.tsx`):
   - Added optional `mobileCards?: boolean | ((row: T, context: { actions?: ReactNode }) => ReactNode)` prop (defaults to `false`, leaving existing project tables unchanged).
   - Uses `matchMedia('(max-width: 639px)')` via `useSyncExternalStore` so mobile cards and the desktop `<table>` never mount at the same time (no duplicate IDs, focus stops, or `cell()` calls).
   - Default card layout uses the first non-select, non-hidden column as the title, remaining columns as `<dl>` label/value pairs (wrapping long badges inside cards), and `actions(row)` top-right. A leading `select` column stays beside the title and its header (`select-all` checkbox) renders in a compact bar above the card list.
   - `Column<T>` gained optional `cardLabel?: string` and `cardHidden?: boolean`.
   - When `mobileCards` is active below `sm` and sortable columns exist, a compact sort bar (`NativeSelect` with `useId()` and a single `<label className="sr-only">` + ascending/descending toggle button) renders in the toolbar; when the active sort key is not in `sortableColumns`, it shows a disabled placeholder and disables the direction button instead of claiming the first column is active.
   - Cards render inside `<ul role="list">` for screen reader semantics.
   - For **all** tables (even without `mobileCards`), plain `empty` and filtered empty text now render outside the `overflow-x-auto` table container (with `break-words`) so messages never clip or scroll off-screen at 360 px. Error alert descriptions also wrap with `min-w-0 break-words`.
   - Enabled `mobileCards` in starter `Users.tsx` and `NoteList.tsx`.

2. **`NativeSelect`** (`src/ui/components/native-select.tsx`):
   - Styled native `<select>` matching `Input`: `h-[var(--control-h,2.25rem)]` (44 px on touch screens with `2.25rem` fallback for standalone stylesheets), `text-base md:text-sm` (16 px on phones to prevent iOS zoom), chevron icon, `aria-invalid`, `disabled`, and dark-mode readable `<option>` / `<optgroup>` colors.
   - Forwards `id` and `aria-*` props directly to `<select>` so it works inside `<Field>`. `wrapperClassName` sizes the outer wrapper so the chevron stays anchored to the right edge.
   - Adopted in `src/features/notes/app/NoteEditor.tsx` and in `DataTable`'s mobile sort control.

3. **`FileUpload`** (`src/ui/FileUpload.tsx`):
   - Controlled file/image picker (`file`, `onChange`) with browse button (`tabIndex={-1}` so there is a single tab stop on the `peer sr-only` input with a `peer-focus-visible` ring on the drop zone), drag-and-drop zone, image preview (object URLs automatically revoked on change and unmount), file name/size display, replace and remove buttons (focus moves back to the input after `Hapus`), client-side `accept` (MIME/wildcard/extension) and `maxSize` checks with clear Indonesian messages, optional `capture` hint for phone camera/gallery, and `busy`/`progress` indicators.
   - Does not upload by itself, know any routes, or submit via native form `name`: the caller sends the `File`. `required` sets `aria-required` (never native `required` on the hidden input); callers validate and pass a visible message through `error`.
   - Adopted in `src/features/brand/admin/Brand.tsx` for logo, dark-mode logo, and icon cards.

4. **`StatusBadge` & `info` tone** (`src/ui/StatusBadge.tsx`, `src/ui/components/badge.tsx`, `src/ui/style.css`, `templates/project/docs/prototypes/assets/theme.js`):
   - Typed `StatusMap<T>` (`Record<T, StatusMeta>`) ensures missing statuses or unknown keys are compile-time TypeScript errors. Always renders text alongside colour (`showIcon` optional). At runtime, an unknown status falls back to a neutral badge showing the raw status text instead of throwing.
   - Tones: `success`, `warning`, `destructive`, `neutral`, `info`.
   - Added `--info` / `--info-foreground` tokens (light `#1d568a`, dark `#7cc4fa`; >= 5.1:1 on `/15` and `/25` tinted surfaces in both themes) and `Badge` `info` variant.
   - Adopted in starter `Users.tsx` (active/inactive) and `NoteList.tsx` (draft/published).

5. **404 active nav highlight fix** (`src/ui/pages.ts`, `src/ui/Shell.tsx`):
   - Marked the area catch-all route (`/${area}/*`) in `pageRoutes` with `handle: { notFound: true }`.
   - Added pure helpers `isNotFoundRoute()` and `currentNavItem()`.
   - On 404 pages under `/app` or `/admin`, no entry is highlighted or given `aria-current="page"` in the sidebar, phone bottom bar (`MobileNav`), or breadcrumb. Real subpages keep highlighting their parent.

6. **Backup table at 360 px** (`src/features/backup/admin/Backup.tsx`): moved the `Di file backup` badge under the wrapped table name below `sm`, hid the third column header/cell below `sm`, and added `shrink-0` to the details chevron so long table names wrap with no sideways scroll while desktop stays unchanged.

## Stage 1 — Summary

- Control border `--input` contrast >= 3:1; `success`/`warning` badge light-mode contrast >= 4.5:1; `--control-h` touch sizing (`2.25rem` default, `2.75rem` on `pointer: coarse`); coarse hit-area rules inside `@layer components`.
- `DataTable` `emptyState` prop, `Field` & `FieldError`, `Button` `loading` prop, `CopyButton`.
- Kept `templates/project/docs/prototypes/assets/theme.js` in sync with `src/ui/style.css`.

## How projects opt in

- **Mobile table cards**: add `mobileCards` (or `mobileCards={(row, { actions }) => ...}`) to `<DataTable>`. Optionally set `cardLabel` or `cardHidden` on columns.
- **Native select**: replace custom styled `<select>` elements with `<NativeSelect>` from `@/ui/components/native-select`. Use `wrapperClassName` for width classes like `sm:w-72`.
- **File upload**: import `<FileUpload>` from `@/ui/FileUpload`, manage `file` state and upload yourself, and pass `busy`, `progress`, or `error` back.
- **Status badge**: define `const MAP: StatusMap<MyStatus> = { ... }` and render `<StatusBadge status={value} map={MAP} />`.

## What is good to know

- `tests/templates.test.ts` requires `templates/project/docs/prototypes/assets/theme.js` to mirror `:root`, `.dark`, and `@theme inline` tokens from `src/ui/style.css`.
- `tests/locale.test.ts` requires every `t()` key to exist in `src/locale/ms-MY.ts` and flags unused keys.
- Classes that reference variables from `src/ui/style.css` keep explicit fallbacks (e.g. `h-[var(--control-h,2.25rem)]`) so standalone stylesheets that scan `src/ui/components` (such as `origin/usecase/infaqlink`) stay valid.

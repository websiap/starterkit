# Shared UI Forms & Controls — Handoff

Stage 1 of improving the shared UI components in `src/ui/` is complete on branch `feat/ui-forms`.

## What is done

### Part A — Existing controls and tokens
1. **Control border contrast (`>= 3:1`)**:
   - `src/ui/style.css` and `templates/project/docs/prototypes/assets/theme.js`:
     - Light `--input`: `#d4ddce` → `#7e9181` (3.36:1 on `--card` `#ffffff`, 3.23:1 on `--background` `#fafbf9`, 3.05:1 on `--muted` `#f2f5ef`).
     - Dark `--input`: `#38433b` → `#5f7165` (3.24:1 on `--card` `#1a1e1b`, 3.53:1 on `--background` `#121513`, 3.00:1 on `--muted` `#1f2521`).
     - Decorative `--border` unchanged (`#e0e6dc` light, `#2c352f` dark).
   - Updated `dark:bg-input/30` → `dark:bg-input/15` (and `dark:hover:bg-input/50` → `dark:hover:bg-input/25`) in `button.tsx`, `input.tsx`, `textarea.tsx`, `select.tsx`, `checkbox.tsx`, `Combobox.tsx`, and `NumberInput.tsx` so dark control fills stay close to their previous shade.
   - `switch.tsx`: unchecked track uses a light/recessed track with a `border-input` border (`>= 3.2:1` on card and background in both themes) and a visible `bg-muted-foreground` knob (`4.55–5.01:1` light, `5.91–6.96:1` dark); checked state is unchanged.
2. **Badge `success` and `warning` light-mode contrast (`>= 4.5:1`)**:
   - Light `--success`: `#18794e` → `#146641` (5.55:1 on `/15` card, 5.38:1 on `/15` bg, 4.72:1 on `/25` hover card).
   - Light `--warning`: `#a35a00` → `#8a4a00` (5.46:1 on `/15` card, 5.25:1 on `/15` bg, 4.64:1 on `/25` hover card).
   - Dark tokens unchanged (already > 6.6:1).
3. **Touch sizing (`pointer: coarse` only)**:
   - Added `--control-h` (`2.25rem` default, `2.75rem` inside `@media (pointer: coarse)`).
   - Applied `h-[var(--control-h,2.25rem)]` / `size-[var(--control-h,2.25rem)]` (with a `2.25rem` fallback for standalone stylesheets that scan `src/ui/components` without importing `src/ui/style.css`, such as `origin/usecase/infaqlink`'s `infaq.css`) to default `Button`, icon `Button`, `Input`, default `SelectTrigger`, `Combobox`, `NumberInput`, and `NoteEditor`'s native `<select>`.
   - Because `tailwind-merge` resolves `h-*`/`size-*` against `h-[var(--control-h,2.25rem)]`/`size-[var(--control-h,2.25rem)]`, explicit caller heights always win.
   - Coarse-pointer hit-area rules live inside `@layer components` (verified before `@layer utilities` in the built CSS) so Tailwind utilities (`sticky`, `sm:absolute`, `after:*`) always win. `table-head` buttons cap vertical `::after` inset at `-0.25rem` to avoid vertical scroll overflow inside `overflow-x-auto` table containers, and `xs`/`icon-xs` horizontal inset is `-0.125rem` to avoid overlapping `gap-1` neighbors.
4. **`DataTable` richer empty state**:
   - Added optional `emptyState?: ReactNode` prop to `src/ui/data-table/DataTable.tsx`. When unfiltered and empty, `emptyState` replaces the table box (avoiding a double border around `EmptyState`). Existing `empty?: string` prop stays unchanged.

### Part B — New components and adoption
1. **`src/ui/Field.tsx`** (`Field`, `FieldError`, `type FieldControlProps`):
   - Connects label, control, hint, and error with matching `id`, `aria-describedby` (merging any existing IDs on the control), `aria-invalid`, and `aria-required`.
   - Supports direct control elements (`Input`, `Textarea`, `NumberInput`, `PasswordInput`, `Combobox`, native `<select>`), render functions `(props) => ReactNode` (for Radix `SelectTrigger`), and `group` mode (`<fieldset><legend>` for radio/checkbox groups).
   - Marks `required` and `optional`; announces errors with `role="alert"`.
   - `Combobox.tsx` now forwards `aria-describedby`, `aria-invalid`, and `aria-required` to its trigger button.
2. **`Button` `loading` prop** (`src/ui/components/button.tsx`):
   - Renders identically without `loading` (including `asChild`).
   - While `loading`: sets `aria-busy="true"`, `data-loading="true"`, disables and prevents clicks, preserves button width (including buttons with leading/trailing SVGs), and centers a `Loader2` spinner with `motion-reduce:animate-none`.
   - Wired into `ConfirmDialog`, `FormSheet`, `FormPage`, `PasteImport`, `FormDialog` (`UserDialogs.tsx`), and `NoteEditor.tsx`. `FormDialog` keeps `busyLabel?: string` optional for backward compatibility.
3. **`src/ui/CopyButton.tsx`** (`CopyButton`, `clipboardErrorMessage`):
   - Copies text (or lazy async getter), displays `Tersalin` briefly with a `Check` icon, announces status via a polite `role="status"` live region (plus optional toast), and gives actionable guidance when clipboard access fails (non-HTTPS vs denied permission).
   - Never disables itself while copying so keyboard focus stays on the button: plain string copies have no loading state, and async getters guard against repeat clicks with a ref and set `aria-busy`/`data-loading` while fetching.
   - Reused in `src/features/mcp/app/CopyText.tsx` and `src/features/mcp/admin/McpGuide.tsx`.
4. **Starter adoption & docs/tests**:
   - `NoteEditor.tsx` uses `Field`, `--control-h` on its native `<select>`, and `Button loading`.
   - `NoteList.tsx` and `Users.tsx` pass `emptyState` reusing `EmptyState` from `src/ui/page.tsx`.
   - Added Malaysian Malay translations in `src/locale/ms-MY.ts` (and removed two unused clipboard keys replaced by `CopyButton`).
   - Added `tests/ui-forms.test.ts` covering WCAG contrast thresholds, touch tokens, `Field`/`FieldError`, `Button` loading and `asChild`, and `CopyButton`.
   - Documented the new components in `README.md`.

## Next (Stage 2)

Out of scope for stage 1:
- Responsive tables rendered as cards on narrow phone screens.
- Shared native `<select>` wrapper component.
- Shared file upload component.
- Standardized status badge helpers/variants.

## What is good to know

- `tests/templates.test.ts` enforces that `templates/project/docs/prototypes/assets/theme.js` mirrors `:root`, `.dark`, and `@theme inline` declarations from `src/ui/style.css`; keep both updated together.
- `tests/locale.test.ts` requires every `t()` key to exist in `src/locale/ms-MY.ts` and flags unused keys and bare Indonesian strings in `src/`.
- `origin/usecase/absensi` overrides `--input` in its own `src/project/theme.css` (expected; project overrides win).
- Existing minor UI quirks noticed during visual checks (not changed in stage 1):
  - In `shopkit` orders and `bimbel` siswa at 360px, long plain-text `empty` messages inside `DataTable` scroll horizontally inside the table wrapper (adopting `emptyState` in those projects fixes it).
  - In `starter` `/admin/users`, the `Cari nama, email, atau username…` placeholder slightly clips inside `sm:w-64`.
  - In `bimbel` 360px bottom navigation bar, `Kehadiran ...` truncates slightly.
- Public SSR pages use `src/style.css` (plain CSS, not Tailwind tokens) and are unaffected by these changes.

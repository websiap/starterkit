# Settings Spec

Status: implemented 2026-11-09 on `main`. Steps and build log: [PLAN.md](./PLAN.md).

An admin-editable settings system for the starter. Features declare settings in code, the database stores only values, and `/admin/settings` renders the form from the declarations. Downstream projects (`usecase/*`) add settings by adding files, never by editing starter files.

## Goals

- One place per feature to declare a setting: key, label, section, input type, options, default, validation.
- Typed reads on the server (`getSetting(sql, 'auth.publicSignup')` returns `boolean`).
- A generic admin form, with no per-setting UI code.
- Secrets (AI API keys and similar) that only the backend can read.
- Merge-friendly: a downstream project adds `features/<name>/settings.ts` and optionally `src/project/settings.overrides.ts`. It edits no starter file.

## Non-goals (v1)

- Per-user preferences.
- Options loaded from the database (dynamic selects).
- Change history or audit log beyond `updated_at` / `updated_by`.
- Optimistic concurrency. Last write wins.
- Automatic key renames. A renamed key is a new key; the old value becomes an orphan.
- `SETTINGS_KEY` rotation.
- A general extension system for `db.ts` RPC, migrations, and nav. That gets its own design session; settings is its first example.
- Input types beyond the list below (`color`, `date`, `json` come when needed).

## Declarations (code)

### Location and discovery

- Each feature declares its settings and sections in `src/features/<name>/settings.ts`.
- `src/features/settings/registry.ts` collects every such file with `import.meta.glob('/src/features/*/settings.ts', { eager: true })`. No central list to edit.
- Declaration files are **pure**: no React, Hono, database, or `cloudflare:*` imports. The client bundle (form rendering, client-side validation) and the Durable Object (server validation, reads) both import them.
- The registry is a module-level constant built once at import.

### Keys and sections

- Key format: `<feature>.<name>`, camelCase name (`auth.publicSignup`, `site.title`, `ai.openaiKey`). Validated by the registry: `/^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/`.
- Duplicate keys or duplicate section ids across files: the registry throws at import. A test imports the registry, so CI catches it.
- A setting refers to a section by id. An unknown section id throws. Sections are registered from all files first, so a project file may add a setting to a section declared in another file.
- Section ids match `/^[a-z][a-z0-9-]*$/`.
- The registry also throws for: a `secret` with `public: true` or a `default` (even if the type system was bypassed), and any non-secret `default` that fails the setting's own validation.
- Section: `{ id, title, description?, order }`. `order` is a number. The form sorts sections by `order`, then by id. Starter sections use multiples of 100 so downstream sections can sit in between.
- Settings within a section render in declaration order.

### Declaration shape (sketch)

```ts
// src/features/auth/settings.ts
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'auth', title: 'Akun & Login', order: 100 }],
  settings: {
    'auth.publicSignup': {
      section: 'auth',
      type: 'boolean',
      label: 'Pendaftaran publik',
      description: 'Izinkan siapa saja membuat akun member.',
      default: false,
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
```

`defineSettings` only exists for type inference. The `declare module` block (module augmentation) adds this file's keys to the global `SettingValues` interface (key → value type), so `getSetting` knows each key's value type even though the files are found with a glob. Verified with `tsc`: a wrong value type, an unknown key, a public secret, and a `select` without `options` are all type errors.

### Common fields

| Field | Required | Meaning |
|---|---|---|
| `section` | yes | Section id |
| `type` | yes | One of the types below |
| `label` | yes | UI label in the app's language (the starter's: `t('...')`, `src/locale/index.ts`) |
| `description` | no | Help text under the input |
| `default` | yes, except `secret` | Value used while no valid row exists |
| `public` | no, default `false` | Readable without login. Not allowed on `secret` (type error) |
| `hidden` | no, default `false` | Not shown in the form. Still readable by the server, with its stored value (unlike one a project hides through an override) |
| `validate` | no | `(value) => string \| null`. Extra rule after the built-in checks. Returns an error message in the app's language or `null` |

### Types and built-in validation

| Type | Value | Type-specific fields | Built-in checks |
|---|---|---|---|
| `text` | `string` | `required?`, `maxLength?` (default 200), `pattern?` | trimmed; required → non-empty; length; pattern |
| `textarea` | `string` | `required?`, `maxLength?` (default 10,000) | trimmed; required; length |
| `number` | `number` | `min?`, `max?`, `step?`, `integer?` | finite; range; integer |
| `boolean` | `boolean` | – | is boolean |
| `select` | `string` | `options: { value, label }[]` | value is one of the options |
| `multiselect` | `string[]` | `options`, `min?`, `max?` | every value is an option, no duplicates, count range |
| `time` | `string` `HH:MM` | `min?`, `max?` | 24-hour format, range |
| `secret` | `string` | `env?`, `maxLength?` (default 4,096) | non-empty, length |

Validation lives in `src/features/settings/contract.ts` (pure, shared by client and server). The server always validates again. The client copy is only for immediate feedback.

### Downstream overrides

- Optional file `src/project/settings.overrides.ts`, loaded with `import.meta.glob('/src/project/settings.overrides.ts', { eager: true })` (empty when absent; the old place `src/settings.overrides.ts` is refused). The starter never ships this file, so merges never conflict on it.
- Its default export maps existing keys to partial overrides of `default`, `label`, `description`, `hidden` only. The type forbids other fields.
- An override for an unknown key throws at import, as does an override of any field other than the four above, or of the `default` of a secret. An overridden `default` must pass the setting's own validation; otherwise the registry throws.
- `hidden: true` in an override fixes the setting at its default (`Registry.fixed`): `stateOf` and `getSecret` ignore a stored row. Settings hidden by their own declaration and those of a disabled plugin still read the stored row.

## Storage

Migration `0004_settings`:

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 3 AND 100),
  value TEXT NOT NULL,            -- JSON; for secrets a JSON string holding the ciphertext
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
```

- One row per key that has been saved. A missing row means "use the default". Adding a setting needs no migration and no seed.
- Reading a key: no row → default. Row present but not a registered key → ignored (orphan, never deleted automatically). Row present but invalid under the current declaration (option removed, range changed) → default.
- Reset to default = delete the row.

## Server API (inside the Durable Object)

Reads live in `src/features/settings/read.ts`, because `register` (in `features/auth/server.ts`) needs them and `settings/server.ts` imports the admin check from auth. `server.ts` re-exports the three read functions. Every function takes the registry as an optional last parameter (default: the real one) so tests can pass a fake.

`src/features/settings/read.ts`:

- `getSetting(sql, key)` → typed value (the type comes from `SettingValues`). Reads SQLite directly. No cache; the database runs in the same process. `readSetting(sql, registry, key)` is the untyped core. Both throw for an unregistered key and for a secret.
- `publicSettings(sql)` → `{ [key]: value }` for `public: true` settings only (hidden ones included, secrets never).

`src/features/settings/server.ts`:

- `getSecret(storage, env, key)` → `Promise<string | null>`. Env value wins when the declaration has `env` and that env var is non-empty. Otherwise decrypts the stored value. Server-only; never returned by any route.
- `adminSettings(storage, env, token)` → every non-hidden setting with its current value, `isDefault`, `updated_at`, `updated_by` username. Secrets appear as the secret shape described under Secrets, never with a value.
- `saveSettings(storage, env, token, sectionId, changes, registry?, password?)` where `changes` is `{ [key]: value | null }` (`null` = reset to default; for a secret, `null` = delete). The admin check happens inside, from the session token.
  - Errors: `401`/`403` (not an admin), `404` (unknown section), `400` (`changes` is not an object), `422` with `{ errors: { [key]: message } }`.
  - Turning `auth.confirmAdminChanges` off also needs `password`, the acting admin's own: `400` when missing or wrong, `403` for an admin without one, `429` after five wrong ones in a session.
  - Every key must be registered, belong to `sectionId`, not be hidden, and (for env-locked secrets) not be locked. An unknown, hidden, or wrong-section key all get the same message, so hidden keys are not revealed.
  - Validate everything first (and encrypt secrets). On any error write nothing.
  - Otherwise check the admin again and write all rows in one `transactionSync`, set `updated_at` and `updated_by`. Saving a value equal to the default still writes a row.
  - Concurrent saves: last write wins.

Settings live in the SQLite of the `Db` object only. A project's other Durable Object classes have their own storage and cannot read the table; they call an RPC method on `Db` that reads the values (and decrypts a secret) and returns them. Do that at the point of use, not once at startup, so a change applies to the next operation.

`Db` gets thin RPC methods: `adminSettings(token)`, `saveSettings(token, sectionId, changes, password?)`, `publicSettings()`. Admin methods check the admin role like the other admin operations.

Worker code outside the Durable Object reads public settings through the `publicSettings()` RPC: see "Public settings in pages".

## Secrets

- Encrypted at the application level on top of Durable Object storage encryption.
- Algorithm: AES-256-GCM through WebCrypto. Key: Worker secret `SETTINGS_KEY`, 64 hex characters (32 bytes), imported as a raw key.
- Stored value: JSON string `"v1:<iv base64>:<ciphertext base64>"`, with a 12-byte random IV per write. The setting key is the additional authenticated data, so a ciphertext copied onto another key fails to decrypt.
- Missing or malformed `SETTINGS_KEY` (anything other than 64 hex characters) fails closed:
  - `getSecret` throws when a saved value has to be decrypted. With nothing saved it returns `null`, and an environment value still works.
  - Saving a new secret value answers `422` with an error on that key ("SETTINGS_KEY belum diatur di server"), not a 500, and the whole request saves nothing. Deleting a secret needs no key and still works.
  - The admin listing marks every non-env secret `unavailable: true` so the form can warn before anyone tries.
  - Non-secret settings keep working.
- Decryption failure (wrong key): `getSecret` returns `null` and logs once. The admin form shows the secret as "not configured" so the admin can enter it again.
- Losing `SETTINGS_KEY` is recoverable: re-enter the secrets in Admin → Settings. No backup is required, unlike `AUTH_PEPPER`.
- Env lock: when a declaration has `env: 'OPENAI_API_KEY'` and that env var is set (non-empty), the env value wins, the form shows "Diatur lewat environment" and disables the input, and any save to that key (a new value or a delete) is rejected with `422`. An empty variable counts as not set.
- Admin listing shape for a secret: `{ secret: true, configured, source: 'env' | 'db' | null, updated_at, updated_by, unavailable }`. `configured` is true for `db` only when the saved value decrypts with the current key.
- `saveSettings` encrypts before its write transaction (WebCrypto is async) and checks the admin again inside it.

## HTTP routes

| Route | Access | Purpose |
|---|---|---|
| `GET /api/admin/settings` | admin (by folder) | Current values and metadata only (output of `listSettingsForAdmin`) |
| `PUT /api/admin/settings/:section` | admin | Body `{ changes, current_password? }`. `200` with fresh values, or `422` with `{ errors }` |
| `GET /api/auth/settings` | public (under `/api/auth`) | Public settings only |

The admin bundle imports the declarations (registry plus overrides) directly, so the API never sends field definitions. Client and server are built from the same commit, so they always agree.

## Admin UI

- Route `/admin/settings`, nav item "Pengaturan" in `src/admin.tsx`.
- One card per section, sorted by `order`. Title, description, fields in declaration order.
- One **Simpan** button per card. It sends only the fields that changed in that card. Disabled while there are no changes.
- Errors from the server appear under their fields. Nothing in the card is saved when any field fails.
- Each field that is not at its default shows "Reset ke default". Resetting is a change that needs Simpan.
- Field rendering: `text` → input, `textarea` → textarea, `number` → number input, `boolean` → switch, `select` → select, `multiselect` → checkbox group, `time` → time input.
- `secret`: shows "Tersimpan · diubah <date>" or "Belum diatur", with **Ganti** (reveals an empty password input) and **Hapus**. An empty input means no change. Env-locked secrets show "Diatur lewat environment" with no actions.
- Hidden settings do not render. A section with no visible setting is not shown.
- Footer of each field: "Diubah <date> oleh <username>" when a row exists and the field has no unsaved edit.
- Each card also has **Batalkan** (discard the card's unsaved edits), shown only while there are some.
- The client validates each edit with `validateSetting` and shows the message under the field. **Simpan** stays disabled while any edit is invalid. A message from the server stays until that field is edited.
- An unsaved edit in any card makes leaving the page ask once for confirmation (`useUnsaved`).
- A secret whose `SETTINGS_KEY` is unusable shows an alert instead of an input.
- After a save, public values update the open page at once (the sidebar name and the tab title follow `site.title` without a reload).

## Moving constants out of `app.config.ts`

- `PUBLIC_SIGNUP` becomes the setting `auth.publicSignup` (`boolean`, default `false`, `public: true`, section `auth`).
  - `auth.register` reads it inside the Durable Object instead of receiving the constant.
  - The signup redirect in `src/index.tsx` reads it through `publicSettings()`.
  - The first-admin bootstrap ignores it, as today.
  - Remove `PUBLIC_SIGNUP` from `app.config.ts` and update SPEC/README references.
- `APP_NAME` stays in code. It derives the session cookie name, so changing it at runtime would log everyone out.
- New setting `site.title` (`text`, default `APP_NAME`, `required`, `maxLength` 80, `public: true`, section `site`) for the display name in the public layout header/footer, the home page heading, the page `<title>`, the sidebar of both SPAs, and the headings of the login and signup screens. Section `site` is order 0. It lives in `features/site/settings.ts`, a feature that has no other code.

## Public settings in pages

- One middleware in `src/index.tsx` loads `publicSettings()` once per page request (not for `/api/*`) into `c.get('publicSettings')`, unless the matched `routes/public/*.tsx` file exports `publicSettings = false` (standalone pages, feeds, redirects, or files that do not read `c.get('publicSettings')`). If such a route returns `c.notFound()`, `app.notFound` loads `publicSettings()` before running fallback routes and rendering the 404 page.
- Server-rendered pages read it through `siteTitle(c.get('publicSettings'))` (`features/site/title.ts`), which falls back to `APP_NAME`.
- SPA shells embed it as `<script id="public-settings" type="application/json">`, with every `<` escaped to `\u003c` so a value can never close the tag. `src/ui/site.ts` reads it once and exposes `getPublicSettings()`, `updatePublicSettings()` (called after an admin saves public values) and `useSiteTitle()`. So the login screen knows whether to show "Buat akun" without a request.

## Dev and deploy secrets

- `.dev.vars.example` is the single source for how each secret is produced. Each key has a comment block above it: the explanation lines, then directives.

  ```
  # Encrypts secret settings (API keys) in the database, 64 hex characters.
  # If it is lost, the saved secrets become unreadable: enter them again in Admin > Settings.
  # @generate hex32 ci
  # @min 64
  SETTINGS_KEY=
  ```

- `wrangler.jsonc`: `secrets.required` is `["AUTH_PEPPER", "SETTINGS_KEY"]`.
- Directive grammar (one block per key; a blank line ends the block):
  - `# @generate [generator] [ci]`: fill with a random value. The only generator is `hex32` (64 hex characters), also the default. `ci` marks a secret that is safe to generate without anyone seeing or backing up the value.
  - `# @prompt`: ask for the value in the terminal (dev only).
  - `# @min <n>`: the shortest value `deploy` accepts when one is supplied through the environment (default 1). It is separate from the generator because `AUTH_PEPPER` accepts 32 characters or more while a generated value has 64.
  - Any other `@word`, a malformed directive, or `@generate` together with `@prompt` is an error that names the line.
- One parser, `scripts/lib/dev-vars-template.ts` (TypeScript so `tsc` checks it and tests can import it; Bun runs it from the `.mjs` scripts), is used by `scripts/setup-dev-vars.mjs` and `scripts/deploy.mjs`.
- `scripts/deploy.mjs [--generate-missing]`:
  - No hard-coded `rules`. Generator, minimum length, and the explanation come from the template. A required secret with no template entry only has to be non-empty and is entered by hand.
  - Order for a missing secret: a value from the environment (checked against `@min`), then `--generate-missing` for a `ci` secret, then no terminal (fail), then the interactive generate question, then manual entry.
  - Interactive, answering yes: generate, store, and print the value once together with the template's explanation lines.
  - `--generate-missing`: generate missing `ci` secrets without asking, in a terminal or not, and **never print the value** (the explanation lines are printed). A missing secret without `ci` (`AUTH_PEPPER`) still fails without a terminal unless supplied through the environment. The failure message mentions the flag only for `ci` secrets.
  - An unknown option fails before anything runs.
- `AUTH_PEPPER` is `# @generate hex32` with `# @min 32` and no `ci`: losing it invalidates every password, so a person must see and store it.

## Testing

- Registry: duplicate key throws, duplicate section throws, unknown section throws, bad key format throws, override of unknown key throws, invalid overridden default throws.
- Validation per type, including `validate` hooks.
- Reads: missing row → default, orphan row ignored, invalid stored value → default.
- `saveSettings`: all-or-nothing on one invalid field, wrong section rejected, hidden key rejected, `null` resets, `updated_by` recorded.
- Secrets: round trip, ciphertext not equal to plaintext, AAD prevents moving a ciphertext to another key, missing `SETTINGS_KEY` fails closed, env lock wins and rejects saves.
- No leaks: `GET /api/admin/settings` and `GET /api/auth/settings` never contain a secret value (assert the plaintext does not appear in the response body). Public route contains only `public: true` keys.
- Access: admin routes reject members and anonymous users.
- `auth.publicSignup`: off → signup refused; on → member signup works.
- Template parser (`tests/dev-vars-template.test.ts`): directives, `ci` flag, `@min`, comment extraction, loud errors on mistakes, and the real `.dev.vars.example` (an entry for every `secrets.required`, expected flags and minimums, an explanation for each generated secret).

## Definition of done

- Spec items implemented on `main`; `check`, `test`, `build` green.
- `docs/starter/SPEC.md` and README updated (`PUBLIC_SIGNUP` removed, settings and `SETTINGS_KEY` documented, new-project checklist mentions `SETTINGS_KEY`).
- README section "Adding settings to a feature" with the declaration example and the overrides file.

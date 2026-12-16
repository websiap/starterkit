# 0004: The starter's language is chosen at build time, with the Indonesian text as the key

Date: 2026-12-16. Status: accepted. Plan: [docs/locale/PLAN.md](../locale/PLAN.md).

## Context

The starter's text was hardcoded Indonesian, and `docs/starter/SPEC.md` listed i18n as a non-goal: every project was for Indonesia. `websiap-nicostore` is a store in Malaysia whose admins read Malay. A project may not edit the starter's files (decision 0001), so it could not translate the login, users, settings, or backup pages itself.

## Decision

1. **One language per project, fixed at build time**: `locale` in `src/project/config.ts` (`id-ID` by default, or `ms-MY`). It covers the starter's screens, API errors, emails, date and number notation, `<html lang>`, and the web app manifest. No switcher and no language per user.
2. **The Indonesian text stays in the source and is the key**: `t('Simpan')`. With no translation the output is the key, so nothing changes for existing projects, and the source stays readable.
3. **The Malay catalog lives in the starter** (`src/locale/ms-MY.ts`), for every project in Malaysia.
4. **A Vite `define` carries the locale** (`__LOCALE__`, read from the project's config by `scripts/lib/project-config.ts`). It is a constant, so a build drops the catalog it does not use.
5. **`tests/locale.test.ts` guards it**, by reading the source: every key has a translation with the same placeholders, no translation is unused, every key is a literal, and no common Indonesian word appears in a string or between tags outside `t`. The last check is a word list, so it catches most forgotten texts, not all.
6. **Tests always run in `id-ID`**: the starter's tests run in every project and some assert on text.
7. **`address: 'kamu'` is an Indonesian choice.** `you(anda, kamu)` uses the first sentence as the key in any other language, and the catalog says "anda", the usual form in Malay software.
8. **Numbers follow the notation too**: Malay writes `1,234.56` where Indonesian writes `1.234,56`. `src/ui/number.ts` swaps the marks when it formats, parses, and regroups, so `1.5` typed in a Malay app is one and a half, and is still refused in an Indonesian one.

## Alternatives considered

- **An i18n library** (i18next, Paraglide, Lingui). They bring plural rules, language detection, or a compile step for what is one lookup here. Rejected.
- **Invented keys** (`users.delete.title`) with two catalogs. Every screen becomes harder to read and every existing text moves. Rejected.
- **A project translates through a filter.** Every Malaysian project would repeat the catalog, and nothing would notice a new starter text. Rejected.
- **Choosing the catalog at run time** from `PROJECT.locale`. Simpler (no `define`), but every browser would download a catalog its project never shows. Rejected.

## Consequences

- A change of the starter's text changes its key: the Malay entry is updated in the same commit, or the test fails.
- One Indonesian text has one translation everywhere. When two places need different Malay, the Indonesian has to differ, or `t` needs a context argument (not built).
- Changing `locale` takes a restart of `bun run dev`.
- Translated texts are whole sentences with placeholders; gluing pieces (`' Anda'`, `'mu'`) does not survive translation and was removed.
- The shadcn components' few English screen-reader labels ("Close", "Toggle Sidebar") stay English in both languages, as before.
- A third language is one more catalog, one more member of `Locale`, and its notation in `src/ui/number.ts`.

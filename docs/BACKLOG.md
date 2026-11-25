# Backlog

Starter work that a project asked for but nobody has started. Each item says who needs it and why, so it can be picked up without the original conversation. Move an item into a plan (`docs/<topic>/PLAN.md`) when work starts, and delete it here when it ships.

## Settings: a `color` setting type

- **Asked by:** `usecase/donations` (2026-11-23). Admins pick the public site's accent colour.
- **Today:** the project stores it as a `text` setting with `pattern: /^#[0-9a-f]{6}$/i`, so the settings page shows a plain text box where the admin types a hex code.
- **Want:** `type: 'color'` in `src/features/settings/define.ts`. The value is a validated `#rrggbb` string. The settings page shows a native colour picker (`<input type="color">`) beside the hex field. It may also show optional `swatches` (preset colours with labels).
- **Then:** the donations project switches its `donations.themeColor` to the new type and drops its own pattern.

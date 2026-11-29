# Installer handoff

- `Aplikasi saya` shows first-admin setup only when the app's public `/api/auth/me` confirms it is still needed. The installer probe reads only the setup flag without sending credentials. The kit page reads `SETUP_CODE` from the matching KV kit and opens the current `workers.dev` address with the code in the URL fragment. If the code is missing, the page points users to their downloaded kit.
- `bun run check` and `bun run test` passed (461 tests). The new tests use simulated upstream responses; the setup flow has not been tested against a real account. This change has not been pushed or deployed. The existing local `wrangler.jsonc` edit is unrelated.
- Next: add locked-out admin recovery to `main` with a separate, one-time credential and revoke old sessions on reset. Do not reuse `SETUP_CODE`. Once an app ships that support, add the reset action to the installer for supported deployments.

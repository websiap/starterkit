# Installer handoff

- In `Aplikasi saya`, cards keep Open and Upgrade visible. The ⋯ menu holds Domain, Recovery Kit, the conditional first-admin setup link, and Forget. Setup still uses the code from the matching KV recovery kit.
- Cards use the verified custom domain for display and Open. The installer refreshes it from Cloudflare when the tab has a connection, including when the domain page attaches a hostname. Without a connection it uses the last saved hostname, or workers.dev if none is saved. Probes and setup still use workers.dev. The installer stores no token.
- `bun run check` and `bun run test` passed (462 tests). Domain sync was tested with simulated Cloudflare responses, not a real account. This change has not been pushed or deployed.
- Next: add locked-out admin recovery to `main` with a separate, one-time credential and revoke old sessions on reset. Do not reuse `SETUP_CODE`. Once an app ships that support, add the reset action to the installer for supported deployments.

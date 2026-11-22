# cf-manager project notes

Read in this order: [docs/cf-manager/HANDOFF.md](docs/cf-manager/HANDOFF.md), [docs/cf-manager/SPEC.md](docs/cf-manager/SPEC.md), [docs/cf-manager/PLAN.md](docs/cf-manager/PLAN.md).

- One admin manages about 20 Cloudflare accounts (DNS, Tunnel, Workers read-only). No members, no ownership checks, no public pages. One combined menu (`areas: 'combined'`).
- Plugins: `cf` (tokens, accounts, Cloudflare client, sync engine and the one `alarm`, activity log), then one plugin per product: `cfdns`, `cftunnel`, `cfworkers`. A new product is a new plugin; RPC methods and migrations start with the plugin's name.
- Cloudflare API tokens are encrypted with `CF_TOKEN_KEY` and decrypted only inside the Durable Object. Never return a token (or its ciphertext) to the browser, log it, or put one in a test fixture that looks real.
- Overview reads the snapshot; every write reads live from Cloudflare first and is recorded in the activity log. Ingress saves check the configuration `version`.
- Tests mock `api.cloudflare.com`; never call the real API from tests.

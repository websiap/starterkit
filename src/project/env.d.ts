// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** One relay per server: the agent's socket and the terminals' sockets (src/features/servers/relay.ts). */
    /** Terminal recordings (output only), chunks `rec/<sessionId>/<seq>`, purged after 90 days. */
    RECORDINGS: R2Bucket
    RELAY: DurableObjectNamespace<import('@/features/servers/relay').ServerRelay>
  }
}

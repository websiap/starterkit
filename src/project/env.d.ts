// The project's bindings and secrets (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** One relay per server: the agent's socket and the terminals' sockets (src/features/servers/relay.ts). */
    RELAY: DurableObjectNamespace<import('@/features/servers/relay').ServerRelay>
  }
}

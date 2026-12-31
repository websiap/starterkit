// Project bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** One Durable Object per Beszel agent: holds its WebSocket and polls GetData every 60 s. */
    AGENT_RELAY: DurableObjectNamespace<import('@/features/agents/relay').AgentRelay>
  }
}

// Project bindings (wrangler.jsonc), added to Cloudflare.Env.
declare namespace Cloudflare {
  interface Env {
    /** Single Durable Object holding all Beszel agent WebSockets (hibernation API) and one 60 s alarm. */
    AGENT_HUB: DurableObjectNamespace<import('@/features/agents/hub').AgentHub>
  }
}

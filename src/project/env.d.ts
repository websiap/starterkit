// This project's Worker bindings beyond the starter's (src/cloudflare-env.d.ts). Keep in sync with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    /** The AI agent: one `FeedbackAgent` object per conversation (`idFromName('c:<id>')`), src/features/feedback/agent/agent.ts. */
    AGENT: DurableObjectNamespace<import('../features/feedback/agent/agent').FeedbackAgent>
  }
}

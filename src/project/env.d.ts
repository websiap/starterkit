// This project's Worker bindings beyond the starter's (src/cloudflare-env.d.ts). Keep in sync with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    /** Per-conversation AI agent: one `SapabotAgent` object per `channel:channelUserId`. */
    AGENT: DurableObjectNamespace<import('../features/sapabot/agent/agent').SapabotAgent>
    /** Optional Workers AI binding for Whisper audio transcription and KB embeddings. */
    AI?: Ai
    /** Optional Vectorize index for semantic KB retrieval (FTS5 is always available). */
    VECTORS?: Vectorize
  }
}

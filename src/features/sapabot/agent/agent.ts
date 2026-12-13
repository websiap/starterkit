// Per-conversation AI agent Durable Object (docs/sapabot/SPEC.md).
// Phase 0 skeleton: will hold inbound message debounce buffer and LLM turn loop in Phase 3.
import { DurableObject } from 'cloudflare:workers'

export class SapabotAgent extends DurableObject<Cloudflare.Env> {
  async ping(): Promise<{ ok: true }> {
    return { ok: true }
  }
}

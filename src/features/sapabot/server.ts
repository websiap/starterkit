// SQL and domain rules for SapaBot. Runs only inside the Durable Object `Db`.
import type { SapabotStatus } from './contract'

export function getStatus(): SapabotStatus {
  return { ok: true, ready: true }
}

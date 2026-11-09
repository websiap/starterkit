import type { Attention, BridgeOverview } from './contract'

// Runs inside the Db Durable Object. Read-only; access is limited to admins by the /api/admin middleware.

const ATTENTION_LIMIT = 50

export function bridgeOverview(sql: SqlStorage, now: number): BridgeOverview {
  const one = <T extends Record<string, SqlStorageValue>>(query: string, ...params: SqlStorageValue[]) => sql.exec<T>(query, ...params).one()
  const merchants = one<{ total: number; ready: number; inactive: number }>(`SELECT count(*) AS total,
      coalesce(sum(m.active = 1 AND m.qris_payload IS NOT NULL AND m.outlet_id IS NOT NULL AND s.status = 'active' AND m.api_key_hash IS NOT NULL
        AND m.callback_url IS NOT NULL AND m.callback_secret_sealed IS NOT NULL), 0) AS ready,
      coalesce(sum(m.active = 0), 0) AS inactive
    FROM gb_merchants m LEFT JOIN gb_gobiz_sessions s ON s.merchant_id = m.id`)
  const sessions = one<{ active: number; expired: number }>(`SELECT coalesce(sum(status = 'active'), 0) AS active, coalesce(sum(status = 'expired'), 0) AS expired FROM gb_gobiz_sessions`)
  const last24h = one<{ created: number; paid: number; expired: number; paid_amount: number }>(`SELECT count(*) AS created,
      coalesce(sum(status = 'paid'), 0) AS paid, coalesce(sum(status = 'expired'), 0) AS expired,
      coalesce(sum(CASE WHEN status = 'paid' THEN total END), 0) AS paid_amount
    FROM gb_invoices WHERE created_at >= ?`, now - 86_400_000)
  const pending = one<{ n: number }>("SELECT count(*) AS n FROM gb_invoices WHERE status = 'pending'").n
  const callbacks = one<{ failed: number; retrying: number }>(`SELECT coalesce(sum(next_attempt_at IS NULL), 0) AS failed,
      coalesce(sum(next_attempt_at IS NOT NULL AND attempts > 0), 0) AS retrying
    FROM gb_callbacks WHERE delivered_at IS NULL`)

  const attention = sql.exec<Attention>(`
    SELECT m.id AS merchant_id, m.name AS merchant_name, u.username AS owner,
      CASE s.status WHEN 'expired' THEN 'session_expired' ELSE 'poll_error' END AS reason,
      coalesce(s.last_error, '') AS detail, s.last_polled_at AS at
    FROM gb_gobiz_sessions s JOIN gb_merchants m ON m.id = s.merchant_id JOIN users u ON u.id = m.user_id
    WHERE s.status = 'expired' OR s.last_error IS NOT NULL
    UNION ALL
    SELECT m.id, m.name, u.username, 'callbacks_failed', CAST(count(*) AS TEXT), max(c.created_at)
    FROM gb_callbacks c JOIN gb_merchants m ON m.id = c.merchant_id JOIN users u ON u.id = m.user_id
    WHERE c.delivered_at IS NULL AND c.next_attempt_at IS NULL
    GROUP BY m.id
    ORDER BY at DESC LIMIT ?`, ATTENTION_LIMIT).toArray()

  return { merchants, sessions, last24h, pending, callbacks, attention }
}

type Session = { hash: string; userId: number }

/** Re-check the stored session on every push; never put private ledger data on the socket. */
export function activeSession(sql: SqlStorage, hash: string | null): number | null {
  if (!hash) return null
  return sql.exec<{ id: number }>(`SELECT u.id FROM auth_sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.active=1 AND u.must_change_password=0`, hash, Date.now()).toArray()[0]?.id ?? null
}

export function connect(ctx: DurableObjectState, sql: SqlStorage, hash: string | null): Response {
  const userId = activeSession(sql, hash)
  if (!userId || !hash) return Response.json({ error: 'Silakan login.' }, { status: 401 })
  const pair = new WebSocketPair()
  pair[1].serializeAttachment({ hash, userId } satisfies Session)
  ctx.acceptWebSocket(pair[1], ['catatbareng'])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

export function notify(ctx: DurableObjectState, sql: SqlStorage) {
  for (const socket of ctx.getWebSockets()) {
    try {
      const session = socket.deserializeAttachment() as Session | null
      if (!session || activeSession(sql, session.hash) !== session.userId) socket.close(4001, 'Sesi berakhir')
      else socket.send('changed')
    } catch { socket.close(1011, 'Koneksi berakhir') }
  }
}

export function receive(sql: SqlStorage, socket: WebSocket) {
  const session = socket.deserializeAttachment() as Session | null
  if (!session || activeSession(sql, session.hash) !== session.userId) socket.close(4001, 'Sesi berakhir')
  else socket.send('ready')
}

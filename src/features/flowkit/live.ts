// Hibernatable WebSocket helpers for live Flowkit execution updates (adapted from usecase/qris-bridge).
// Runs inside Durable Object `FlowkitDb` without holding or mutating SQLite.

export const LIVE_USER_HEADER = 'x-flowkit-live-user'

export function enableAutoPong(state: DurableObjectState): void {
  state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
}

export function acceptLiveSocket(state: DurableObjectState, request: Request): Response | null {
  const userId = request.headers.get(LIVE_USER_HEADER)
  if (!userId || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return null
  const pair = new WebSocketPair()
  const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
  state.acceptWebSocket(server, ['flowkit', `user:${userId}`])
  return new Response(null, { status: 101, webSocket: client })
}

export function notifyExecutionUpdate(
  state: DurableObjectState,
  userId: number,
  event: { executionId: number; flowId: number; status: string },
): void {
  const sockets = state.getWebSockets(`user:${userId}`)
  if (sockets.length === 0) return
  const payload = JSON.stringify({ type: 'execution_updated', ...event })
  for (const ws of sockets) {
    try { ws.send(payload) } catch { /* closed socket ignored */ }
  }
}

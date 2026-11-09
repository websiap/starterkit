// Messages the server pushes over WebSocket. Shared by client and server.

/** Dashboard: what changed, per merchant, so the client refetches only those queries. */
export type LiveChanged = { type: 'changed'; merchants: Record<string, ('invoice' | 'callback' | 'gobiz')[]> }
/** Pay page: the new status of the one invoice it shows. */
export type LiveInvoice = { type: 'invoice'; id: string; status: string }
export type LiveMessage = LiveChanged | LiveInvoice

/** Clients send this every 30 s; the Durable Object answers 'pong' without waking up (auto-response). */
export const PING = 'ping'
export const PONG = 'pong'

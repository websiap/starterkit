// The agent protocol (docs/server-manager/SPEC.md, "Agent"): binary frames `[type u8][session u32 big-endian][payload]`.
// Text messages are only the keep-alive `ping`, answered `pong` by the relay's auto-response without waking it.
// Shared by the relay and the tests; the Go agent (agent/) implements the same layout.

export const FRAME = {
  hello: 1,
  metrics: 2,
  open: 3,
  data: 4,
  resize: 5,
  close: 6,
  exit: 7,
  /** To the agent: continue a kept session, `{from, cols, rows}`. Back: its output continues at byte `{at}`. */
  resume: 8,
  /** From the agent when a non-root session opens: `{privileged_groups: string[]}`. */
  info: 9,
  /** To the agent: `{to}`. Back: `{state: 'restarting' | 'ok' | 'failed', from, to, reason?}`. */
  update: 10,
  /** To the agent: `{id}` (no path, command, or URL). Back: `{id, state: 'ok' | 'failed', reason?}`. */
  uninstall: 11,
} as const

export type FrameType = (typeof FRAME)[keyof typeof FRAME]
export type Frame = { type: FrameType; session: number; payload: Uint8Array }

const TYPES = new Set<number>(Object.values(FRAME))
const HEADER = 5

export const PING = 'ping'
export const PONG = 'pong'

export function encodeFrame(type: FrameType, session: number, payload: Uint8Array | string = new Uint8Array()): Uint8Array {
  const body = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload
  const frame = new Uint8Array(HEADER + body.length)
  const view = new DataView(frame.buffer)
  view.setUint8(0, type)
  view.setUint32(1, session)
  frame.set(body, HEADER)
  return frame
}

/** A frame from a binary message, or null when it is too short or of an unknown type. */
export function decodeFrame(message: ArrayBuffer | Uint8Array): Frame | null {
  const bytes = message instanceof Uint8Array ? message : new Uint8Array(message)
  if (bytes.length < HEADER || !TYPES.has(bytes[0])) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { type: bytes[0] as FrameType, session: view.getUint32(1), payload: bytes.subarray(HEADER) }
}

/** The payload as JSON, or null when it is not valid JSON. */
export function frameJson(frame: Frame): unknown {
  try { return JSON.parse(new TextDecoder().decode(frame.payload)) } catch { return null }
}

// Reads a basic block from the editor's JSON in the Worker (the text block is sanitized with HTMLRewriter there).
import { readBlockData, readWindow } from '@/features/kios/blocks'
import { BASIC_BLOCK_TYPES, MESSAGES, type BasicBlockType, type BlockInput, type Result } from '@/features/kios/contract'

/** A basic block from the editor's JSON: `{ type, data, showFrom, showUntil }`, read by the block rules. `stored`: a text block's HTML now. */
export async function blockInput(body: Record<string, unknown> | null, stored: string | null = null): Promise<Result<BlockInput>> {
  const type = body?.type
  if (type === 'product') return { ok: false, error: MESSAGES.productBlock }
  if (!BASIC_BLOCK_TYPES.includes(type as BasicBlockType)) return { ok: false, error: MESSAGES.type }
  const raw = body?.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data as Record<string, unknown> : {}
  const data = await readBlockData(type as BasicBlockType, raw, stored)
  if (!data.ok) return data
  const window = readWindow(body?.showFrom, body?.showUntil)
  if (!window.ok) return window
  return { ok: true, value: { type: type as BasicBlockType, data: data.value, ...window.value } as BlockInput }
}

// Random passwords for the form of a login. Letters and digits that look alike (0 O 1 l I) are left out.

export const KINDS = { upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', lower: 'abcdefghijkmnopqrstuvwxyz', digits: '23456789', symbols: '!@#$%^&*-_=+?' } as const
export type Kind = keyof typeof KINDS
export type GeneratorOptions = { length: number } & Record<Kind, boolean>

export const MIN_LENGTH = 8
export const MAX_LENGTH = 64
export const DEFAULT_OPTIONS: GeneratorOptions = { length: 20, upper: true, lower: true, digits: true, symbols: true }

/** A whole number below `max`, each equally likely (values past the last full multiple are drawn again). */
function below(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max
  const box = new Uint32Array(1)
  do crypto.getRandomValues(box); while (box[0]! >= limit)
  return box[0]! % max
}

/** A password with at least one character of every chosen kind. Without a kind, small letters. */
export function generatePassword(options: GeneratorOptions): string {
  const chosen = (Object.keys(KINDS) as Kind[]).filter(kind => options[kind]).map(kind => KINDS[kind])
  const sets: string[] = chosen.length ? chosen : [KINDS.lower]
  const all = sets.join('')
  const length = Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, Math.trunc(options.length) || DEFAULT_OPTIONS.length))
  const chars = Array.from({ length }, (_, i) => { const set = sets[i] ?? all; return set[below(set.length)]! })
  for (let i = chars.length - 1; i > 0; i--) { const j = below(i + 1); [chars[i], chars[j]] = [chars[j]!, chars[i]!] }
  return chars.join('')
}

// Minimal RFC 8949 CBOR encoder and decoder for the Beszel WebSocket protocol.
// Handles integer map keys, byte strings, text strings, arrays, maps, booleans,
// null/undefined, float16/32/64, uint64/int64 (bigint when outside safe JS int),
// CBOR tags (unwrapped), and indefinite-length containers.

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

function concat(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) total += c.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

function header(major: number, value: number | bigint): Uint8Array {
  const high = major << 5
  const v = typeof value === 'bigint' ? value : BigInt(value)
  if (v < 0n) throw new RangeError(`CBOR header length/value must be non-negative: ${v}`)
  if (v < 24n) return new Uint8Array([high | Number(v)])
  if (v <= 0xffn) return new Uint8Array([high | 24, Number(v)])
  if (v <= 0xffffn) {
    const out = new Uint8Array(3)
    out[0] = high | 25
    new DataView(out.buffer).setUint16(1, Number(v), false)
    return out
  }
  if (v <= 0xffffffffn) {
    const out = new Uint8Array(5)
    out[0] = high | 26
    new DataView(out.buffer).setUint32(1, Number(v), false)
    return out
  }
  if (v <= 0xffffffffffffffffn) {
    const out = new Uint8Array(9)
    out[0] = high | 27
    new DataView(out.buffer).setBigUint64(1, v, false)
    return out
  }
  throw new RangeError(`CBOR integer exceeds uint64: ${v}`)
}

export function encodeCbor(value: unknown): Uint8Array {
  if (value === null) return new Uint8Array([0xf6])
  if (value === undefined) return new Uint8Array([0xf7])
  if (typeof value === 'boolean') return new Uint8Array([value ? 0xf5 : 0xf4])
  if (typeof value === 'bigint') {
    if (value >= 0n) return header(0, value)
    return header(1, -1n - value)
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      if (value >= 0) return header(0, value)
      return header(1, -1 - value)
    }
    const out = new Uint8Array(9)
    out[0] = 0xfb
    new DataView(out.buffer).setFloat64(1, value, false)
    return out
  }
  if (value instanceof Uint8Array) {
    return concat([header(2, value.byteLength), value])
  }
  if (typeof value === 'string') {
    const bytes = textEncoder.encode(value)
    return concat([header(3, bytes.byteLength), bytes])
  }
  if (Array.isArray(value)) {
    return concat([header(4, value.length), ...value.map(encodeCbor)])
  }
  if (value instanceof Map) {
    const parts: Uint8Array[] = [header(5, value.size)]
    for (const [k, v] of value.entries()) {
      parts.push(encodeCbor(k), encodeCbor(v))
    }
    return concat(parts)
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
    const parts: Uint8Array[] = [header(5, entries.length)]
    for (const [k, v] of entries) {
      parts.push(encodeCbor(k), encodeCbor(v))
    }
    return concat(parts)
  }
  throw new TypeError(`Unsupported CBOR value type: ${typeof value}`)
}

const BREAK = Symbol('CBOR_BREAK')

function decodeFloat16(bits: number): number {
  const sign = (bits & 0x8000) !== 0 ? -1 : 1
  const exp = (bits >> 10) & 0x1f
  const mant = bits & 0x03ff
  if (exp === 0) return sign * Math.pow(2, -14) * (mant / 1024)
  if (exp === 0x1f) return mant === 0 ? sign * Infinity : NaN
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024)
}

class Decoder {
  private readonly view: DataView
  private offset = 0

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  private ensure(n: number) {
    if (this.offset + n > this.bytes.byteLength) {
      throw new RangeError(`Truncated CBOR input at offset ${this.offset} (need ${n}, have ${this.bytes.byteLength - this.offset})`)
    }
  }

  private readUint8(): number {
    this.ensure(1)
    return this.bytes[this.offset++]!
  }

  private readArgumentBig(info: number): bigint {
    if (info < 24) return BigInt(info)
    if (info === 24) return BigInt(this.readUint8())
    if (info === 25) {
      this.ensure(2)
      const v = this.view.getUint16(this.offset, false)
      this.offset += 2
      return BigInt(v)
    }
    if (info === 26) {
      this.ensure(4)
      const v = this.view.getUint32(this.offset, false)
      this.offset += 4
      return BigInt(v)
    }
    if (info === 27) {
      this.ensure(8)
      const v = this.view.getBigUint64(this.offset, false)
      this.offset += 8
      return v
    }
    throw new Error(`Invalid CBOR additional info: ${info}`)
  }

  private readLength(info: number): number {
    const big = this.readArgumentBig(info)
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new RangeError(`CBOR length exceeds safe integer: ${big}`)
    }
    return Number(big)
  }

  private readBytes(n: number): Uint8Array {
    this.ensure(n)
    const slice = this.bytes.slice(this.offset, this.offset + n)
    this.offset += n
    return slice
  }

  readItem(allowBreak = false): unknown {
    const initial = this.readUint8()
    const major = initial >> 5
    const info = initial & 0x1f

    if (major === 0) {
      const v = this.readArgumentBig(info)
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v
    }
    if (major === 1) {
      const v = -1n - this.readArgumentBig(info)
      return v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v
    }
    if (major === 2) {
      if (info === 31) {
        const chunks: Uint8Array[] = []
        while (true) {
          const item = this.readItem(true)
          if (item === BREAK) return concat(chunks)
          if (!(item instanceof Uint8Array)) throw new Error('Expected byte string chunk in indefinite CBOR bstr')
          chunks.push(item)
        }
      }
      return this.readBytes(this.readLength(info))
    }
    if (major === 3) {
      if (info === 31) {
        let str = ''
        while (true) {
          const item = this.readItem(true)
          if (item === BREAK) return str
          if (typeof item !== 'string') throw new Error('Expected text string chunk in indefinite CBOR tstr')
          str += item
        }
      }
      return textDecoder.decode(this.readBytes(this.readLength(info)))
    }
    if (major === 4) {
      const arr: unknown[] = []
      if (info === 31) {
        while (true) {
          const item = this.readItem(true)
          if (item === BREAK) return arr
          arr.push(item)
        }
      }
      const len = this.readLength(info)
      for (let i = 0; i < len; i++) arr.push(this.readItem())
      return arr
    }
    if (major === 5) {
      const map = new Map<unknown, unknown>()
      if (info === 31) {
        while (true) {
          const key = this.readItem(true)
          if (key === BREAK) return map
          map.set(key, this.readItem())
        }
      }
      const len = this.readLength(info)
      for (let i = 0; i < len; i++) {
        const key = this.readItem()
        map.set(key, this.readItem())
      }
      return map
    }
    if (major === 6) {
      // Unwrap tag (RFC 8949 major type 6) and return tagged value.
      this.readArgumentBig(info)
      return this.readItem()
    }
    if (major === 7) {
      if (info === 20) return false
      if (info === 21) return true
      if (info === 22) return null
      if (info === 23) return undefined
      if (info === 24) return this.readUint8()
      if (info === 25) {
        this.ensure(2)
        const bits = this.view.getUint16(this.offset, false)
        this.offset += 2
        return decodeFloat16(bits)
      }
      if (info === 26) {
        this.ensure(4)
        const v = this.view.getFloat32(this.offset, false)
        this.offset += 4
        return v
      }
      if (info === 27) {
        this.ensure(8)
        const v = this.view.getFloat64(this.offset, false)
        this.offset += 8
        return v
      }
      if (info === 31 && allowBreak) return BREAK
      if (info < 20) return info
      throw new Error(`Unsupported CBOR simple/float info: ${info}`)
    }
    throw new Error(`Invalid CBOR major type: ${major}`)
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset
  }
}

export function decodeCbor(input: ArrayBuffer | Uint8Array): unknown {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const decoder = new Decoder(bytes)
  const value = decoder.readItem()
  if (decoder.remaining !== 0) {
    throw new Error(`Unexpected trailing CBOR bytes: ${decoder.remaining}`)
  }
  return value
}

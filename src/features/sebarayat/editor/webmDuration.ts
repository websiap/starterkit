// MediaRecorder writes a WebM without its length (it does not know it yet), so players show none and cannot seek.
// This adds the Duration element to the file's Info element.

const EBML = 0x1a45dfa3
const SEGMENT = 0x18538067
const INFO = 0x1549a966
const DURATION = 0x4489

type Element = { id: number; dataStart: number; size: number; unknownSize: boolean }

function readElement(bytes: Uint8Array, at: number): Element | null {
  const idLength = Math.clz32(bytes[at]) - 23
  if (!(idLength >= 1 && idLength <= 4)) return null
  let id = 0
  for (let i = 0; i < idLength; i++) id = id * 256 + bytes[at + i]
  const sizeAt = at + idLength
  const sizeLength = Math.clz32(bytes[sizeAt]) - 23
  if (!(sizeLength >= 1 && sizeLength <= 8)) return null
  let size = bytes[sizeAt] & (0xff >> sizeLength)
  let unknownSize = size === 0xff >> sizeLength
  for (let i = 1; i < sizeLength; i++) {
    const byte = bytes[sizeAt + i]
    unknownSize &&= byte === 0xff
    size = size * 256 + byte
  }
  return { id, dataStart: sizeAt + sizeLength, size, unknownSize }
}

/** The file unchanged when it is not laid out as MediaRecorder does it, or has a duration already. */
export async function withWebmDuration(file: Blob, durationMs: number): Promise<Blob> {
  const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
  const header = readElement(bytes, 0)
  if (header?.id !== EBML) return file
  const segmentAt = header.dataStart + header.size
  const segment = readElement(bytes, segmentAt)
  // A Segment that states its size would have to be rewritten too; a recorder streams, so it does not.
  if (segment?.id !== SEGMENT || !segment.unknownSize) return file
  const info = readElement(bytes, segment.dataStart)
  if (info?.id !== INFO || info.dataStart + info.size > bytes.length) return file

  const infoEnd = info.dataStart + info.size
  for (let at = info.dataStart; at < infoEnd; ) {
    const child = readElement(bytes, at)
    if (!child || child.id === DURATION) return file
    at = child.dataStart + child.size
  }

  // Info with an 8-byte size, then Duration as a 64-bit float in the file's unit (milliseconds, the default).
  const infoHead = new DataView(new ArrayBuffer(12))
  infoHead.setUint32(0, INFO)
  infoHead.setUint32(4, 0x01000000)
  infoHead.setUint32(8, info.size + 11)
  const duration = new DataView(new ArrayBuffer(11))
  duration.setUint16(0, DURATION)
  duration.setUint8(2, 0x88)
  duration.setFloat64(3, durationMs)
  return new Blob(
    [file.slice(0, segment.dataStart), infoHead.buffer, file.slice(info.dataStart, infoEnd), duration.buffer, file.slice(infoEnd)],
    { type: file.type },
  )
}

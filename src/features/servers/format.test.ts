import { describe, expect, it } from 'vitest'
import { formatDiskLabel, formatUsage } from './app/format'

const MB = 1024 * 1024
const GB = 1024 * MB

describe('RAM and disk card text formatting', () => {
  it('shows the unit once when used and total share the same unit', () => {
    expect(formatUsage(1.2 * GB, 4 * GB)).toBe('1,2/4 GB (30%)')
    expect(formatUsage(18 * GB, 40 * GB)).toBe('18/40 GB (45%)')
  })

  it('shows both units when used and total have different units', () => {
    expect(formatUsage(512 * MB, 4 * GB)).toBe('512 MB/4 GB (13%)')
    expect(formatUsage(500, 2 * 1024)).toBe('500 B/2 KB (24%)')
  })

  it('handles zero total without NaN or Infinity', () => {
    expect(formatUsage(0, 0)).toBe('0/0 B (0%)')
    expect(formatUsage(512, 0)).toBe('512/0 B (0%)')
  })

  it('avoids placing / next to a slash and keeps other mounts recognisable', () => {
    expect(formatDiskLabel('/')).toBe('Disk utama:')
    expect(formatDiskLabel('/data')).toBe('Disk /data:')
    expect(formatDiskLabel('/mnt/very-long-volume-name-for-database-backups'))
      .toBe('Disk /mnt/very-long-volume-name-for-database-backups:')
  })
})

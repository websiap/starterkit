import { expect, it } from 'vitest'
import { joinHeard } from './device'

it('joins what the browser heard, also when it repeats itself cumulatively', () => {
  expect(joinHeard(['pintu', 'pintu gudang', 'Pintu gudang terbuka'])).toBe('Pintu gudang terbuka')
  expect(joinHeard(['ada tamu', ' lewat gerbang ', 'lewat', ''])).toBe('ada tamu lewat gerbang')
})

// The words of the owner's screens for one piece of content or media. Numbers show in advanced mode only. Pure.
import type { EntrySummary } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { fileSize } from './media/upload'

/** A picker's option. Without numbers, the address tells two entries of one title apart. */
export const entryOption = (entry: Pick<EntrySummary, 'id' | 'title' | 'slug'>, advanced: boolean) => ({
  value: String(entry.id), label: entry.title || entry.slug,
  hint: advanced ? `#${entry.id}` : entry.title ? entry.slug : undefined,
})

/** A picker's chosen value before its entry has arrived, or when it cannot. */
export const unloadedOption = (id: number, failed: boolean, advanced: boolean) =>
  ({ value: String(id), label: advanced ? `#${id}` : failed ? 'Konten tidak ditemukan' : 'Memuat…' })

/** The line under an image in the library. */
export const mediaDetail = (item: Pick<MediaItem, 'id' | 'size' | 'uses'>, advanced: boolean) =>
  [advanced && `#${item.id}`, fileSize(item.size), item.uses ? `dipakai ${item.uses} konten` : 'belum dipakai'].filter(Boolean).join(' · ')

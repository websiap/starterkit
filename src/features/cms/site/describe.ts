// The text a page is described with when its owner wrote none: the first public text of the entry, without formatting.
import { leaves, type Definition } from '@/features/cms/content-types/contract'
import type { EntryData } from '@/features/cms/entries/contract'
import { renderMarkdown } from '@/features/cms/markdown/render'

const LENGTH = 160
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }

const plain = (markdown: string) => renderMarkdown(markdown)
  .replace(/<\/(p|h[1-6]|li|td|th|blockquote|pre)>|<br\s*\/?>/g, ' ')
  .replace(/<[^>]*>/g, '')
  .replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ENTITIES[name]!)
  .replace(/\s+/g, ' ').trim()

/** At most 160 characters, cut between words. */
const shortened = (text: string) => text.length <= LENGTH ? text : `${text.slice(0, LENGTH - 1).replace(/\s+\S*$/, '')}…`

export function firstText(definition: Definition, data: EntryData): string | undefined {
  for (const { field, value, name, public: visible } of leaves(definition, data)) {
    if (!visible || name === definition.titleField || typeof value !== 'string') continue
    if (field.type !== 'text' && field.type !== 'textarea' && field.type !== 'markdown') continue
    // A description needs the beginning only: do not render a whole long text for it.
    const text = field.type === 'markdown' ? plain(value.slice(0, 2000)) : value.replace(/\s+/g, ' ').trim()
    if (text) return shortened(text)
  }
}

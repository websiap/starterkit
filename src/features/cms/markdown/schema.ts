// What the visual editor can hold: only what Markdown can store. The editor and `visualDocument` share this list.
// Browser code (and tests): the Worker never imports it.
import { Extension, getSchema } from '@tiptap/core'
import Code from '@tiptap/extension-code'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { safeUrl } from '@/features/cms/templates/contract'
import { mediaIdOf } from './render'

/** Whether a list's items sit close (no blank lines between them in Markdown), which also changes how it renders. */
const TightLists = Extension.create({
  name: 'tightLists',
  addGlobalAttributes: () => [{
    types: ['bulletList', 'orderedList'],
    attributes: {
      tight: {
        default: true,
        parseHTML: element => !element.hasAttribute('data-loose'),
        renderHTML: attributes => attributes.tight === false ? { 'data-loose': 'true' } : {},
      },
    },
  }],
})

/**
 * An image of the media library. The document keeps `/media/ID`, as the text stores it; the screen loads the admin
 * address, because a draft's image is not public yet. Pasted images from elsewhere are dropped.
 */
const LibraryImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: { default: null, parseHTML: element => element.hasAttribute('data-media') ? `/media/${element.getAttribute('data-media')}` : element.getAttribute('src') },
    }
  },
  parseHTML: () => [{ tag: 'img[data-media]' }, { tag: 'img[src]', getAttrs: element => mediaIdOf(element.getAttribute('src')) ? null : false }],
  renderHTML: ({ HTMLAttributes }) => {
    const id = mediaIdOf(HTMLAttributes.src)
    return ['img', { ...HTMLAttributes, ...(id ? { src: `/api/admin/media/${id}/file`, 'data-media': String(id) } : {}) }]
  },
  // Typing `![a](url)` must not make an image of any address.
  addInputRules: () => [],
}).configure({ inline: true })

export const extensions = [
  StarterKit.configure({
    code: false,
    underline: false,
    link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: url => safeUrl(url), HTMLAttributes: { target: null, rel: null, class: null } },
  }),
  // Bold or linked code is ordinary Markdown; Tiptap's own code mark excludes every other mark.
  Code.extend({ excludes: '' }),
  Table.configure({ resizable: false }),
  TableRow,
  // A Markdown cell holds one line.
  TableHeader.extend({ content: 'paragraph' }),
  TableCell.extend({ content: 'paragraph' }),
  TightLists,
  LibraryImage,
]

export const schema = getSchema(extensions)

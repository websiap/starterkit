// What the visual editor can hold: only what Markdown can store. The editor and `visualDocument` share this list.
// Browser code (and tests): the Worker never imports it.
import { Extension, getSchema } from '@tiptap/core'
import Code from '@tiptap/extension-code'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { safeUrl } from '@/features/cms/templates/contract'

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
]

export const schema = getSchema(extensions)

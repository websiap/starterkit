import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ContactImportRecord, ContactInput, ContactKind, ContactUpdate } from './contract'
import { posting } from '@/features/ledger/posting'
import * as contacts from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

const plugin = definePlugin({
  name: 'contacts',
  after: ['ledger'],
  migrations: [
    {
      // Customers and vendors. A business that is both is two contacts linked by pair_id. ledger_entries.contact_id
      // and journal_lines.contact_id point here (no foreign key: posting checks them).
      name: 'contacts_0001_contacts',
      sql: `CREATE TABLE contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('customer', 'vendor')),
    display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
    company_name TEXT NOT NULL DEFAULT '' CHECK (length(company_name) <= 120),
    person_name TEXT NOT NULL DEFAULT '' CHECK (length(person_name) <= 120),
    email TEXT NOT NULL DEFAULT '' CHECK (length(email) <= 120),
    phone TEXT NOT NULL DEFAULT '' CHECK (length(phone) <= 25),
    whatsapp TEXT NOT NULL DEFAULT '' CHECK (length(whatsapp) <= 25),
    npwp TEXT NOT NULL DEFAULT '' CHECK (npwp = '' OR length(npwp) BETWEEN 15 AND 16),
    billing_address TEXT NOT NULL DEFAULT '' CHECK (length(billing_address) <= 500),
    shipping_address TEXT NOT NULL DEFAULT '' CHECK (length(shipping_address) <= 500),
    payment_terms_days INTEGER NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
    currency_code TEXT REFERENCES currencies(code),
    credit_limit INTEGER CHECK (credit_limit IS NULL OR credit_limit >= 0),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    pair_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX contacts_name ON contacts(kind, display_name COLLATE NOCASE);`,
    },
  ],
  rpc: {
    contactsList: read(({ sql }: RpcContext, search: string, kind: ContactKind | null) => contacts.listContacts(sql, search, kind)),
    contactsGet: read(({ sql }: RpcContext, id: number) => contacts.getContact(sql, id)),
    contactsCreate: write(({ sql, storage }: RpcContext, userId: number, input: ContactInput) => posting(storage, () => contacts.createContactWithOpening(sql, userId, input))),
    contactsUpdate: write(({ sql, storage }: RpcContext, userId: number, id: number, input: ContactUpdate) => posting(storage, () => contacts.updateContactWithOpening(sql, userId, id, input))),
    contactsSetActive: write(({ sql }: RpcContext, id: number, active: boolean, confirmed: boolean) => contacts.setContactActive(sql, id, active, confirmed)),
    contactsDelete: write(({ sql }: RpcContext, id: number) => contacts.deleteContact(sql, id)),
    contactsEntries: read(({ sql }: RpcContext, id: number) => contacts.contactEntries(sql, id)),
    contactsPreviewImport: read(({ sql }: RpcContext, kind: ContactKind, records: ContactImportRecord[]) => contacts.previewContactsImport(sql, kind, records)),
    contactsCommitImport: write(({ sql, storage }: RpcContext, userId: number, kind: ContactKind, records: ContactImportRecord[]) => posting(storage, () => contacts.commitContactsImport(sql, userId, kind, records))),
    contactsSearch: read(({ sql }: RpcContext, query: string, kind: string | null) => contacts.searchContacts(sql, query, kind)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}

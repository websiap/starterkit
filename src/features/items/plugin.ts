import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ItemImportRecord, ItemInput, ItemUpdate, TaxRateInput } from './contract'
import * as items from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

const plugin = definePlugin({
  name: 'items',
  after: ['ledger'],
  migrations: [
    {
      // Categories, units, tax rates (rules and screens in F2 S4; a null account means the system PPN account), and
      // the items sold or bought. inventory_account_id, cogs_account_id, and reorder_point wait for the inventory phase.
      name: 'items_0001_items',
      sql: `CREATE TABLE item_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
  );
  CREATE UNIQUE INDEX item_categories_name ON item_categories(name COLLATE NOCASE);
  CREATE TABLE units (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60)
  );
  CREATE UNIQUE INDEX units_name ON units(name COLLATE NOCASE);
  INSERT INTO units (name) VALUES ('pcs'), ('unit'), ('jam'), ('hari'), ('bulan'), ('kg'), ('liter'), ('meter'), ('paket');
  CREATE TABLE tax_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    code TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 20),
    rate INTEGER NOT NULL CHECK (rate BETWEEN 0 AND 10000),
    kind TEXT NOT NULL CHECK (kind IN ('output', 'input', 'both')),
    output_account_id INTEGER REFERENCES accounts(id),
    input_account_id INTEGER REFERENCES accounts(id),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1))
  );
  CREATE UNIQUE INDEX tax_rates_name ON tax_rates(name COLLATE NOCASE);
  CREATE UNIQUE INDEX tax_rates_code ON tax_rates(code COLLATE NOCASE);
  INSERT INTO tax_rates (name, code, rate, kind) VALUES ('PPN 11%', 'PPN11', 1100, 'both'), ('PPN 12%', 'PPN12', 1200, 'both'), ('Bebas PPN', 'PPN0', 0, 'both');
  CREATE TABLE items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('service', 'non_inventory', 'inventory')),
    code TEXT CHECK (code IS NULL OR length(code) BETWEEN 1 AND 30),
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    category_id INTEGER REFERENCES item_categories(id),
    unit_id INTEGER REFERENCES units(id),
    sellable INTEGER NOT NULL DEFAULT 1 CHECK (sellable IN (0, 1)),
    purchasable INTEGER NOT NULL DEFAULT 0 CHECK (purchasable IN (0, 1)),
    sell_price INTEGER NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
    sell_account_id INTEGER REFERENCES accounts(id),
    sell_tax_id INTEGER REFERENCES tax_rates(id),
    sell_description TEXT NOT NULL DEFAULT '' CHECK (length(sell_description) <= 1000),
    cost_price INTEGER NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
    cost_account_id INTEGER REFERENCES accounts(id),
    purchase_tax_id INTEGER REFERENCES tax_rates(id),
    purchase_description TEXT NOT NULL DEFAULT '' CHECK (length(purchase_description) <= 1000),
    inventory_account_id INTEGER REFERENCES accounts(id),
    cogs_account_id INTEGER REFERENCES accounts(id),
    reorder_point INTEGER NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX items_name ON items(name COLLATE NOCASE);
  CREATE UNIQUE INDEX items_code ON items(code COLLATE NOCASE) WHERE code IS NOT NULL;`,
    },
  ],
  rpc: {
    itemsList: read(({ sql }: RpcContext, search: string) => items.listItems(sql, search)),
    itemsGet: read(({ sql }: RpcContext, id: number) => items.getItem(sql, id)),
    itemsCreate: write(({ sql }: RpcContext, input: ItemInput) => items.createItem(sql, input)),
    itemsUpdate: write(({ sql }: RpcContext, id: number, input: ItemUpdate) => items.updateItem(sql, id, input)),
    itemsSetActive: write(({ sql }: RpcContext, id: number, active: boolean) => items.setItemActive(sql, id, active)),
    itemsDelete: write(({ sql }: RpcContext, id: number) => items.deleteItem(sql, id)),
    itemsSearch: read(({ sql }: RpcContext, query: string, purpose: string | null) => items.searchItems(sql, query, purpose)),
    itemsPreviewImport: read(({ sql }: RpcContext, records: ItemImportRecord[]) => items.previewItemsImport(sql, records)),
    itemsCommitImport: write(({ storage }: RpcContext, records: ItemImportRecord[]) => items.commitItemsImport(storage, records)),
    itemsCategories: read(({ sql }: RpcContext) => items.listCategories(sql)),
    itemsCreateCategory: write(({ sql }: RpcContext, name: string) => items.createCategory(sql, name)),
    itemsUpdateCategory: write(({ sql }: RpcContext, id: number, name: string, active: boolean) => items.updateCategory(sql, id, name, active)),
    itemsDeleteCategory: write(({ sql }: RpcContext, id: number) => items.deleteCategory(sql, id)),
    itemsUnits: read(({ sql }: RpcContext) => items.listUnits(sql)),
    itemsCreateUnit: write(({ sql }: RpcContext, name: string) => items.createUnit(sql, name)),
    itemsUpdateUnit: write(({ sql }: RpcContext, id: number, name: string) => items.updateUnit(sql, id, name)),
    itemsDeleteUnit: write(({ sql }: RpcContext, id: number) => items.deleteUnit(sql, id)),
    itemsTaxRates: read(({ sql }: RpcContext) => items.listTaxRates(sql)),
    itemsCreateTaxRate: write(({ sql }: RpcContext, input: TaxRateInput) => items.createTaxRate(sql, input)),
    itemsUpdateTaxRate: write(({ sql }: RpcContext, id: number, input: TaxRateInput) => items.updateTaxRate(sql, id, input)),
    itemsSetTaxRateActive: write(({ sql }: RpcContext, id: number, active: boolean) => items.setTaxRateActive(sql, id, active)),
    itemsDeleteTaxRate: write(({ sql }: RpcContext, id: number) => items.deleteTaxRate(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}

import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { posting } from '@/features/ledger/posting'
import * as adjustments from './adjustments'
import type { AdjustmentInput, InventoryAccountsInput, OpeningSaveInput, OpeningStockInput } from './contract'
import { inventoryAvailability } from './availability'
import * as opening from './opening'
import * as reports from './reports'
import * as inventory from './server'

const plugin = definePlugin({
  name: 'inventory',
  after: ['ledger', 'items', 'sales', 'purchases'],
  migrations: [
    {
      // One row per movement of an item (ADR 0004). `seq` is the order of entry (it breaks ties after date and direction);
      // `total_cost` is the value that moved and `given_cost` the cost a `given` movement asked for; `qty_after` and
      // `value_after` are the item's balance after the movement, rewritten by a recompute. `quantity` is in thousandths
      // (zero only for a revaluation). `inventory_accounts` holds the account adjustments post against (chosen on
      // /admin/inventory).
      name: 'inventory_0001_movements',
      sql: `CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES items(id),
    date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    seq INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    quantity INTEGER NOT NULL CHECK (quantity >= 0),
    unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
    total_cost INTEGER NOT NULL CHECK (total_cost >= 0),
    given_cost INTEGER NOT NULL DEFAULT 0 CHECK (given_cost >= 0),
    cost_basis TEXT NOT NULL CHECK (cost_basis IN ('given', 'average', 'derived')),
    qty_after INTEGER NOT NULL CHECK (qty_after >= 0),
    value_after INTEGER NOT NULL CHECK (value_after >= 0),
    source_type TEXT NOT NULL CHECK (length(source_type) BETWEEN 1 AND 40),
    source_id INTEGER NOT NULL,
    source_line_id INTEGER
  );
  CREATE INDEX stock_movements_item ON stock_movements(item_id, date, direction, seq);
  CREATE INDEX stock_movements_source ON stock_movements(source_type, source_id);
  CREATE INDEX stock_movements_seq ON stock_movements(seq);
  CREATE TABLE inventory_accounts (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    adjustment_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
  );
  INSERT INTO inventory_accounts (id) VALUES (1);`,
    },
    {
      // Stock adjustments (F7 S5). A line's `quantity_change` is signed (thousandths); `value_change` is what the form
      // asked for (null: at the average cost; for the `value` kind, the signed change of value). The value that actually
      // moved is on the line's movement (`stock_movements.source_line_id`). `account_id` is the account the other side posts to.
      name: 'inventory_0002_adjustments',
      sql: `CREATE TABLE inventory_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    kind TEXT NOT NULL CHECK (kind IN ('quantity', 'value')),
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    reason TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= 100),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 1000),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX inventory_adjustments_date ON inventory_adjustments(date);
  CREATE TABLE inventory_adjustment_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    adjustment_id INTEGER NOT NULL REFERENCES inventory_adjustments(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    item_id INTEGER NOT NULL REFERENCES items(id),
    quantity_change INTEGER NOT NULL,
    value_change INTEGER,
    UNIQUE (adjustment_id, line_no)
  );
  CREATE INDEX inventory_adjustment_lines_item ON inventory_adjustment_lines(item_id);
  INSERT INTO sequences (doc_type, prefix, next_number, padding) VALUES ('adjustment', 'PS-', 1, 5);`,
    },
  ],
  rpc: {
    inventoryAccounts: read(({ sql }: RpcContext) => inventory.inventoryAccounts(sql)),
    inventorySaveAccounts: write(({ sql }: RpcContext, input: InventoryAccountsInput) => inventory.saveInventoryAccounts(sql, input)),
    inventoryAvailability: read(({ sql }: RpcContext, itemIds: number[], date: string, excludeType: string | null, excludeId: number | null) =>
      inventoryAvailability(sql, itemIds, date, excludeType !== null && excludeId !== null ? { type: excludeType, id: excludeId } : null)),
    inventoryAdjustments: read(({ sql }: RpcContext, search: string) => adjustments.listAdjustments(sql, search)),
    inventoryAdjustment: read(({ sql }: RpcContext, id: number) => adjustments.getAdjustment(sql, id)),
    inventorySaveAdjustment: write(({ sql, storage }: RpcContext, userId: number, input: AdjustmentInput, id?: number) => posting(storage, () => adjustments.saveAdjustment(sql, userId, input, id))),
    inventoryDeleteAdjustment: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => adjustments.deleteAdjustment(sql, id))),
    inventoryValuation: read(({ sql }: RpcContext, date: string, zero: boolean) => reports.valuation(sql, date, zero)),
    inventoryStockSummary: read(({ sql }: RpcContext, from: string, to: string) => reports.stockSummary(sql, from, to)),
    inventoryItemMovements: read(({ sql }: RpcContext, itemId: number, from: string | null, to: string | null, limit: number) => reports.itemMovements(sql, itemId, from, to, limit)),
    inventoryOpeningStock: read(({ sql }: RpcContext) => opening.openingStock(sql)),
    inventorySaveOpeningStock: write(({ sql, storage }: RpcContext, userId: number, input: OpeningStockInput) => posting(storage, () => opening.saveOpeningStock(sql, userId, input))),
    inventorySaveOpening: write(({ sql, storage }: RpcContext, userId: number, input: OpeningSaveInput) => posting(storage, () => opening.saveOpening(sql, userId, input))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}

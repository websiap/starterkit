// SQL shared by the statement code and the account cards. A categorized or matched line holds only while its source
// still posts the line's amount to the line's account; once that source is edited or deleted, the line reads as new
// again (no other plugin has to tell banking about its changes). The line's table is aliased `e`.

/** The status a line is read with. */
export const EFFECTIVE_STATUS = `(CASE WHEN e.status IN ('categorized', 'matched') AND coalesce((SELECT sum(x.debit - x.credit) FROM ledger_entries x
  WHERE x.source_type = e.source_type AND x.source_id = e.source_id AND x.account_id = e.account_id), 0) != e.amount THEN 'new' ELSE e.status END)`

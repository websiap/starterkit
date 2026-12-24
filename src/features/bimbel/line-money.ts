/** For a line `l`: what credit notes that stand took off it, and what was paid on it and is still there (SPEC 6.11). */
export const CREDITED_SQL = 'coalesce((SELECT sum(n.amount) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0)'
export const PAID_SQL = `(coalesce((SELECT sum(a.amount) FROM bimbel_allocations a WHERE a.line_id = l.id AND a.voided_at IS NULL), 0)
  - coalesce((SELECT sum(n.to_balance) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0))`

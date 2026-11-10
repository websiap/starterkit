import { draftFrom, emptyDraft, inputFrom, money, periodRange, today } from '../src/features/expenses/app/form'

/** Browser console entry: await (await import('/tests/expense-ui.check.ts')).runExpenseUiChecks()
 * Console cannot use static import declarations; the test module itself uses static dependencies.
 */
function assert(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason)
}
function rejects(run: () => unknown, reason: string) {
  let rejected = false
  try { run() } catch { rejected = true }
  assert(rejected, reason)
}
export function runExpenseUiChecks() {
  const draft = { ...emptyDraft('2024-02-29'), amount: '30000', split: true, splits: [{ categoryId: '1', amount: '10000' }, { categoryId: '2', amount: '20000' }] }
  const input = inputFrom(draft)
  assert(input.amount === 30000 && input.categoryId === null && input.splits.length === 2, 'Exact split input survives conversion')
  assert(JSON.stringify(inputFrom(draftFrom(input))) === JSON.stringify(input), 'Editing preserves split values')
  rejects(() => inputFrom({ ...draft, amount: '29999' }), 'Mismatched split rejected')
  rejects(() => inputFrom({ ...draft, splits: [{ categoryId: '1', amount: '10000' }, { categoryId: '1', amount: '20000' }] }), 'Duplicate category rejected')
  rejects(() => inputFrom({ ...draft, date: '2023-02-29' }), 'Impossible date rejected')
  rejects(() => inputFrom({ ...draft, amount: '9007199254740992', split: false }), 'Unsafe integer rejected')
  rejects(() => inputFrom({ ...draft, amount: '1.5', split: false }), 'Fractional amount rejected')
  rejects(() => inputFrom({ ...draft, amount: '0', split: false }), 'Zero amount rejected')
  rejects(() => inputFrom({ ...draft, note: 'x'.repeat(2001) }), 'Oversized note rejected')
  const single = inputFrom({ ...draft, split: false, categoryId: '3' })
  assert(single.splits.length === 0 && single.categoryId === 3, 'Removing splits eliminates old allocations')
  assert(periodRange('2026-11-08', 'week').start === '2026-11-02', 'Sunday belongs to previous Monday')
  assert(periodRange('2026-11-09', 'week').end === '2026-11-15', 'Week ends Sunday')
  assert(periodRange('2024-02-15', 'month').end === '2024-02-29', 'Leap month range includes final day')
  assert(periodRange('0099-02-15', 'month').end === '0099-02-28', 'Calendar years below 100 are not remapped to 1900')
  assert(today('Asia/Jakarta', new Date('2026-11-09T18:00:00Z')) === '2026-11-10', 'Household date is independent from device timezone')
  assert(money('9007199254740993').includes('9.007.199.254.740.993'), 'Large aggregate formatted without precision loss')
  return 'Expense UI conversion, range, timezone and exact aggregate checks passed.'
}

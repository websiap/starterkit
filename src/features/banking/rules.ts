// Bank rules, pure: whether a rule's conditions fit a statement line. A rule only categorizes (the caller does that); the
// first rule in order that fits a line wins. No database here.
import type { RuleCondition, RuleDirection, RuleMatch } from './contract'
import { descriptionKey } from './statement-paste'

/** The part of a statement line a rule reads. `amount` is signed: + money in, − money out. */
export type RuleLine = { account_id: number; description: string; reference: string; amount: number }
/** The part of a rule the matcher reads. */
export type RuleShape = { account_id: number | null; direction: RuleDirection; match: RuleMatch; conditions: readonly RuleCondition[] }

/** One condition against a line: text ignores case and repeated spaces; an amount is read without its sign. */
export function conditionFits(condition: RuleCondition, line: RuleLine): boolean {
  if (condition.field === 'amount') {
    const amount = Math.abs(line.amount)
    switch (condition.op) {
      case 'equals': return amount === condition.value
      case 'gt': return amount > condition.value
      case 'lt': return amount < condition.value
      case 'between': return amount >= condition.value && amount <= (condition.value2 ?? condition.value)
    }
  }
  const text = descriptionKey(condition.field === 'description' ? line.description : line.reference)
  const wanted = descriptionKey(String(condition.value))
  switch (condition.op) {
    case 'contains': return text.includes(wanted)
    case 'equals': return text === wanted
    case 'starts': return text.startsWith(wanted)
  }
  return false
}

/** Whether a rule applies to a line: its account and direction, then all (or any) of its conditions. A rule without conditions fits nothing. */
export function ruleFits(rule: RuleShape, line: RuleLine): boolean {
  if (rule.account_id !== null && rule.account_id !== line.account_id) return false
  if (rule.direction === 'in' && line.amount <= 0) return false
  if (rule.direction === 'out' && line.amount >= 0) return false
  if (rule.conditions.length === 0) return false
  return rule.match === 'all' ? rule.conditions.every((condition) => conditionFits(condition, line)) : rule.conditions.some((condition) => conditionFits(condition, line))
}

/** The first rule, in the order given, that fits the line. */
export function firstRule<T extends RuleShape>(rules: readonly T[], line: RuleLine): T | undefined {
  return rules.find((rule) => ruleFits(rule, line))
}

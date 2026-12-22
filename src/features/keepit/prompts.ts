// A user's own rules for the model ("AI rules" in the app; ai.ts uses them). Runs inside the Durable Object.
import type { NewPrompt, Prompt, PromptUpdate, PromptUse } from './contract'
import { notFound, type Failure } from './failure'
import { newId } from './ids'

/** Each one is sent with every bookmark. */
const PROMPTS_MAX = 20

type Row = { id: string; text: string; applies_to: PromptUse; enabled: number }
const present = ({ id, text, applies_to, enabled }: Row): Prompt => ({ id, text, appliesTo: applies_to, enabled: enabled === 1 })
const COLUMNS = 'id, text, applies_to, enabled'

export const listPrompts = (sql: SqlStorage, userId: number): Prompt[] =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kp_prompts WHERE user_id = ? ORDER BY rowid`, userId).toArray().map(present)

export function createPrompt(sql: SqlStorage, userId: number, { text, appliesTo }: NewPrompt): Prompt | Failure {
  if (listPrompts(sql, userId).length >= PROMPTS_MAX) return { error: 'BAD_REQUEST', message: `You can have at most ${PROMPTS_MAX} rules.` }
  return present(sql.exec<Row>(`INSERT INTO kp_prompts (id, user_id, text, applies_to) VALUES (?, ?, ?, ?) RETURNING ${COLUMNS}`, newId(), userId, text, appliesTo).one())
}

export function updatePrompt(sql: SqlStorage, userId: number, { promptId, text, appliesTo, enabled }: PromptUpdate): Prompt | Failure {
  const row = sql.exec<Row>(`UPDATE kp_prompts SET text = coalesce(?, text), applies_to = coalesce(?, applies_to), enabled = coalesce(?, enabled)
    WHERE id = ? AND user_id = ? RETURNING ${COLUMNS}`, text ?? null, appliesTo ?? null, enabled === undefined ? null : Number(enabled), promptId, userId).toArray()[0]
  return row ? present(row) : notFound('Prompt')
}

export const deletePrompt = (sql: SqlStorage, userId: number, id: string): null | Failure =>
  (sql.exec('DELETE FROM kp_prompts WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length ? null : notFound('Prompt'))

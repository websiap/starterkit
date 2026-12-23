import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { FormFieldWidgetV1, RunDetail, RunValues, WorkflowDetail } from './contract'
import { parseWorkflowSchema } from './contract'
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from './templates'

let cookie: string
let approver: { type: 'user'; id: number }
beforeEach(async () => {
  const admin = await bootstrapAdmin()
  cookie = admin.cookie
  approver = { type: 'user', id: admin.user.id }
})

async function api<T>(method: string, path: string, body: unknown = {}): Promise<T> {
  const res = await call(`/api/alurkerja${path}`, { method, cookie, body })
  const data = await res.json()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`)
  return data as T
}

/** An answer to a required field; `last` picks the last option of a dropdown instead of the first. */
function answer(field: FormFieldWidgetV1, last: boolean): RunValues[string] {
  if (field.type === 'dropdown') return field.options!.at(last ? -1 : 0)!
  if (field.type === 'multi_choice') return [field.options![0]!]
  if (field.type === 'date') return '2027-01-11'
  if (field.type === 'email') return 'uji@contoh.com'
  if (field.type === 'numbers') return 1
  if (field.type === 'table') return [{ [field.columns![0]!.key]: 'isi' }]
  return 'isi'
}

/** Does the visible tasks from top to bottom until the run is over, and returns the keys of the tasks done. */
async function finish(template: WorkflowTemplate, last: boolean): Promise<{ run: RunDetail; done: string[] }> {
  const wf = await api<WorkflowDetail>('POST', '/workflows', {
    title: template.title, emoji: template.emoji, description: template.description, scope: 'org', folderId: null, draft: template.schema(approver),
  })
  await api('POST', `/workflows/${wf.id}/publish`)
  let run = await api<RunDetail>('POST', '/runs', { workflowId: wf.id, title: 'Uji', roleMap: {} })
  const done: string[] = []
  for (;;) {
    const next = run.taskRuns.find((t) => !t.isHidden && t.status === 'pending')
    if (!next) return { run, done }
    const path = `/runs/${run.id}/tasks/${next.taskKey}`
    if (next.kind === 'approval') {
      run = await api('POST', `${path}/approve`, { decision: 'approved', note: '' })
    } else {
      const fields = run.schema.tasks.find((t) => t.key === next.taskKey)!.widgets.filter((w): w is FormFieldWidgetV1 => w.kind === 'field' && !!w.required)
      // An answer may reveal another required field of the same task.
      for (let left = true; left;) {
        const open = fields.filter((f) => !run.hiddenFields.includes(f.key) && run.values[f.key] === undefined)
        left = open.length > 0
        if (left) run = await api('PATCH', `/runs/${run.id}/values`, { values: Object.fromEntries(open.map((f) => [f.key, answer(f, last)])) })
      }
      run = await api('POST', `${path}/complete`)
    }
    done.push(next.taskKey)
  }
}

describe('built-in templates', () => {
  it('have their own ids, and only refer to what they contain', () => {
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.id)).size).toBe(WORKFLOW_TEMPLATES.length)
    for (const template of WORKFLOW_TEMPLATES) {
      const parsed = parseWorkflowSchema(template.schema(approver))
      if (!parsed.ok) throw new Error(`${template.id}: ${parsed.error}`)
      const { tasks, rules, roleSlots } = parsed.schema
      const taskKeys = tasks.map((t) => t.key)
      const fields = tasks.flatMap((t) => t.widgets).filter((w): w is FormFieldWidgetV1 => w.kind === 'field')
      const known = (type: 'task' | 'field', key: string | null | undefined) =>
        expect(type === 'task' ? taskKeys : fields.map((f) => f.key), `${template.id}: ${key}`).toContain(key)

      for (const { conditions, actions } of rules) {
        for (const c of conditions) {
          known('field', c.fieldKey)
          expect(fields.find((f) => f.key === c.fieldKey)!.options, `${template.id}: ${c.value}`).toContain(c.value)
        }
        for (const a of actions) known(a.targetType, a.targetKey)
      }
      for (const { dueRule, approval, widgets } of tasks) {
        if (dueRule?.anchor === 'date_field') known('field', dueRule.anchorKey)
        if (dueRule?.anchor === 'task_completed') known('task', dueRule.anchorKey)
        if (approval) known('task', approval.reopenTaskKey)
        for (const w of widgets) if (w.type === 'snippet') for (const [, key] of w.template.matchAll(/\{\{(\w+)\}\}/g)) known('field', key)
      }
      expect(new Set(tasks.flatMap((t) => t.roleSlotKey ?? []))).toEqual(new Set(roleSlots.map((s) => s.key)))
    }
  })

  it.each(WORKFLOW_TEMPLATES.map((t) => [t.id, t] as const))('%s can be published and worked through to the end, whatever is answered', async (_id, template) => {
    const first = await finish(template, false)
    const last = await finish(template, true)
    expect([first.run.status, last.run.status]).toEqual(['completed', 'completed'])
    // No task is unreachable.
    expect(new Set([...first.done, ...last.done])).toEqual(new Set(template.schema(approver).tasks.map((t) => t.key)))
  })
})

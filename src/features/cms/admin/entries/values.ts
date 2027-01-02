// What the entry form holds and what the API takes, field by field, in groups and rows too. The form keeps text as
// typed, so a number is a string until it is sent.
import type { Field } from '@/features/cms/content-types/contract'

export type Value = string | number | boolean | null | number[] | Values[] | Values
export type Values = { [name: string]: Value }

const isValues = (value: unknown): value is Values => !!value && typeof value === 'object' && !Array.isArray(value)

/** A stored value as its control holds it. `fresh` is a new entry or row, which starts from the field's default. */
export function formValue(field: Field, stored: unknown, fresh: boolean): Value {
  const value = stored ?? (fresh && 'default' in field ? field.default : undefined)
  switch (field.type) {
    case 'group': return formValues(field.fields, isValues(value) ? value : {}, fresh)
    case 'repeater': return Array.isArray(value) ? value.map(row => formValues(field.fields, isValues(row) ? row : {}, false)) : []
    case 'gallery': case 'relations': return Array.isArray(value) ? value as number[] : []
    case 'boolean': return value === true
    case 'relation': case 'image': return (value as number | undefined) ?? null
    default: return value === undefined ? '' : String(value)
  }
}

export const formValues = (fields: Field[], stored: Record<string, unknown>, fresh: boolean): Values =>
  Object.fromEntries(fields.map(field => [field.name, formValue(field, stored[field.name], fresh)]))

/** What is sent for one control: nothing when empty, a whole number as a number (anything else as typed, to be refused). */
export function dataValue(field: Field, value: Value | undefined): unknown {
  if (value === '' || value === null || value === undefined) return undefined
  switch (field.type) {
    case 'group': {
      const inner = dataValues(field.fields, value as Values)
      return Object.keys(inner).length ? inner : undefined
    }
    // Every row is sent, also an empty one, so that an error names the row the owner sees.
    case 'repeater': return (value as Values[]).length ? (value as Values[]).map(row => dataValues(field.fields, row)) : undefined
    case 'gallery': case 'relations': return (value as number[]).length ? value : undefined
    case 'integer': return typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : value
    default: return value
  }
}

export const dataValues = (fields: Field[], values: Values): Record<string, unknown> => Object.fromEntries(
  fields.flatMap(field => { const sent = dataValue(field, values[field.name]); return sent === undefined ? [] : [[field.name, sent]] }))

/** Whether a value holds anything a person filled in: what is offered back after a delete. */
export const filled = (value: Value | undefined): boolean => Array.isArray(value) ? value.some(filled)
  : isValues(value) ? Object.values(value).some(filled) : value !== '' && value !== null && value !== undefined && value !== false

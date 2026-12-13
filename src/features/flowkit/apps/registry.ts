import type { AppMeta, StepType } from '../contract'
import { CORE_APPS } from './core'
import { DATA_AI_APPS } from './data-ai'
import { expressionApp } from './expression'
import { formApp } from './forms'
import { MESSAGING_APPS } from './messaging'
import { findOperation, toAppMeta, type AppDefinition, type AppOperation } from './types'

export const APPS: readonly AppDefinition[] = [
  ...CORE_APPS,
  expressionApp,
  formApp,
  ...MESSAGING_APPS,
  ...DATA_AI_APPS,
]

const byKey = new Map<string, AppDefinition>(APPS.map(app => [app.key, app]))

export function getApp(appKey: string): AppDefinition | undefined {
  return byKey.get(appKey)
}

export function getOperation(appKey: string, type: StepType, actionKey: string): AppOperation | undefined {
  const app = byKey.get(appKey)
  if (!app) return undefined
  return findOperation(app, type, actionKey)
}

export function listAppCatalog(): AppMeta[] {
  return APPS.map(toAppMeta)
}

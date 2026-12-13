import type { ComponentType } from 'react'

/** What a tab of the overview receives: the overview's search text and account filter. */
export type OverviewTabProps = { q: string; account: string }

export type OverviewTab = {
  id: string
  label: string
  icon: ComponentType<{ className?: string }>
  order: number
  Component: ComponentType<OverviewTabProps>
  /** Live matched count for the tab badge (called inside a dedicated component per tab). */
  useCount?: (props: OverviewTabProps) => number | undefined
  /** Optional predicate to hide a tab until relevant (e.g. DNS record search when q >= 2 chars). */
  visible?: (props: OverviewTabProps) => boolean
}

const tabs: OverviewTab[] = []

/**
 * Adds a tab to the overview (/admin). Called from a product plugin's client.ts, so the core never imports a product:
 * a disabled plugin's client is not loaded and its tab does not appear.
 */
export function registerOverviewTab(tab: OverviewTab) {
  const existing = tabs.findIndex((t) => t.id === tab.id)
  if (existing >= 0) tabs[existing] = tab
  else tabs.push(tab)
}

export const overviewTabs = () => [...tabs].sort((a, b) => a.order - b.order)

/** Optional sections injected into the Worker detail sheet by sibling product plugins (e.g. cfanalytics). */
export type WorkerSectionProps = { accountId: string; workerName: string }
export type WorkerSection = { id: string; order: number; Component: ComponentType<WorkerSectionProps> }

const workerDetailSections: WorkerSection[] = []

export function registerWorkerSection(section: WorkerSection) {
  const existing = workerDetailSections.findIndex((s) => s.id === section.id)
  if (existing >= 0) workerDetailSections[existing] = section
  else workerDetailSections.push(section)
}

export const workerSections = () => [...workerDetailSections].sort((a, b) => a.order - b.order)

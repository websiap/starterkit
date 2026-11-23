import type { ComponentType } from 'react'

/** What a tab of the overview receives: the overview's search text and account filter. */
export type OverviewTabProps = { q: string; account: string }

export type OverviewTab = { id: string; label: string; icon: ComponentType<{ className?: string }>; order: number; Component: ComponentType<OverviewTabProps> }

const tabs: OverviewTab[] = []

/**
 * Adds a tab to the overview (/admin). Called from a product plugin's client.ts, so the core never imports a product:
 * a disabled plugin's client is not loaded and its tab does not appear.
 */
export function registerOverviewTab(tab: OverviewTab) {
  if (!tabs.some((t) => t.id === tab.id)) tabs.push(tab)
}

export const overviewTabs = () => [...tabs].sort((a, b) => a.order - b.order)

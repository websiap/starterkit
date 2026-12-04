/** @jsxImportSource react */
import type { ReactNode } from 'react'

/**
 * Whole-row links in a table: the row's main link (`ROW_LINK`) stretches over the row, so a click anywhere on it opens
 * the record, and it is coloured as a link so a new user sees it can be opened. Other controls in the row sit above the
 * stretched link with `ABOVE_ROW`. `ClickableRows` wraps the table: it positions each row that has such a link.
 */
export const ROW_LINK = 'font-medium text-primary underline-offset-4 hover:underline after:absolute after:inset-0 after:content-[\'\'] focus-visible:outline-none focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset'

export const ABOVE_ROW = 'relative z-10'

export function ClickableRows({ children }: { children: ReactNode }) {
  return <div className="[&_tbody_tr:has([data-row-link])]:relative [&_tbody_tr:has([data-row-link])]:cursor-pointer">{children}</div>
}

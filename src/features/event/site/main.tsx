/** @jsxImportSource react */
// The public pages' React island. The server renders the frame and an element `#event-root` whose `data-page` says
// which screen mounts here, with its data in `#event-data`.
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import type { PublicEvent, TicketSample } from '../contract'
import { CheckinPage } from './checkin/CheckinPage'
import { CheckoutPage } from './CheckoutPage'
import { LookupPage } from './LookupPage'
import { OrderPage } from './OrderPage'
import { TicketBox } from './TicketBox'
import { TicketPage, TicketSamplePage } from './TicketPage'

const root = document.getElementById('event-root')
if (root) {
  const data = JSON.parse(document.getElementById('event-data')?.textContent || '{}') as { event?: PublicEvent; preview?: boolean; sample?: TicketSample }
  const screens: Record<string, () => ReactNode> = {
    event: () => <TicketBox event={data.event!} preview={data.preview === true} />,
    checkout: () => <CheckoutPage />,
    order: () => <OrderPage />,
    ticket: () => <TicketPage />,
    'ticket-sample': () => <TicketSamplePage sample={data.sample!} />,
    lookup: () => <LookupPage />,
    checkin: () => <CheckinPage />,
  }
  createRoot(root).render(<>
    {screens[root.dataset.page ?? '']?.()}
    <Toaster position="top-center" richColors />
  </>)
}

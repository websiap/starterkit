// The two lists a booking opens from. Its page sits under one of them, so that the menu highlights the right entry.

export type BookingList = { to: string; label: string }
export const OWN_LIST: BookingList = { to: '/app/pesanan', label: 'Pesanan Saya' }
/** For admins: everybody's bookings. */
export const ALL_LIST: BookingList = { to: '/app/semua-pesanan', label: 'Semua Pesanan' }

/** The list for the booking page at `pathname`: somebody else's booking is never under "Pesanan Saya"; one's own stays where it was opened. */
export const listOf = (pathname: string, own: boolean): BookingList => own && !pathname.startsWith(`${ALL_LIST.to}/`) ? OWN_LIST : ALL_LIST

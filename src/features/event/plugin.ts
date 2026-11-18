import { definePlugin } from '@/server/plugin'

// Event management (docs/event/SPEC.md): the organizer's workspace at /app, the public organizer and event pages,
// checkout, and check-in. Migrations are named `event_*` and RPC methods start with `event`.
export default definePlugin({ name: 'event', after: ['auth'] })

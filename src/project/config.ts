import type { ProjectConfig } from '@/server/plugin'

// Meal Helper: /app is the chat with its side pane (the meals plugin's own layout); notes are not part of it.
export default {
  appName: 'Meal Helper',
  disabled: ['notes'],
} satisfies ProjectConfig

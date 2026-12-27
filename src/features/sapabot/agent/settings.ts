// The settings that Agen Saya holds (SPEC section 6). They are `hidden` in settings.ts, so that Pengaturan does not list
// them too, and go through the starter's own reading and saving with a registry in which they are not. So the checks, the
// encryption, and who changed what stay the starter's. Pure: the page imports it too.
import type { SettingDefinition, SettingKey } from '@/features/settings/define'
import { registry, type Registry } from '@/features/settings/registry'

export const AGENT_SECTION = 'agent'

/** Values the Tim CS reads: how the bot introduces itself and answers. No prompt, address, model, or key. */
export const TEAM_KEYS = [
  'sapabot.botName', 'sapabot.businessName', 'sapabot.niche', 'sapabot.tone', 'sapabot.botLanguage',
  'sapabot.fallbackMessage', 'sapabot.escalationKeywords', 'sapabot.followupEnabled', 'sapabot.bufferSeconds', 'sapabot.maxChunks',
] as const

export const AI_KEYS = [
  'sapabot.aiProvider', 'sapabot.aiBaseUrl', 'sapabot.aiApiKey', 'sapabot.aiModelFast', 'sapabot.aiModelSmart', 'sapabot.aiModelOverride',
  'sapabot.aiTemperature', 'sapabot.aiFallbackProvider', 'sapabot.aiFallbackBaseUrl', 'sapabot.aiFallbackApiKey', 'sapabot.aiGatewayToken',
  'sapabot.aiMonthlyBudgetUsd', 'sapabot.aiOverBudget',
] as const

const KEYS: readonly SettingKey[] = [
  ...TEAM_KEYS, 'sapabot.businessContext', 'sapabot.customInstructions', 'sapabot.systemPromptOverride', 'sapabot.interChunkDelayMs', ...AI_KEYS,
]

/** What the project itself hides in its overrides stays hidden. */
const keys = KEYS.filter(key => !registry.fixed.has(key))

export const agentRegistry: Registry = {
  sections: [{ id: AGENT_SECTION, title: 'Agen Saya', order: 0, keys }],
  settings: Object.fromEntries(keys.map(key => [key, { ...registry.settings[key]!, section: AGENT_SECTION, hidden: false } as SettingDefinition])),
  fixed: registry.fixed,
}

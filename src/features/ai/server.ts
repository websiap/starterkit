import { getSecret } from '@/features/settings/server'
import { getSetting } from '@/features/settings/read'
import type { AiConfig } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/**
 * The AI connection settings in one object, with the API key decrypted. Runs inside MealHelperDb and is handed to the
 * Chat object over RPC; no route returns it. The key is `AI_API_KEY` when that is set, otherwise the saved setting.
 */
export async function aiConfig(storage: Storage, env: object): Promise<AiConfig> {
  let apiKey: string | null
  try {
    apiKey = await getSecret(storage, env, 'ai.apiKey')
  } catch {
    throw new Error('Pengaturan AI tidak bisa dibaca: SETTINGS_KEY belum diatur di server (SETTINGS_KEY must be set to 64 hex characters).')
  }
  const sql = storage.sql
  return {
    baseUrl: getSetting(sql, 'ai.baseUrl').replace(/\/+$/, ''),
    model: getSetting(sql, 'ai.model'),
    apiKey,
    maxTokens: getSetting(sql, 'ai.maxTokens'),
    contextWindow: getSetting(sql, 'ai.contextWindow'),
    maxRetries: getSetting(sql, 'ai.maxRetries'),
  }
}

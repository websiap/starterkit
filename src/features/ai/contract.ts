// Shared by client and server: no React, Hono, or database imports.

/** The connection to the model, as the Chat object needs it. Built by `aiConfig` from the settings; the key is decrypted. */
export type AiConfig = {
  /** OpenAI-compatible endpoint without a trailing slash, e.g. https://example.com/v1 */
  baseUrl: string
  model: string
  /** `null` when no key is saved and `AI_API_KEY` is not set. */
  apiKey: string | null
  /** Largest answer the model may produce. */
  maxTokens: number
  /** Size of the model's context window, from the provider's documentation. */
  contextWindow: number
  /** Retries of a failed request before the stream starts. */
  maxRetries: number
}

export const AI_NOT_CONFIGURED = 'AI belum dikonfigurasi. Minta admin mengisi Base URL dan API key di Pengaturan > AI.'

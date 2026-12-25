/** Server only: this file pulls in the AI SDK. Browser code imports './intent-rules' and './follow-up' directly. */
import { createMemoryCache } from '@/lib/agents/http-memory';
import { cachedClient } from './cached-client';
import { GeminiClient } from './gemini-client';
import type { LLMClient } from './llm-client';
import { OpenAIClient } from './openai-client';

export type { LLMClient, LLMMessage, LLMResponse } from './llm-client';

const cache = createMemoryCache();
const env = (name: string) => process.env[name]?.trim() || null;

/** null when the provider, its key or the model is not configured; callers then use rules and templates. */
export function getLlmClient(kind: 'agent' | 'orchestrator'): LLMClient | null {
  const model = env(kind === 'agent' ? 'LLM_AGENT_MODEL' : 'LLM_ORCHESTRATOR_MODEL');
  if (!model) return null;
  switch (env('LLM_PROVIDER')?.toLowerCase()) {
    case 'gemini': {
      const apiKey = env('GOOGLE_GENERATIVE_AI_API_KEY') ?? env('GEMINI_API_KEY');
      return apiKey ? cachedClient(new GeminiClient({ apiKey, model }), 'gemini', model, cache) : null;
    }
    case 'openai': {
      const apiKey = env('OPENAI_API_KEY');
      return apiKey ? cachedClient(new OpenAIClient({ apiKey, model }), 'openai', model, cache) : null;
    }
    default:
      return null;
  }
}

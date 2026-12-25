export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMResponse {
  text: string;
  /** Set only when a schema was given and the reply parsed as JSON. Callers still validate it. */
  json?: unknown;
  usage?: { inputTokens: number; outputTokens: number };
  model: string;
}

export interface LLMClient {
  complete(input: {
    system: string;
    messages: LLMMessage[];
    jsonSchema?: Record<string, unknown> | null;
  }): Promise<LLMResponse>;
}

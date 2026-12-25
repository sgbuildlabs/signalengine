import { createOpenAI } from '@ai-sdk/openai';
import type { LLMClient } from './llm-client';
import { completeWithSdk } from './sdk-complete';

export class OpenAIClient implements LLMClient {
  private readonly model;
  constructor(private readonly opts: { apiKey: string; model: string; fetch?: typeof fetch }) {
    this.model = createOpenAI({ apiKey: opts.apiKey, fetch: opts.fetch })(opts.model);
  }
  complete(input: Parameters<LLMClient['complete']>[0]) {
    return completeWithSdk(this.model, this.opts.model, input);
  }
}

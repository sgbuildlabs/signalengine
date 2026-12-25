import { createGoogle } from '@ai-sdk/google';
import type { LLMClient } from './llm-client';
import { completeWithSdk } from './sdk-complete';

export class GeminiClient implements LLMClient {
  private readonly model;
  constructor(private readonly opts: { apiKey: string; model: string; fetch?: typeof fetch }) {
    this.model = createGoogle({ apiKey: opts.apiKey, fetch: opts.fetch })(opts.model);
  }
  complete(input: Parameters<LLMClient['complete']>[0]) {
    return completeWithSdk(this.model, this.opts.model, input);
  }
}

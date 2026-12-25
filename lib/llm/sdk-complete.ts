import { generateText, jsonSchema as toSchema, NoObjectGeneratedError, Output, type LanguageModel } from 'ai';
import type { LLMClient, LLMResponse } from './llm-client';

export const TIMEOUT_MS = 15_000;
export const MAX_RETRIES = 1;

/** Shared by both adapters: one SDK call mapped onto the LLMClient contract. */
export async function completeWithSdk(
  model: LanguageModel,
  modelId: string,
  input: Parameters<LLMClient['complete']>[0],
): Promise<LLMResponse> {
  // The SDK refuses system messages in `messages`; they belong with the instructions.
  const instructions = [input.system, ...input.messages.filter((m) => m.role === 'system').map((m) => m.content)].join('\n\n');
  const messages = input.messages.flatMap((m) => (m.role === 'system' ? [] : [{ role: m.role, content: m.content }]));
  const base = { model, instructions, messages, maxRetries: MAX_RETRIES, timeout: TIMEOUT_MS };
  const usageOf = (u?: { inputTokens?: number; outputTokens?: number }) =>
    ({ inputTokens: u?.inputTokens ?? 0, outputTokens: u?.outputTokens ?? 0 });

  if (!input.jsonSchema) {
    const r = await generateText(base);
    return { text: r.text, usage: usageOf(r.usage), model: modelId };
  }
  try {
    const r = await generateText({ ...base, output: Output.object({ schema: toSchema<unknown>(input.jsonSchema) }) });
    return { text: r.text, json: r.output, usage: usageOf(r.usage), model: modelId };
  } catch (e) {
    // The model answered, but not with JSON: let the caller decide whether to ask again.
    if (NoObjectGeneratedError.isInstance(e)) return { text: e.text ?? '', usage: usageOf(e.usage), model: modelId };
    throw e;
  }
}

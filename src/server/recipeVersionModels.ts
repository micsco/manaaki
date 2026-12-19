import { GoogleGenAI } from "@google/genai"
import { chat } from "@tanstack/ai"
import { createAnthropicChat } from "@tanstack/ai-anthropic"
import { z } from "zod"

export type ModelConfig = {
  provider: "gemini" | "claude"
  model: string
  setting: string | null
}

export type CallUsage = {
  calls: number
  inputTokens: number
  cachedInputTokens: number
  cacheWriteTokens: number
  outputTokens: number
  thinkingTokens: number | null
  ms: number
  firstChunkMs: number | null
  firstTokenMs: number | null
}

export type CallPurpose = "draft" | "repair" | "escalation"

export type StreamHooks = {
  purpose?: CallPurpose
  signal?: AbortSignal
  onReasoning?: (delta: string) => void
  onText?: (delta: string) => void
}

export interface DraftingModel {
  config: ModelConfig
  structured<T>(
    system: string,
    prompt: string,
    schema: z.ZodType<T>,
    hooks?: StreamHooks
  ): Promise<{ data: T; usage: CallUsage }>
}

export class ModelBusyError extends Error {}

export class ModelCallError extends Error {
  constructor(
    message: string,
    readonly detail?: string
  ) {
    super(message)
  }
}

export function modelConfig(model: string, setting: string | null): ModelConfig {
  return { provider: model.startsWith("claude-") ? "claude" : "gemini", model, setting }
}

export function addUsage(total: CallUsage, part: CallUsage): CallUsage {
  return {
    calls: total.calls + part.calls,
    inputTokens: total.inputTokens + part.inputTokens,
    cachedInputTokens: total.cachedInputTokens + part.cachedInputTokens,
    cacheWriteTokens: total.cacheWriteTokens + part.cacheWriteTokens,
    outputTokens: total.outputTokens + part.outputTokens,
    thinkingTokens:
      total.thinkingTokens === null || part.thinkingTokens === null
        ? null
        : total.thinkingTokens + part.thinkingTokens,
    ms: total.ms + part.ms,
    firstChunkMs: total.firstChunkMs ?? part.firstChunkMs,
    firstTokenMs: total.firstTokenMs ?? part.firstTokenMs,
  }
}

type ClaudeUsage = {
  promptTokens?: number
  promptTokensDetails?: { cachedTokens?: number; cacheWriteTokens?: number }
  completionTokens?: number
}

type ClaudeChunk = {
  type: string
  name?: string
  delta?: string
  message?: string
  value?: { object?: unknown }
  usage?: ClaudeUsage
}

const BUSY = /\b(429|529)\b|RESOURCE_EXHAUSTED|overloaded|rate.?limit/i

function toModelError(error: unknown, signal?: AbortSignal): never {
  if (signal?.aborted) throw signal.reason ?? error
  if (error instanceof ModelBusyError || error instanceof ModelCallError) throw error
  const message = error instanceof Error ? error.message : String(error)
  if (BUSY.test(message)) throw new ModelBusyError(message)
  throw new ModelCallError("The AI service returned an error.", message.slice(0, 300))
}

function parseValidated<T>(result: unknown, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(result)
  if (!parsed.success) {
    throw new ModelCallError(
      "The AI returned an incomplete draft.",
      parsed.error.issues[0]?.message
    )
  }
  return parsed.data
}

// Gemini's grammar compiler rejects large maxItems on object arrays; Zod still enforces array caps.
function stripMaxItems(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripMaxItems)
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "maxItems")
      .map(([key, entry]) => [key, stripMaxItems(entry)])
  )
}

function createGeminiDraftingModel(config: ModelConfig, apiKey: string): DraftingModel {
  const ai = new GoogleGenAI({ apiKey })
  return {
    config,
    async structured(system, prompt, schema, hooks = {}) {
      const startedAt = performance.now()
      const elapsed = () => Math.round(performance.now() - startedAt)
      const abortController = new AbortController()
      const abort = () => abortController.abort(hooks.signal?.reason)
      if (hooks.signal?.aborted) abort()
      hooks.signal?.addEventListener("abort", abort, { once: true })
      let rawText = ""
      let usage:
        | {
            total_input_tokens?: number
            total_cached_tokens?: number
            total_output_tokens?: number
            total_thought_tokens?: number
          }
        | undefined
      let firstChunkMs: number | null = null
      let firstTokenMs: number | null = null
      try {
        const stream = await ai.interactions.create(
          {
            model: config.model,
            system_instruction: system,
            input: prompt,
            store: false,
            stream: true,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: stripMaxItems(z.toJSONSchema(schema)) as Record<string, unknown>,
            },
            generation_config: {
              max_output_tokens: 32768,
              ...(config.setting
                ? { thinking_level: config.setting as never, thinking_summaries: "auto" }
                : {}),
            },
          },
          { signal: abortController.signal }
        )
        for await (const event of stream) {
          if (event.event_type === "step.delta") {
            firstChunkMs ??= elapsed()
            if (
              event.delta.type === "thought_summary" &&
              event.delta.content?.type === "text" &&
              event.delta.content.text
            ) {
              hooks.onReasoning?.(event.delta.content.text)
            }
            if (event.delta.type === "text" && event.delta.text) {
              firstTokenMs ??= elapsed()
              rawText += event.delta.text
              hooks.onText?.(event.delta.text)
            }
          }
          if (event.event_type === "error") {
            const message = [event.error?.code, event.error?.message].filter(Boolean).join(" ")
            if (BUSY.test(message)) throw new ModelBusyError(message)
            throw new ModelCallError("The AI service returned an error.", message.slice(0, 300))
          }
          if (event.event_type === "interaction.completed") {
            usage = event.interaction.usage
            if (
              event.interaction.status === "failed" ||
              event.interaction.status === "budget_exceeded" ||
              (event.interaction.status === "cancelled" && !hooks.signal?.aborted)
            ) {
              throw new ModelCallError(
                "The AI service returned an error.",
                event.interaction.status
              )
            }
          }
        }
      } catch (error) {
        toModelError(error, hooks.signal)
      } finally {
        hooks.signal?.removeEventListener("abort", abort)
      }
      if (hooks.signal?.aborted)
        throw hooks.signal.reason ?? new DOMException("Aborted", "AbortError")
      if (!rawText.trim()) throw new ModelCallError("The AI stopped before finishing the draft.")
      let result: unknown
      try {
        result = JSON.parse(rawText)
      } catch {
        throw new ModelCallError("The AI stopped before finishing the draft.")
      }
      return {
        data: parseValidated(result, schema),
        usage: {
          calls: 1,
          inputTokens: usage?.total_input_tokens ?? 0,
          cachedInputTokens: usage?.total_cached_tokens ?? 0,
          cacheWriteTokens: 0,
          outputTokens: usage?.total_output_tokens ?? 0,
          thinkingTokens: usage?.total_thought_tokens ?? 0,
          ms: elapsed(),
          firstChunkMs,
          firstTokenMs,
        },
      }
    },
  }
}

export function createDraftingModel(config: ModelConfig, apiKey: string): DraftingModel {
  if (config.provider === "gemini") return createGeminiDraftingModel(config, apiKey)
  const adapter = createAnthropicChat(config.model as never, apiKey)
  return {
    config,
    async structured(system, prompt, schema, hooks = {}) {
      const startedAt = performance.now()
      const elapsed = () => Math.round(performance.now() - startedAt)
      const abortController = new AbortController()
      const abort = () => abortController.abort(hooks.signal?.reason)
      if (hooks.signal?.aborted) abort()
      hooks.signal?.addEventListener("abort", abort, { once: true })
      let result: unknown
      let usage: ClaudeUsage | undefined
      let firstChunkMs: number | null = null
      let firstTokenMs: number | null = null
      try {
        const stream = chat({
          adapter,
          systemPrompts: [{ content: system, metadata: { cache_control: { type: "ephemeral" } } }],
          messages: [{ role: "user", content: prompt }],
          threadId: crypto.randomUUID(),
          outputSchema: schema,
          stream: true,
          modelOptions: { max_tokens: 32000 },
          abortController,
          ...(config.setting ? { reasoning: { level: config.setting, summary: true } } : {}),
        } as never) as AsyncIterable<ClaudeChunk>
        for await (const chunk of stream) {
          if (chunk.type === "RUN_STARTED") continue
          firstChunkMs ??= elapsed()
          if (chunk.type === "REASONING_MESSAGE_CONTENT" && chunk.delta)
            hooks.onReasoning?.(chunk.delta)
          if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
            firstTokenMs ??= elapsed()
            hooks.onText?.(chunk.delta)
          }
          if (chunk.type === "CUSTOM" && chunk.name === "structured-output.complete") {
            result = chunk.value?.object
          }
          if (chunk.type === "RUN_ERROR") {
            const message = chunk.message ?? ""
            if (BUSY.test(message)) throw new ModelBusyError(message)
            throw new ModelCallError("The AI service returned an error.", message.slice(0, 300))
          }
          if (chunk.usage) usage = chunk.usage
        }
      } finally {
        hooks.signal?.removeEventListener("abort", abort)
      }
      if (hooks.signal?.aborted)
        throw hooks.signal.reason ?? new DOMException("Aborted", "AbortError")
      if (result === undefined)
        throw new ModelCallError("The AI stopped before finishing the draft.")
      return {
        data: parseValidated(result, schema),
        usage: {
          calls: 1,
          inputTokens: usage?.promptTokens ?? 0,
          cachedInputTokens: usage?.promptTokensDetails?.cachedTokens ?? 0,
          cacheWriteTokens: usage?.promptTokensDetails?.cacheWriteTokens ?? 0,
          outputTokens: usage?.completionTokens ?? 0,
          thinkingTokens: null,
          ms: elapsed(),
          firstChunkMs,
          firstTokenMs,
        },
      }
    },
  }
}

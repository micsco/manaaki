import { beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"

import {
  createDraftingModel,
  ModelBusyError,
  ModelCallError,
  modelConfig,
} from "./recipeVersionModels"

const chat = vi.hoisted(() => vi.fn())
const interactionsCreate = vi.hoisted(() => vi.fn())
vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return { interactions: { create: interactionsCreate } }
  }),
}))
vi.mock("@tanstack/ai", () => ({ chat }))
vi.mock("@tanstack/ai-anthropic", () => ({
  createAnthropicChat: vi.fn((model: string) => ({ claude: model })),
}))

const schema = z.object({
  steps: z.array(z.string()).min(1).max(40).describe("Ordered cooking steps."),
  quantity: z.number().positive().nullable().describe("Adjusted quantity."),
})

function streamOf(...events: Record<string, unknown>[]) {
  return (async function* () {
    for (const event of events) yield event
  })()
}

const claudeDone = (object: unknown, usage: Record<string, unknown> = {}) => [
  { type: "CUSTOM", name: "structured-output.complete", value: { object } },
  { type: "RUN_FINISHED", usage },
]

const geminiDone = (text: string, usage: Record<string, unknown> = {}) => [
  { event_type: "step.delta", index: 0, delta: { type: "text", text } },
  {
    event_type: "interaction.completed",
    interaction: { id: "i1", status: "completed", usage },
  },
]

beforeEach(() => {
  chat.mockReset()
  interactionsCreate.mockReset()
})

describe("createDraftingModel", () => {
  it("streams thought summaries and text from the Gemini Interactions API with full JSON Schema", async () => {
    interactionsCreate.mockResolvedValue(
      streamOf(
        { event_type: "interaction.created", interaction: { id: "i1", status: "in_progress" } },
        { event_type: "interaction.status_update", status: "in_progress" },
        { event_type: "step.start", index: 0, step: { type: "thought" } },
        {
          event_type: "step.delta",
          index: 0,
          delta: { type: "thought_summary", content: { type: "text", text: "**Planning**" } },
        },
        { event_type: "step.delta", index: 1, delta: { type: "text", text: '{"steps":["one"],' } },
        { event_type: "step.delta", index: 1, delta: { type: "text", text: '"quantity":null}' } },
        {
          event_type: "interaction.completed",
          interaction: {
            id: "i1",
            status: "completed",
            usage: {
              total_input_tokens: 1000,
              total_cached_tokens: 600,
              total_output_tokens: 300,
              total_thought_tokens: 700,
            },
          },
        }
      )
    )
    const onReasoning = vi.fn()
    const onText = vi.fn()
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    const result = await model.structured("system", "prompt", schema, { onReasoning, onText })
    expect(result.data).toEqual({ steps: ["one"], quantity: null })
    expect(onReasoning).toHaveBeenCalledWith("**Planning**")
    expect(onText).toHaveBeenCalledWith('{"steps":["one"],')
    expect(result.usage).toMatchObject({
      calls: 1,
      inputTokens: 1000,
      cachedInputTokens: 600,
      cacheWriteTokens: 0,
      outputTokens: 300,
      thinkingTokens: 700,
    })
    expect(result.usage.firstChunkMs).toBeGreaterThanOrEqual(0)
    expect(result.usage.firstTokenMs).toBeGreaterThanOrEqual(0)
    const [params, options] = interactionsCreate.mock.calls[0]
    expect(params).toMatchObject({
      model: "gemini-helium",
      system_instruction: "system",
      input: "prompt",
      store: false,
      stream: true,
      response_format: {
        type: "text",
        mime_type: "application/json",
      },
      generation_config: {
        max_output_tokens: 32768,
        thinking_level: "low",
        thinking_summaries: "auto",
      },
    })
    expect(params.response_format.schema.properties.steps).toMatchObject({
      minItems: 1,
      description: "Ordered cooking steps.",
    })
    expect(params.response_format.schema.properties.steps).not.toHaveProperty("maxItems")
    expect(params.response_format.schema.properties.quantity).toMatchObject({
      description: "Adjusted quantity.",
    })
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })

  it("omits thinking options when no Gemini setting is configured", async () => {
    interactionsCreate.mockResolvedValue(streamOf(...geminiDone('{"steps":["one"],"quantity":1}')))
    const model = createDraftingModel(modelConfig("gemini-helium", null), "key")
    const result = await model.structured("system", "prompt", schema)
    expect(result.data).toEqual({ steps: ["one"], quantity: 1 })
    expect(interactionsCreate.mock.calls[0][0].generation_config).toEqual({
      max_output_tokens: 32768,
    })
  })

  it("passes the zod schema to Claude, caches its system prompt and leaves its thinking tokens unknown", async () => {
    chat.mockReturnValue(
      streamOf(
        ...claudeDone(
          { steps: ["one"], quantity: 2 },
          {
            promptTokens: 1500,
            promptTokensDetails: { cachedTokens: 1000, cacheWriteTokens: 200 },
            completionTokens: 20,
          }
        )
      )
    )
    const model = createDraftingModel(modelConfig("claude-sonnet-5-5", null), "key")
    const result = await model.structured("system", "prompt", schema)
    expect(chat.mock.calls[0][0].outputSchema).toBe(schema)
    expect(chat.mock.calls[0][0]).not.toHaveProperty("reasoning")
    expect(chat.mock.calls[0][0].modelOptions).toEqual({ max_tokens: 32000 })
    expect(chat.mock.calls[0][0].systemPrompts).toEqual([
      { content: "system", metadata: { cache_control: { type: "ephemeral" } } },
    ])
    expect(result.usage).toMatchObject({
      inputTokens: 1500,
      cachedInputTokens: 1000,
      cacheWriteTokens: 200,
      thinkingTokens: null,
    })
  })

  it.each([
    ["429", "RESOURCE_EXHAUSTED", ModelBusyError],
    ["529", "overloaded_error", ModelBusyError],
    ["400", "invalid argument", ModelCallError],
  ])("maps a Gemini SSE error event (%s %s)", async (code, message, errorClass) => {
    interactionsCreate.mockResolvedValue(
      streamOf({ event_type: "error", error: { code, message } })
    )
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    await expect(model.structured("s", "p", schema)).rejects.toBeInstanceOf(errorClass)
  })

  it.each([
    ["429 rate limit exceeded", ModelBusyError],
    ["500 internal error", ModelCallError],
  ])("maps a thrown Gemini request error (%s)", async (message, errorClass) => {
    interactionsCreate.mockRejectedValue(new Error(message))
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    await expect(model.structured("s", "p", schema)).rejects.toBeInstanceOf(errorClass)
  })

  it("maps a failed interaction status to ModelCallError", async () => {
    interactionsCreate.mockResolvedValue(
      streamOf({
        event_type: "interaction.completed",
        interaction: { id: "i1", status: "failed" },
      })
    )
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    await expect(model.structured("s", "p", schema)).rejects.toBeInstanceOf(ModelCallError)
  })

  it("rejects empty, malformed JSON or schema-invalid Gemini results", async () => {
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    interactionsCreate.mockResolvedValue(
      streamOf({
        event_type: "interaction.completed",
        interaction: { id: "i1", status: "completed" },
      })
    )
    await expect(model.structured("s", "p", schema)).rejects.toThrow(/stopped before finishing/)
    interactionsCreate.mockResolvedValue(streamOf(...geminiDone('{"steps":["one"')))
    await expect(model.structured("s", "p", schema)).rejects.toThrow(/stopped before finishing/)
    interactionsCreate.mockResolvedValue(streamOf(...geminiDone('{"steps":[],"quantity":-1}')))
    await expect(model.structured("s", "p", schema)).rejects.toThrow(/incomplete draft/)
  })

  it("aborts the Gemini interaction when the caller's signal aborts", async () => {
    const caller = new AbortController()
    interactionsCreate.mockImplementation((_params: unknown, options: { signal: AbortSignal }) =>
      (async function* () {
        caller.abort(new DOMException("gone", "AbortError"))
        expect(options.signal.aborted).toBe(true)
        yield {
          event_type: "interaction.completed",
          interaction: { id: "i1", status: "cancelled" },
        }
      })()
    )
    const model = createDraftingModel(modelConfig("gemini-helium", "low"), "key")
    await expect(model.structured("s", "p", schema, { signal: caller.signal })).rejects.toThrow(
      "gone"
    )
  })
})

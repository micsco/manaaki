import { describe, expect, it } from "vitest"

import { parsePipeline } from "./index"

describe("parsePipeline", () => {
  it("reads single, repair and structured pipelines, with an optional escalation model", () => {
    expect(parsePipeline("repair/gemini:low")).toMatchObject({
      kind: "repair",
      model: { provider: "gemini", model: "gemini-helium", setting: "low" },
      label: "repair gemini low",
    })
    expect(parsePipeline("structured/gemini-3.8-flash:low>claude-sonnet-5-5")).toMatchObject({
      kind: "structured",
      model: { provider: "gemini", model: "gemini-3.8-flash", setting: "low" },
      escalate: { provider: "claude", model: "claude-sonnet-5-5" },
      label: "structured 3.8-flash low › sonnet",
    })
    expect(parsePipeline("verified/gemini-helium:low>claude-sonnet-5-5")).toMatchObject({
      kind: "verified",
      model: { provider: "gemini", model: "gemini-helium", setting: "low" },
      escalate: { provider: "claude", model: "claude-sonnet-5-5" },
      label: "verified helium low › sonnet",
    })
    expect(parsePipeline("adaptive/gemini-helium>claude-sonnet-5-5")).toMatchObject({
      kind: "adaptive",
      model: { provider: "gemini", model: "gemini-helium" },
      escalate: { provider: "claude", model: "claude-sonnet-5-5" },
      label: "adaptive helium › sonnet",
    })
    expect(parsePipeline("structured/claude-haiku-5-5")).toMatchObject({
      escalate: null,
      label: "structured haiku",
    })
  })

  it("rejects unknown pipelines and models", () => {
    expect(() => parsePipeline("tools/gemini")).toThrow(/Unknown pipeline/)
    expect(() => parsePipeline("single/gpt-9")).toThrow(/Unknown model/)
  })
})

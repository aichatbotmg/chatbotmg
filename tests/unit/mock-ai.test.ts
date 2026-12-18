import { describe, expect, it } from "vitest";

import { MOCK_RESPONSE_PREFIX, MockChatProvider, MockEmbeddingProvider } from "@/lib/ai/mock";

const request = {
  system: "You are a test assistant.",
  messages: [{ role: "user" as const, content: "Tell me about Bhaavbhumi" }],
  maxOutputTokens: 100,
};

describe("MockChatProvider", () => {
  it("labels every response as mock", async () => {
    const result = await new MockChatProvider().generate(request);
    expect(result.isMock).toBe(true);
    expect(result.text.startsWith(MOCK_RESPONSE_PREFIX)).toBe(true);
    expect(result.usage.outputTokens).toBeGreaterThan(0);
  });

  it("streams the same text it returns", async () => {
    const gen = new MockChatProvider().stream(request);
    let streamed = "";
    let step = await gen.next();
    while (!step.done) {
      streamed += step.value;
      step = await gen.next();
    }
    expect(streamed).toBe(step.value.text);
  });

  it("honours cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new MockChatProvider().generate({ ...request, signal: controller.signal }),
    ).rejects.toThrow();
  });
});

describe("MockEmbeddingProvider", () => {
  const provider = new MockEmbeddingProvider(1536);
  const cosine = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);

  it("returns deterministic unit vectors of the configured dimension", async () => {
    const [a, b] = await provider.embed(["Mangalam City plots", "Mangalam City plots"]);
    expect(a).toHaveLength(1536);
    expect(a).toEqual(b);
    expect(Math.hypot(...(a ?? []))).toBeCloseTo(1, 6);
  });

  it("scores texts sharing words above unrelated texts", async () => {
    const [q, related, unrelated] = await provider.embed([
      "villa clubhouse Bhaavbhumi",
      "Bhaavbhumi clubhouse details",
      "railway station timetable",
    ]);
    expect(cosine(q!, related!)).toBeGreaterThan(cosine(q!, unrelated!));
  });

  it("tokenises Devanagari text", async () => {
    const [v] = await provider.embed(["प्लॉट की कीमत"]);
    expect(v!.some((x) => x !== 0)).toBe(true);
  });
});

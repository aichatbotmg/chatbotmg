import { describe, expect, it } from "vitest";

import { classifyLevel0, isShortFollowUp, wantsLeadForm } from "@/features/chat/router";
import { detectGap, estimateCostUsd } from "@/features/chat/sessions";
import {
  isReasonableVisitDate,
  leadRequestSchema,
  normalizeIndianMobile,
} from "@/features/leads/lead";
import { googleThinkingOptions } from "@/lib/ai/factory";

describe("Level 0 router fixes", () => {
  it.each([
    ["Do you have office space for sale?", null],
    ["any office space available", null],
    ["mail me the brochure", null],
    ["whatsapp brochure bhejo", null],
    ["Call me back please", "lead_request"],
    ["I want to book a site visit", "lead_request"],
    ["mujhe baat karni hai sales se", "lead_request"],
    ["thank you so much", "thanks"],
    ["ok thanks", "thanks"],
    ["what is your whatsapp number", "contact"],
    ["your office address?", "contact"],
  ])("%s -> %s", (message, intent) => {
    expect(classifyLevel0(message)).toBe(intent);
  });

  it("offers the lead form inside longer questions too", () => {
    expect(wantsLeadForm("What is the plot size in Bhaavbhumi? I want to visit the site")).toBe(
      true,
    );
    expect(wantsLeadForm("What is the plot size in Bhaavbhumi?")).toBe(false);
  });

  it("detects short follow-ups", () => {
    expect(isShortFollowUp("and the price?")).toBe(true);
    expect(
      isShortFollowUp("What amenities does Mangalam City have for children and seniors?"),
    ).toBe(false);
  });
});

describe("leads", () => {
  it.each([
    ["98765 43210", "+919876543210"],
    ["+91 98765-43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["0091 9876543210", "+919876543210"],
    ["12345 67890", null],
    ["98765", null],
  ])("normalises %s", (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it("requires consent and rejects unknown fields", () => {
    const base = { site: "s", idempotencyKey: "k".repeat(20), name: "A", mobile: "9876543210" };
    expect(leadRequestSchema.safeParse({ ...base, consent: true }).success).toBe(true);
    expect(leadRequestSchema.safeParse({ ...base, consent: false }).success).toBe(false);
    expect(
      leadRequestSchema.safeParse({ ...base, consent: true, status: "converted" }).success,
    ).toBe(false);
  });

  it("accepts visit dates from today up to 90 days", () => {
    const now = new Date("2026-12-19T06:00:00Z");
    expect(isReasonableVisitDate("2026-12-19", now)).toBe(true);
    expect(isReasonableVisitDate("2026-12-18", now)).toBe(false);
    expect(isReasonableVisitDate("2027-06-01", now)).toBe(false);
  });
});

describe("usage and gaps", () => {
  it("estimates cost with cached input priced separately", () => {
    const price = {
      id: "p",
      inputPerMillion: 0.1,
      outputPerMillion: 0.4,
      cachedInputPerMillion: 0.025,
    };
    expect(
      estimateCostUsd(price, { inputTokens: 3000, outputTokens: 200, cachedInputTokens: 1000 }),
    ).toBeCloseTo((2000 * 0.1 + 1000 * 0.025 + 200 * 0.4) / 1e6, 9);
    expect(estimateCostUsd(null, { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 })).toBe(
      null,
    );
  });

  it("flags answers the knowledge could not support", () => {
    expect(detectGap("The price is not available yet; our sales team can help.", true)).toBe(
      "low_confidence",
    );
    expect(detectGap("I can only help with Mahavir Group and its projects.", true)).toBe(
      "out_of_scope",
    );
    expect(detectGap("Bhaavbhumi has 4 and 6 BHK villas.", true)).toBeNull();
    expect(detectGap("Anything", false)).toBe("no_knowledge");
  });
});

describe("Gemini thinking settings (fast answers)", () => {
  const level = (id: string, l: Parameters<typeof googleThinkingOptions>[1]) =>
    (googleThinkingOptions(id, l)?.google as { thinkingConfig?: Record<string, unknown> })
      ?.thinkingConfig;

  it("uses the lowest supported level per model", () => {
    expect(level("gemini-3.5-flash-lite", "minimal")).toMatchObject({ thinkingLevel: "minimal" });
    expect(level("gemini-3.8-flash", "minimal")).toMatchObject({ thinkingLevel: "low" });
    expect(level("gemini-2.5-flash", "off")).toMatchObject({ thinkingBudget: 0 });
    expect(level("gemini-2.5-pro", "off")).toMatchObject({ thinkingBudget: 128 });
    expect(googleThinkingOptions("gemini-2.0-flash", "minimal")).toBeUndefined();
  });
});

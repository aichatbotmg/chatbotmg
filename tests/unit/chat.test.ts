import { generateText } from "ai";
import { describe, expect, it } from "vitest";

import { buildSystemPrompt } from "@/features/chat/prompt";
import { classifyLevel0 } from "@/features/chat/router";
import { chunkMarkdown } from "@/features/knowledge/chunking";
import { detectLanguage, normalizeText } from "@/features/knowledge/normalize";
import { toOrTsQuery } from "@/features/retrieval/queries";
import { MOCK_RESPONSE_PREFIX, createMockChatModel } from "@/lib/ai/mock";

describe("Level 0 router", () => {
  it.each([
    ["hi", "greeting"],
    ["Namaste ji", "greeting"],
    ["contact number", "contact"],
    ["office address kya hai", "contact"],
    ["Which projects do you have?", "project_list"],
    ["chutiya", "abusive"],
  ])("%s -> %s", (message, intent) => {
    expect(classifyLevel0(message)).toBe(intent);
  });

  it("does not short-circuit real questions", () => {
    expect(classifyLevel0("hi, what is the price of a plot in Mangalam City?")).toBeNull();
    expect(classifyLevel0("call me about Bhaavbhumi villa price")).toBeNull();
    // An angry complaint is a legitimate enquiry, not pure abuse.
    expect(
      classifyLevel0(
        "this is a damn delay in possession of my Suncity bungalow, when will it be ready?",
      ),
    ).toBeNull();
  });
});

describe("text utilities", () => {
  it("normalises and detects language", () => {
    expect(normalizeText("  Bhaav-Bhumi!! ")).toBe("bhaav bhumi");
    expect(detectLanguage("प्लॉट की कीमत क्या है")).toBe("hi");
    expect(detectLanguage("plot ka rate kya hai")).toBe("hinglish");
    expect(detectLanguage("What is the plot size?")).toBe("en");
  });

  it("builds safe OR keyword queries", () => {
    expect(toOrTsQuery("Club-house & 'gym'")).toBe("'club' | 'house' | 'gym'");
    expect(toOrTsQuery("!!")).toBeNull();
  });

  it("chunks Markdown by headings with a self-describing path", () => {
    const chunks = chunkMarkdown(
      "<!-- note -->\n# Bhaavbhumi\n\nIntro.\n\n## Amenities\n\nClubhouse and gym.",
      "Bhaavbhumi",
    );
    expect(chunks.map((c) => c.headingPath.join(" > "))).toEqual([
      "Bhaavbhumi",
      "Bhaavbhumi > Amenities",
    ]);
    expect(chunks[1]!.content).toContain("Bhaavbhumi > Amenities\n\nClubhouse");
    expect(chunks.some((c) => c.content.includes("note"))).toBe(false);
  });
});

describe("prompt and mock model", () => {
  it("embeds knowledge as data with strict rules", () => {
    const prompt = buildSystemPrompt({
      assistantName: "A",
      siteFocus: null,
      knowledge: "FACT",
      includesPreliminary: false,
    });
    expect(prompt).toContain("<knowledge>\nFACT\n</knowledge>");
    expect(prompt).toContain("Never invent or estimate prices");
  });

  it("mock model echoes only retrieved knowledge, clearly labelled", async () => {
    const { text } = await generateText({
      model: createMockChatModel(),
      system: "rules\n<knowledge>\n- Amenities: Clubhouse\n</knowledge>",
      prompt: "Does it have a clubhouse?",
    });
    expect(text.startsWith(MOCK_RESPONSE_PREFIX)).toBe(true);
    expect(text).toContain("Clubhouse");
  });
});

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseCsv, parseCsvRecords } from "@/features/knowledge/csv";
import { projectFileSchema, unitTypesFileSchema } from "@/features/knowledge/file-schemas";
import { validateKnowledgeBase } from "@/features/knowledge/validate";

function tempKb(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "kb-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

const template = (name: string) =>
  readFileSync(join("knowledge-base/templates/project", name), "utf8");

describe("repository knowledge base", () => {
  it("validates with no errors", () => {
    const { files, issues } = validateKnowledgeBase();
    expect(files).toBeGreaterThan(10);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
  });

  it("keeps website-derived knowledge preliminary, unverified and unapproved", () => {
    for (const slug of ["mangalam-city", "bhaavbhumi", "suncity-extension", "city-centre"]) {
      const file = JSON.parse(
        readFileSync(`knowledge-base/preliminary/projects/${slug}/project.json`, "utf8"),
      );
      expect(file.meta.knowledgeTier).toBe("preliminary");
      expect(file.meta.approvalStatus).toBe("pending");
      expect(file.meta.sourceUrls[0]).toMatch(/^https:\/\/mahavirgroupindia\.com\//);
      expect(file.project.verificationStatus).toBe("unverified");
      expect(file.project.legal.reraVerificationStatus).not.toBe("verified");
    }
  });

  it("flags the duplicated City Centre RERA number as conflicting", () => {
    const file = JSON.parse(
      readFileSync("knowledge-base/preliminary/projects/city-centre/project.json", "utf8"),
    );
    expect(file.project.legal.reraVerificationStatus).toBe("conflicting");
  });
});

describe("validator catches bad data", () => {
  it("rejects a project whose slug does not match its folder", () => {
    const project = template("project.json"); // slug: example-project
    const root = tempKb({ "approved/projects/other-name/project.json": project });
    const { issues } = validateKnowledgeBase(root);
    expect(issues.some((i) => i.message.includes("does not match folder"))).toBe(true);
  });

  it("rejects pricing where max < min and missing dates", () => {
    const root = tempKb({
      "projects/x/pricing.csv":
        "unit_type_id,price_min_inr,price_max_inr,price_basis,inclusions_note,effective_from,valid_until,verification_status,source_url\n" +
        "plot-a,2000000,1000000,total,,2026-01-01,,verified,\n" +
        "plot-b,1000000,,total,,,,verified,\n",
    });
    const messages = validateKnowledgeBase(root)
      .issues.map((i) => i.message)
      .join("\n");
    expect(messages).toContain("price_max_inr must be >= price_min_inr");
    expect(messages).toContain("row 3 effective_from");
  });

  it("rejects CSV rows with the wrong number of columns", () => {
    const root = tempKb({ "projects/x/availability.csv": "unit_type_id,availability\nplot-a\n" });
    expect(validateKnowledgeBase(root).issues[0]?.message).toContain("expected 2 columns");
  });

  it("flags unrecognised files as warnings", () => {
    const root = tempKb({ "projects/x/notes.txt": "hello" });
    expect(validateKnowledgeBase(root).issues[0]?.level).toBe("warning");
  });

  it("rejects knowledge whose tier does not match its folder", () => {
    const root = tempKb({
      "preliminary/projects/example-project/project.json": template("project.json"),
    });
    expect(validateKnowledgeBase(root).issues[0]?.message).toContain("does not match folder");
  });

  it("never allows preliminary knowledge to be marked approved", () => {
    const data = JSON.parse(template("project.json"));
    data.meta.knowledgeTier = "preliminary";
    data.meta.approvalStatus = "approved";
    data.meta.approvedBy = "someone";
    expect(projectFileSchema.safeParse(data).success).toBe(false);
  });

  it("requires a registration number for verified RERA status", () => {
    const data = JSON.parse(template("project.json"));
    data.project.legal.reraVerificationStatus = "verified";
    expect(projectFileSchema.safeParse(data).success).toBe(false);
  });

  it("refuses published knowledge that is not approved", () => {
    const data = JSON.parse(template("project.json"));
    data.meta.publicationStatus = "published";
    expect(projectFileSchema.safeParse(data).success).toBe(false);
  });

  it("requires an area unit whenever an area is given", () => {
    const data = JSON.parse(template("unit-types.json"));
    data.unitTypes[0].plotArea = 1200;
    expect(unitTypesFileSchema.safeParse(data).success).toBe(false);
    data.unitTypes[0].areaUnit = "sqft";
    expect(unitTypesFileSchema.safeParse(data).success).toBe(true);
  });
});

describe("CSV parser", () => {
  it("handles quotes, escaped quotes, commas and CRLF", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });

  it("strips a UTF-8 BOM (Excel exports) and keeps Devanagari", () => {
    const { headers, records } = parseCsvRecords("\uFEFFname,city\nमंगलम,रायपुर\n");
    expect(headers).toEqual(["name", "city"]);
    expect(records[0]).toEqual({ name: "मंगलम", city: "रायपुर" });
  });

  it("rejects unterminated quotes", () => {
    expect(() => parseCsv('a,"b\n')).toThrow();
  });
});

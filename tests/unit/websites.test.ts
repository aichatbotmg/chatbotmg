import { describe, expect, it } from "vitest";

import { resolveTrustedHostOrigin, isHostToEmbedMessage } from "@/features/embed/protocol";
import { findWebsiteConfig, listWebsiteConfigs } from "@/features/websites/registry";
import { originSchema, toPublicWebsiteConfig } from "@/features/websites/schema";
import { buildCsp, frameAncestorsFor } from "@/lib/security/headers";

describe("website registry", () => {
  it("has unique site keys", () => {
    const keys = listWebsiteConfigs().map((c) => c.siteKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("marks all development branding as placeholder (no invented brand colours)", () => {
    for (const c of listWebsiteConfigs()) expect(c.branding.isPlaceholder).toBe(true);
  });

  it("serves the dev-only demo site only in development and test", () => {
    expect(findWebsiteConfig("demo-local", "development")).toBeDefined();
    expect(findWebsiteConfig("demo-local", "production")).toBeUndefined();
  });

  it("does not serve inactive or unknown sites, and rejects malformed keys", () => {
    expect(findWebsiteConfig("mangalam-city", "development")).toBeUndefined(); // inactive until domains configured
    expect(findWebsiteConfig("nope", "development")).toBeUndefined();
    expect(findWebsiteConfig("../admin", "development")).toBeUndefined();
  });

  it("public config omits allowed origins and internal flags", () => {
    const site = findWebsiteConfig("mahavir-main", "production");
    expect(site).toBeDefined();
    const pub = toPublicWebsiteConfig(site!) as Record<string, unknown>;
    expect(pub.allowedOrigins).toBeUndefined();
    expect(pub.devOnly).toBeUndefined();
  });
});

describe("origin handling", () => {
  it("accepts exact origins only", () => {
    expect(originSchema.safeParse("https://www.example.com").success).toBe(true);
    expect(originSchema.safeParse("https://www.example.com/").success).toBe(false);
    expect(originSchema.safeParse("https://*.example.com").success).toBe(false);
    expect(originSchema.safeParse("javascript:alert(1)").success).toBe(false);
  });

  it("trusts a host origin only if allow-listed", () => {
    const allowed = ["https://a.example"];
    expect(resolveTrustedHostOrigin("https://a.example", allowed)).toBe("https://a.example");
    expect(resolveTrustedHostOrigin("https://evil.example", allowed)).toBeNull();
    expect(resolveTrustedHostOrigin(["https://a.example"], allowed)).toBeNull();
  });

  it("validates host-to-embed messages", () => {
    expect(
      isHostToEmbedMessage({
        source: "mahavir-chat",
        version: 1,
        type: "host-context",
        pageUrl: "https://a/b",
      }),
    ).toBe(true);
    expect(
      isHostToEmbedMessage({ source: "other", version: 1, type: "host-context", pageUrl: "x" }),
    ).toBe(false);
    expect(isHostToEmbedMessage(null)).toBe(false);
  });

  it("builds frame-ancestors that deny framing when no origins are configured", () => {
    expect(frameAncestorsFor([])).toBe("frame-ancestors 'none'");
    expect(buildCsp(frameAncestorsFor(["https://a.example"]))).toContain(
      "frame-ancestors https://a.example",
    );
  });
});

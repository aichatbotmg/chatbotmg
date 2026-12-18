import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseServerEnv } from "@/lib/env/schema";

function readExample(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(".env.example", "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match?.[1]) env[match[1]] = match[2] ?? "";
  }
  return env;
}

describe(".env.example", () => {
  it("is a valid local development configuration as shipped", () => {
    const env = parseServerEnv({ NODE_ENV: "development", ...readExample() });
    expect(env.isMock).toBe(true);
  });

  it("documents every variable the schema reads", () => {
    const source = readFileSync("src/lib/env/schema.ts", "utf8");
    const schemaVars = new Set([...source.matchAll(/^\s{2}([A-Z][A-Z0-9_]+):/gm)].map((m) => m[1]));
    const documented = readFileSync(".env.example", "utf8");
    for (const name of schemaVars) {
      if (name === "NODE_ENV" || name === "VERCEL_ENV") continue; // set by the platform
      expect(documented, `${name} missing from .env.example`).toContain(name);
    }
  });
});

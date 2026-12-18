import { DEV_WEBSITE_CONFIGS } from "@/config/websites.dev";
import type { AppEnv } from "@/lib/env/schema";

import { siteKeySchema, websiteConfigSchema, type WebsiteConfig } from "./schema";

const validated: readonly WebsiteConfig[] = DEV_WEBSITE_CONFIGS.map((c) =>
  websiteConfigSchema.parse(c),
);

/**
 * Resolve an active website configuration by its public key.
 *
 * Phase 1: reads the validated development seed. Phase 3+ replaces the data source with the
 * `websites` table (cached, invalidated on admin changes) while keeping this signature.
 * Returns undefined for unknown, inactive or (outside development) dev-only sites.
 */
export function findWebsiteConfig(siteKey: string, appEnv: AppEnv): WebsiteConfig | undefined {
  if (!siteKeySchema.safeParse(siteKey).success) return undefined;
  const config = validated.find((c) => c.siteKey === siteKey);
  if (!config || !config.isActive) return undefined;
  if (config.devOnly && appEnv !== "development" && appEnv !== "test") return undefined;
  return config;
}

export function listWebsiteConfigs(): readonly WebsiteConfig[] {
  return validated;
}

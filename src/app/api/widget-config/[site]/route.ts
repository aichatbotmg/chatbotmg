import { toPublicWebsiteConfig } from "@/features/websites/schema";
import { findWebsiteConfig } from "@/features/websites/registry";
import { getServerEnv } from "@/lib/env/server";

/**
 * Public, non-secret launcher configuration for the loader script.
 * CORS is granted only to the site's own allowed origins. This is not authentication;
 * it only keeps other websites from reading the configuration from a browser.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/widget-config/[site]">) {
  const { site } = await ctx.params;
  const env = getServerEnv();
  const config = findWebsiteConfig(site, env.appEnv);
  if (!config) {
    return Response.json({ error: "unknown_site" }, { status: 404 });
  }

  const headers = new Headers({
    "Cache-Control": "public, max-age=60, stale-while-revalidate=600",
    Vary: "Origin",
  });
  const origin = request.headers.get("origin");
  if (origin && config.allowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return Response.json({ config: toPublicWebsiteConfig(config), mock: env.isMock }, { headers });
}

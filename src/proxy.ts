import { NextResponse, type NextRequest } from "next/server";

import { findWebsiteConfig } from "@/features/websites/registry";
import { parseServerEnv, type ServerEnv } from "@/lib/env/schema";
import { buildCsp, frameAncestorsFor } from "@/lib/security/headers";

/**
 * Applies a per-website `frame-ancestors` policy to the chat iframe so only the site's
 * approved origins can embed it. Unknown or inactive sites are not framable at all.
 *
 * The browser enforces frame-ancestors, so this check holds even if someone copies the
 * loader script onto an unapproved domain. It is not an API authentication mechanism.
 */
let env: ServerEnv | undefined;

export function proxy(request: NextRequest) {
  const siteKey = request.nextUrl.pathname.split("/")[2] ?? "";
  env ??= parseServerEnv(process.env);
  const site = findWebsiteConfig(siteKey, env.appEnv);

  if (!site) {
    // Unknown, inactive or dev-only (outside development) sites: plain 404, never framable.
    return new NextResponse("Not found", {
      status: 404,
      headers: {
        "Content-Security-Policy": buildCsp(frameAncestorsFor([])),
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", buildCsp(frameAncestorsFor(site.allowedOrigins)));
  return response;
}

export const config = {
  matcher: "/embed/:path*",
};

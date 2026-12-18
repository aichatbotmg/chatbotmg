import { connection } from "next/server";

import { publicEnvSummary } from "@/lib/env/schema";
import { getServerEnv } from "@/lib/env/server";

/** Liveness check. Exposes no secrets, only mode and which optional services are configured. */
export async function GET() {
  await connection(); // evaluate per request, never prerendered at build time
  const env = getServerEnv();
  return Response.json(
    { status: "ok", ...publicEnvSummary(env), time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

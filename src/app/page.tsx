import { connection } from "next/server";
import { Suspense } from "react";

import { getServerEnv } from "@/lib/env/server";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-16">
      <h1 className="text-2xl font-semibold">Mahavir Group AI Assistant Platform</h1>
      <p className="text-gray-600">
        This application serves the embeddable chat widget. Host websites integrate it with a single
        script tag; see docs/integration/widget-integration.md.
      </p>
      <Suspense fallback={<p className="text-sm text-gray-500">Checking configuration…</p>}>
        <ModeNotice />
      </Suspense>
    </main>
  );
}

async function ModeNotice() {
  await connection();
  const env = getServerEnv();
  if (!env.isMock) return <p className="text-sm text-gray-600">Environment: {env.appEnv}</p>;
  return (
    <p
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    >
      <strong>Development mock mode.</strong> AI, database and retrieval are simulated. Nothing
      shown by this instance is real company information.
    </p>
  );
}

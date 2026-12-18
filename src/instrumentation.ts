/**
 * Runs once when a Next.js server instance starts, before it handles requests.
 * Validating here means a production server configured for mock mode (or missing
 * required credentials) refuses to start rather than serving customers.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getServerEnv } = await import("./lib/env/server");
    const env = getServerEnv();
    if (env.isMock) {
      console.warn(
        "[mahavir-chatbot] MOCK DEVELOPMENT MODE: AI, database and retrieval are simulated. " +
          "Responses are not real company information.",
      );
    }
  }
}

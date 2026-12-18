/**
 * Messages exchanged between the host-page loader (public/widget.js) and the chat iframe.
 * Both sides validate `event.origin` and `event.source` before acting on a message.
 * Keep this in sync with the constants in public/widget.js.
 */
export const EMBED_MESSAGE_SOURCE = "mahavir-chat";
export const EMBED_PROTOCOL_VERSION = 1;

export type EmbedToHostMessage =
  | { source: typeof EMBED_MESSAGE_SOURCE; version: 1; type: "ready" }
  | { source: typeof EMBED_MESSAGE_SOURCE; version: 1; type: "close" }
  | { source: typeof EMBED_MESSAGE_SOURCE; version: 1; type: "minimise" };

export type HostToEmbedMessage = {
  source: typeof EMBED_MESSAGE_SOURCE;
  version: 1;
  type: "host-context";
  /** Page the visitor is on; used later for lead source tracking. */
  pageUrl: string;
};

export function isHostToEmbedMessage(value: unknown): value is HostToEmbedMessage {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.source === EMBED_MESSAGE_SOURCE &&
    v.version === EMBED_PROTOCOL_VERSION &&
    v.type === "host-context" &&
    typeof v.pageUrl === "string" &&
    v.pageUrl.length <= 2048
  );
}

/** Returns the host origin only if it is one of the site's exact allowed origins. */
export function resolveTrustedHostOrigin(
  requested: unknown,
  allowedOrigins: readonly string[],
): string | null {
  return typeof requested === "string" && allowedOrigins.includes(requested) ? requested : null;
}

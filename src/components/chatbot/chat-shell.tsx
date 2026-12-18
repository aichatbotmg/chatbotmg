"use client";

import { useCallback, useEffect, useState } from "react";

import {
  EMBED_MESSAGE_SOURCE,
  isHostToEmbedMessage,
  type EmbedToHostMessage,
} from "@/features/embed/protocol";
import type { PublicWebsiteConfig } from "@/features/websites/schema";

interface ChatShellProps {
  config: PublicWebsiteConfig;
  /** Validated parent origin, or null when opened directly / from an unapproved origin. */
  hostOrigin: string | null;
  isMock: boolean;
}

/**
 * Phase 1 chat window shell. Layout, branding and host communication only; the
 * conversation engine (routing, retrieval, streaming) is implemented in Phases 4-5.
 */
export function ChatShell({ config, hostOrigin, isMock }: ChatShellProps) {
  const [hostPageUrl, setHostPageUrl] = useState<string | null>(null);

  const postToHost = useCallback(
    (type: EmbedToHostMessage["type"]) => {
      if (!hostOrigin || window.parent === window) return;
      const message: EmbedToHostMessage = { source: EMBED_MESSAGE_SOURCE, version: 1, type };
      window.parent.postMessage(message, hostOrigin);
    },
    [hostOrigin],
  );

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!hostOrigin || event.origin !== hostOrigin || event.source !== window.parent) return;
      if (isHostToEmbedMessage(event.data)) setHostPageUrl(event.data.pageUrl);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") postToHost("close");
    }
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown);
    postToHost("ready");
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [hostOrigin, postToHost]);

  const { branding } = config;

  return (
    <div className="flex h-dvh flex-col bg-white text-gray-900">
      <header
        className="flex items-center justify-between gap-3 px-4 py-3"
        style={{ backgroundColor: branding.primaryColor, color: branding.primaryTextColor }}
      >
        <h1 className="truncate text-base font-semibold">{config.displayName}</h1>
        {hostOrigin ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => postToHost("minimise")}
              className="rounded px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              aria-label="Minimise chat"
            >
              &#8211;
            </button>
            <button
              type="button"
              onClick={() => postToHost("close")}
              className="rounded px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              aria-label="Close chat"
            >
              &#10005;
            </button>
          </div>
        ) : null}
      </header>

      {isMock ? (
        <p
          role="status"
          className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          Development mock mode: responses are simulated and are not real company information.
        </p>
      ) : null}

      <main className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-gray-100 px-4 py-3 text-sm leading-relaxed">
          {config.welcomeMessage}
        </div>
        {config.suggestedQuestions.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
            {config.suggestedQuestions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  disabled
                  className="rounded-full border border-gray-300 px-3 py-1.5 text-xs text-gray-700 disabled:opacity-60"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </main>

      <footer className="border-t border-gray-200 p-3">
        <form className="flex gap-2" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="chat-input" className="sr-only">
            Type your message
          </label>
          <input
            id="chat-input"
            disabled
            placeholder="Chat engine not connected yet (Phase 4)"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-50"
          />
          <button
            type="submit"
            disabled
            className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
            style={{ backgroundColor: branding.primaryColor, color: branding.primaryTextColor }}
          >
            Send
          </button>
        </form>
        {hostPageUrl === null ? null : <span hidden data-host-page-url={hostPageUrl} />}
      </footer>
    </div>
  );
}

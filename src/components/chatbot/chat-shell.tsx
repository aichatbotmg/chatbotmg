"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LeadForm, type LeadFormHint } from "./lead-form";
import { MessageContent } from "./message-content";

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

const ERROR_TEXT: Record<string, string> = {
  database_not_configured: "The assistant's knowledge database is not running yet.",
  rate_limited: "You're sending messages quickly. Please wait a moment.",
  session_limit_reached: "This conversation has reached its limit. Please start a new chat.",
  invalid_session: "Your chat session expired. Please start a new chat.",
  message_too_long: "That message is too long. Please shorten it.",
};

// One chat per iframe document, so a module-level store is sufficient. In memory only:
// no cookies or localStorage (third-party storage is often blocked inside iframes).
const sessionStore = { token: null as string | null };

async function requestSession(
  siteKey: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch("/api/chat/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ site: siteKey }),
    });
    const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    if (!res.ok || !body.token) throw new Error(body.error ?? "session_failed");
    sessionStore.token = body.token;
    return { ok: true };
  } catch (e) {
    sessionStore.token = null;
    const code = e instanceof Error ? e.message : "session_failed";
    return {
      ok: false,
      message:
        ERROR_TEXT[code] ?? "The assistant is unavailable right now. Please try again later.",
    };
  }
}

function textOf(message: UIMessage): string {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

const DEFAULT_ASSISTANT_LOGO = "/assistant-logo.png";

function AssistantLogo({ src, size, className }: { src: string; size: number; className: string }) {
  return <Image src={src} alt="" width={size} height={size} unoptimized className={className} />;
}

/** The server attaches a `data-lead-form` part when the customer asks for a call back/visit. */
function leadHintOf(message: UIMessage): LeadFormHint | null {
  for (const part of message.parts) {
    if (part.type === "data-lead-form") {
      const d = (part as { data?: Partial<LeadFormHint> }).data ?? {};
      return { projectSlug: d.projectSlug ?? null, projectName: d.projectName ?? null };
    }
  }
  return null;
}

/** Chat window: session handling, streaming conversation and host communication. */
export function ChatShell({ config, hostOrigin, isMock }: ChatShellProps) {
  const [hostPageUrl, setHostPageUrl] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [leadHint, setLeadHint] = useState<LeadFormHint | null>(null);
  const [leadFormKey, setLeadFormKey] = useState(0);
  const handledLeadMessages = useRef(new Set<string>());
  const endRef = useRef<HTMLDivElement>(null);

  const startSession = useCallback(async () => {
    const result = await requestSession(config.siteKey);
    setSessionError(result.ok ? null : result.message);
    return result.ok;
  }, [config.siteKey]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        headers: () => ({ "x-chat-session": sessionStore.token ?? "" }),
        body: () => ({ site: config.siteKey }),
      }),
    [config.siteKey],
  );
  const { messages, sendMessage, status, error, setMessages, clearError } = useChat({ transport });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    let active = true;
    void requestSession(config.siteKey).then((result) => {
      if (active) setSessionError(result.ok ? null : result.message);
    });
    return () => {
      active = false;
    };
  }, [config.siteKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, status, leadHint]);

  // Open the call-back form when the assistant offers it (once per message).
  useEffect(() => {
    const lastMessage = messages.at(-1);
    if (!lastMessage || lastMessage.role !== "assistant") return;
    const hint = leadHintOf(lastMessage);
    if (hint && !handledLeadMessages.current.has(lastMessage.id)) {
      handledLeadMessages.current.add(lastMessage.id);
      setLeadHint(hint);
      setLeadFormKey((k) => k + 1);
    }
  }, [messages]);

  const openLeadForm = useCallback(() => {
    setLeadHint({ projectSlug: null, projectName: null });
    setLeadFormKey((k) => k + 1);
  }, []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busy) return;
      if (!sessionStore.token && !(await startSession())) return;
      clearError();
      setInput("");
      await sendMessage({ text: trimmed });
    },
    [busy, clearError, sendMessage, startSession],
  );

  const restart = useCallback(async () => {
    setMessages([]);
    setLeadHint(null);
    clearError();
    await startSession();
  }, [clearError, setMessages, startSession]);

  const errorCode = error ? (/"error":"([a-z_]+)"/.exec(error.message)?.[1] ?? "") : "";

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
  const logoSrc = branding.logoUrl ?? DEFAULT_ASSISTANT_LOGO;

  return (
    <div className="flex h-dvh flex-col bg-white text-gray-900">
      <header
        className="flex items-center justify-between gap-3 px-4 py-3"
        style={{ backgroundColor: branding.primaryColor, color: branding.primaryTextColor }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <AssistantLogo
            src={logoSrc}
            size={36}
            className="h-9 w-9 shrink-0 rounded-full bg-white object-contain p-0.5 shadow-xs"
          />
          <h1 className="truncate text-base font-semibold">{config.displayName}</h1>
        </div>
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
          Development mode: AI responses are simulated ([MOCK RESPONSE]) and knowledge is
          preliminary.
        </p>
      ) : null}

      <main
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
        aria-busy={busy}
      >
        <div className="flex items-start gap-2">
          <AssistantLogo
            src={logoSrc}
            size={28}
            className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-contain"
          />
          <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-gray-100 px-4 py-3 text-sm leading-relaxed">
            {config.welcomeMessage}
          </div>
        </div>
        {messages.length === 0 && config.suggestedQuestions.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
            {config.suggestedQuestions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  disabled={busy || sessionError !== null}
                  onClick={() => void send(q)}
                  className="rounded-full border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  {q}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <div
                className="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm whitespace-pre-wrap"
                style={{ backgroundColor: branding.primaryColor, color: branding.primaryTextColor }}
              >
                {textOf(m)}
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex items-start gap-2">
              <AssistantLogo
                src={logoSrc}
                size={28}
                className="mt-0.5 h-7 w-7 shrink-0 rounded-full object-contain"
              />
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-gray-100 px-4 py-3 text-sm leading-relaxed">
                <MessageContent text={textOf(m)} />
              </div>
            </div>
          ),
        )}
        {status === "submitted" ? (
          <div className="flex gap-1 px-2 py-2" role="status" aria-label="Assistant is typing">
            <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" />
            <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:120ms]" />
            <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:240ms]" />
          </div>
        ) : null}
        {leadHint ? (
          <LeadForm
            key={leadFormKey}
            siteKey={config.siteKey}
            hint={leadHint}
            sessionToken={() => sessionStore.token}
            hostPageUrl={hostPageUrl}
            primaryColor={branding.primaryColor}
            primaryTextColor={branding.primaryTextColor}
            onClose={() => setLeadHint(null)}
          />
        ) : null}
        {sessionError || error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {sessionError ?? ERROR_TEXT[errorCode] ?? "Something went wrong. Please try again."}{" "}
            <button
              type="button"
              onClick={() => void restart()}
              className="font-semibold underline"
            >
              Start again
            </button>
          </div>
        ) : null}
        <div ref={endRef} />
      </main>

      <footer className="border-t border-gray-200 p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Type your message
          </label>
          <input
            id="chat-input"
            value={input}
            onChange={(e) => setInput(e.currentTarget.value)}
            maxLength={1000}
            autoComplete="off"
            placeholder="Ask about projects, amenities, site visits…"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base focus-visible:border-gray-500 focus-visible:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
            style={{ backgroundColor: branding.primaryColor, color: branding.primaryTextColor }}
          >
            Send
          </button>
        </form>
        <div className="mt-2 flex items-center justify-between text-[11px] text-gray-500">
          <span>AI assistant. Please confirm important details with our team.</span>
          <span className="flex shrink-0 gap-3">
            <button
              type="button"
              onClick={openLeadForm}
              disabled={sessionError !== null}
              className="font-semibold underline"
            >
              Request a call back
            </button>
            {messages.length > 0 ? (
              <button type="button" onClick={() => void restart()} className="underline">
                New chat
              </button>
            ) : null}
          </span>
        </div>
        {hostPageUrl === null ? null : <span hidden data-host-page-url={hostPageUrl} />}
      </footer>
    </div>
  );
}

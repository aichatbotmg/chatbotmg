"use client";

import { useId, useMemo, useState } from "react";

import { LEAD_CONSENT } from "@/features/leads/consent";

export interface LeadFormHint {
  projectSlug: string | null;
  projectName: string | null;
}

interface LeadFormProps {
  siteKey: string;
  hint: LeadFormHint;
  sessionToken: () => string | null;
  hostPageUrl: string | null;
  primaryColor: string;
  primaryTextColor: string;
  onClose: () => void;
}

const ERRORS: Record<string, string> = {
  invalid_mobile: "Please enter a valid 10-digit Indian mobile number.",
  consent_required: "Please tick the consent box so our team can contact you.",
  invalid_date: "Please choose a date within the next 90 days.",
  rate_limited: "Too many requests. Please try again in a few minutes.",
  invalid_session: "Your chat session expired. Please start a new chat and try again.",
};

function todayIst(offsetDays = 0): string {
  return new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** Call-back / site-visit request. Personal details never go through the AI model. */
export function LeadForm({
  siteKey,
  hint,
  sessionToken,
  hostPageUrl,
  primaryColor,
  primaryTextColor,
  onClose,
}: LeadFormProps) {
  const id = useId();
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [visit, setVisit] = useState(false);
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("flexible");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [errorText, setErrorText] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrorText(null);
    setState("sending");
    try {
      const res = await fetch("/api/chat/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-chat-session": sessionToken() ?? "" },
        body: JSON.stringify({
          site: siteKey,
          idempotencyKey,
          name,
          mobile,
          projectSlug: hint.projectSlug,
          wantsSiteVisit: visit,
          preferredDate: visit && date ? date : null,
          preferredTimeSlot: visit ? slot : null,
          message: message || undefined,
          consent,
          pageUrl: hostPageUrl,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "failed");
      setState("done");
    } catch (err) {
      const code = err instanceof Error ? err.message : "failed";
      setErrorText(ERRORS[code] ?? "Sorry, we couldn't send your request. Please try again.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div
        role="status"
        className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900"
      >
        <p className="font-semibold">Thank you, {name.split(" ")[0]}!</p>
        <p className="mt-1">
          Our sales team will contact you shortly
          {visit ? " to confirm a convenient time for your site visit" : ""}. Please note that a
          site visit is confirmed only after our team speaks with you.
        </p>
        <button type="button" onClick={onClose} className="mt-2 text-xs underline">
          Close
        </button>
      </div>
    );
  }

  const field =
    "w-full rounded-lg border border-gray-300 px-3 py-2 text-base focus-visible:border-gray-500 focus-visible:outline-none sm:text-sm";
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm"
      aria-label="Request a call back"
    >
      <div className="flex items-center justify-between">
        <p className="font-semibold">
          Request a call back{hint.projectName ? ` · ${hint.projectName}` : ""}
        </p>
        <button type="button" onClick={onClose} className="text-xs text-gray-500 underline">
          Cancel
        </button>
      </div>
      <label className="block">
        <span className="sr-only">Your name</span>
        <input
          id={`${id}-name`}
          required
          maxLength={120}
          autoComplete="name"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          className={field}
        />
      </label>
      <label className="block">
        <span className="sr-only">Mobile number</span>
        <input
          required
          inputMode="tel"
          autoComplete="tel"
          maxLength={20}
          placeholder="Mobile number (10 digits)"
          value={mobile}
          onChange={(e) => setMobile(e.currentTarget.value)}
          className={field}
        />
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          checked={visit}
          onChange={(e) => setVisit(e.currentTarget.checked)}
        />
        I would also like to request a site visit
      </label>
      {visit ? (
        <div className="flex gap-2">
          <label className="flex-1">
            <span className="block text-xs text-gray-600">Preferred date</span>
            <input
              type="date"
              min={todayIst()}
              max={todayIst(90)}
              value={date}
              onChange={(e) => setDate(e.currentTarget.value)}
              className={field}
            />
          </label>
          <label className="flex-1">
            <span className="block text-xs text-gray-600">Time</span>
            <select value={slot} onChange={(e) => setSlot(e.currentTarget.value)} className={field}>
              <option value="flexible">Any time</option>
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="evening">Evening</option>
            </select>
          </label>
        </div>
      ) : null}
      <label className="block">
        <span className="sr-only">Anything else (optional)</span>
        <textarea
          rows={2}
          maxLength={1000}
          placeholder="Anything else? e.g. budget, plot size (optional)"
          value={message}
          onChange={(e) => setMessage(e.currentTarget.value)}
          className={field}
        />
      </label>
      <label className="flex items-start gap-2 text-xs text-gray-700">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(e) => setConsent(e.currentTarget.checked)}
          className="mt-0.5"
        />
        <span>{LEAD_CONSENT.text}</span>
      </label>
      {errorText ? (
        <p role="alert" className="text-xs text-red-700">
          {errorText}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={state === "sending"}
        className="w-full rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
        style={{ backgroundColor: primaryColor, color: primaryTextColor }}
      >
        {state === "sending" ? "Sending…" : "Send request"}
      </button>
    </form>
  );
}

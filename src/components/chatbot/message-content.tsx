"use client";

import ReactMarkdown from "react-markdown";

/**
 * Renders assistant Markdown safely: raw HTML is never rendered (react-markdown escapes it by
 * default and we add no raw-HTML plugin), and only http(s)/tel/mailto links are kept.
 */
function safeUrl(url: string): string {
  return /^(https?:|tel:|mailto:)/i.test(url) ? url : "";
}

export function MessageContent({ text }: { text: string }) {
  return (
    <ReactMarkdown
      skipHtml
      urlTransform={safeUrl}
      components={{
        a: ({ href, children }) =>
          href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline underline-offset-2"
            >
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
        ul: ({ children }) => (
          <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
        ),
        ol: ({ children }) => (
          <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
        ),
        img: () => null,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}

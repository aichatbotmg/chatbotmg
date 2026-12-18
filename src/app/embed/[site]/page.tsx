import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ChatShell } from "@/components/chatbot/chat-shell";
import { resolveTrustedHostOrigin } from "@/features/embed/protocol";
import { toPublicWebsiteConfig } from "@/features/websites/schema";
import { findWebsiteConfig } from "@/features/websites/registry";
import { getServerEnv } from "@/lib/env/server";

export const metadata = { title: "Chat", robots: { index: false, follow: false } };

export default function EmbedPage(props: PageProps<"/embed/[site]">) {
  return (
    <Suspense fallback={<div className="h-dvh bg-white" aria-busy="true" />}>
      <EmbedContent {...props} />
    </Suspense>
  );
}

async function EmbedContent({ params, searchParams }: PageProps<"/embed/[site]">) {
  const [{ site }, query] = await Promise.all([params, searchParams]);
  const env = getServerEnv();
  const config = findWebsiteConfig(site, env.appEnv);
  if (!config) notFound();

  const hostOrigin = resolveTrustedHostOrigin(query.host, config.allowedOrigins);
  return (
    <ChatShell config={toPublicWebsiteConfig(config)} hostOrigin={hostOrigin} isMock={env.isMock} />
  );
}

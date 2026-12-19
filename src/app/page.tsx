import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { ChatShell } from "@/components/chatbot/chat-shell";
import { findWebsiteConfig } from "@/features/websites/registry";
import { toPublicWebsiteConfig } from "@/features/websites/schema";
import { getServerEnv } from "@/lib/env/server";

const DEFAULT_SITE_KEY = "mahavir-main";

export default function HomePage() {
  return (
    <Suspense fallback={<div className="h-dvh bg-white" aria-busy="true" />}>
      <DefaultChat />
    </Suspense>
  );
}

async function DefaultChat() {
  await connection();
  const env = getServerEnv();
  const config = findWebsiteConfig(DEFAULT_SITE_KEY, env.appEnv);
  if (!config) notFound();

  return <ChatShell config={toPublicWebsiteConfig(config)} hostOrigin={null} isMock={env.isMock} />;
}

import "server-only";

import { getServerEnv } from "@/lib/env/server";

import { createAiModels } from "./factory";
import type { AiModels } from "./types";

let models: AiModels | undefined;

export function getAiModels(): AiModels {
  models ??= createAiModels(getServerEnv());
  return models;
}

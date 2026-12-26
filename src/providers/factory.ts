import type { AppConfig } from "../config.js";
import { ConfigError } from "../errors.js";
import { InHouseAdapter } from "./inhouse.js";
import type { ModelProvider } from "./types.js";

export function createProvider(config: AppConfig): ModelProvider {
  if (config.provider === "inhouse") {
    return new InHouseAdapter(config);
  }

  throw new ConfigError("LLM_PROVIDER", `Unsupported LLM_PROVIDER: ${config.provider}`);
}

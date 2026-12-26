import { existsSync } from "node:fs";
import { loadConfig } from "../src/config.js";
import { History } from "../src/history.js";
import { runTurn } from "../src/loop.js";
import { SYSTEM_PROMPT } from "../src/prompt.js";
import { createProvider } from "../src/providers/factory.js";

async function main(): Promise<void> {
  if (!existsSync(".env")) {
    console.log("Skipping live smoke test because .env is not present.");
    return;
  }

  const config = loadConfig();
  const provider = createProvider(config);
  const history = new History();
  history.append({ role: "system", content: SYSTEM_PROMPT });

  const result = await runTurn({
    history,
    provider,
    userMessage: "Reply with the single word pong.",
    maxIterations: config.maxIterations,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
  });

  if (result.error) {
    throw new Error(result.error);
  }

  console.log("Live smoke test succeeded.");
  console.log(`stopReason=${result.stopReason}`);
  console.log(`reply=${result.text}`);
}

const code = await main().then(() => 0).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Live smoke test failed.";
  console.error(message);
  return 1;
});
process.exitCode = code;

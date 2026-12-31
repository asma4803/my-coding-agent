import { existsSync } from "node:fs";
import { loadConfig } from "../src/config.js";
import { History } from "../src/history.js";
import { runTurn } from "../src/loop.js";
import { SYSTEM_PROMPT } from "../src/prompt.js";
import { createProvider } from "../src/providers/factory.js";
import { createDefaultRegistry } from "../src/tools/registry.js";

async function main(): Promise<void> {
  if (!existsSync(".env")) {
    console.log("Skipping live smoke test because .env is not present.");
    return;
  }

  const config = loadConfig();
  const provider = createProvider(config);
  const registry = createDefaultRegistry(config.projectRoot);
  const history = new History();
  history.append({ role: "system", content: SYSTEM_PROMPT });

  const conversation = await runTurn({
    history,
    provider,
    userMessage: "Reply with the single word pong.",
    maxIterations: config.maxIterations,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    registry,
  });

  if (conversation.error) {
    throw new Error(conversation.error);
  }

  const toolHistory = new History();
  toolHistory.append({ role: "system", content: SYSTEM_PROMPT });
  const toolActivities: string[] = [];
  const toolTurn = await runTurn({
    history: toolHistory,
    provider,
    userMessage: "Read package.json with read_file and reply with only the package name.",
    maxIterations: config.maxIterations,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    registry,
    onToolActivity: (activity) => {
      toolActivities.push(`${activity.name} ${activity.detail}`);
    },
  });

  if (toolTurn.error) {
    throw new Error(toolTurn.error);
  }

  console.log("Live smoke test succeeded.");
  console.log(`conversationStop=${conversation.stopReason}`);
  console.log(`conversationReply=${conversation.text}`);
  console.log(`toolStop=${toolTurn.stopReason}`);
  console.log(`toolActivities=${toolActivities.join(" | ") || "none"}`);
  console.log(`toolReply=${toolTurn.text}`);
}

const code = await main().then(() => 0).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Live smoke test failed.";
  console.error(message);
  return 1;
});
process.exitCode = code;

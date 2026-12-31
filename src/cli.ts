import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { parseArgs } from "./args.js";
import { loadConfig, type AppConfig } from "./config.js";
import { ConfigError } from "./errors.js";
import { History } from "./history.js";
import { runTurn } from "./loop.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import { createProvider } from "./providers/factory.js";
import type { ModelProvider } from "./providers/types.js";
import { createDefaultRegistry, type ToolRegistry } from "./tools/registry.js";

export interface CliIo {
  input: Readable;
  output: Writable;
  error: Writable;
}

export async function startCli(
  config: AppConfig,
  provider: ModelProvider,
  io: CliIo = { input: process.stdin, output: process.stdout, error: process.stderr },
  registry: ToolRegistry = createDefaultRegistry(config.projectRoot),
): Promise<void> {
  const history = new History();
  history.append({ role: "system", content: SYSTEM_PROMPT });

  io.output.write("coding-agent\n");
  io.output.write("Type a message. /exit to quit.\n");

  const rl = readline.createInterface({
    input: io.input,
    output: io.output,
    terminal: Boolean(io.input === process.stdin && process.stdin.isTTY),
  });
  let closed = false;
  rl.setPrompt("> ");
  rl.prompt();
  rl.on("close", () => {
    closed = true;
  });

  const prompt = () => {
    if (!closed) {
      rl.prompt();
    }
  };

  try {
    for await (const line of rl) {
      const message = line.trim();
      if (!message) {
        prompt();
        continue;
      }
      if (message === "/exit" || message === "/quit") {
        break;
      }

      io.output.write("Waiting for the model...\n");
      const result = await runTurn({
        history,
        provider,
        userMessage: message,
        maxIterations: config.maxIterations,
        temperature: config.temperature,
        maxTokens: config.maxTokens,
        registry,
        onToolActivity: (activity) => {
          io.output.write(`tool  ${activity.name}  ${activity.detail}\n`);
        },
      });

      if (result.error) {
        io.error.write(`${result.error}\n`);
        prompt();
        continue;
      }

      io.output.write(`${result.text}\n`);
      if (result.truncated) {
        io.output.write("The reply was truncated because the model hit the output limit.\n");
      }
      prompt();
    }
  } finally {
    rl.close();
  }
}

export async function main(
  env: NodeJS.ProcessEnv = process.env,
  io: CliIo = { input: process.stdin, output: process.stdout, error: process.stderr },
  argv: string[] = process.argv.slice(2),
): Promise<number> {
  try {
    const args = parseArgs(argv);
    const config = loadConfig(env, args.cwd ? { projectRoot: args.cwd } : {});
    const provider = createProvider(config);
    await startCli(config, provider, io);
    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      io.error.write(`${error.message}\n`);
      return 1;
    }
    const message = error instanceof Error ? error.message : "The agent failed to start.";
    io.error.write(`${message}\n`);
    return 1;
  }
}

const isDirectRun = process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href;
if (isDirectRun) {
  const code = await main();
  process.exitCode = code;
}

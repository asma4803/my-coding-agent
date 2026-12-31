import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/args.js";
import { startCli } from "../src/cli.js";
import type { AppConfig } from "../src/config.js";
import { FakeProvider } from "../src/providers/fake.js";
import { resolveProjectRoot } from "../src/tools/path-guard.js";

async function makeConfig(): Promise<AppConfig> {
  const projectRoot = resolveProjectRoot(await fs.mkdtemp(path.join(os.tmpdir(), "coding-agent-cli-")));
  return {
    provider: "inhouse",
    baseUrl: "https://llm.example.internal/v1",
    apiKey: "super-secret-key",
    model: "gemma4",
    authScheme: "bearer",
    timeoutMs: 1000,
    temperature: 0.2,
    maxTokens: 4096,
    maxIterations: 8,
    projectRoot,
  };
}

function collect(stream: PassThrough): { text: () => string } {
  const chunks: string[] = [];
  stream.on("data", (chunk) => {
    chunks.push(String(chunk));
  });
  return {
    text: () => chunks.join(""),
  };
}

describe("CLI", () => {
  it("prints a reply and exits on /exit", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const error = new PassThrough();
    const printed = collect(output);
    const provider = new FakeProvider([
      { text: "Hello from the fake model.", toolCalls: [], stopReason: "end" },
    ]);

    const done = startCli(await makeConfig(), provider, { input, output, error });
    input.end("Hello\n/exit\n");
    await done;

    expect(printed.text()).toContain("coding-agent");
    expect(printed.text()).toContain("Hello from the fake model.");
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).toEqual([
      "read_file",
      "list_dir",
      "search",
    ]);
  });

  it("prints a tool-activity line when the model requests a tool", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const error = new PassThrough();
    const printed = collect(output);
    const config = await makeConfig();
    await fs.writeFile(path.join(config.projectRoot, "README.md"), "hello tools\n");
    const provider = new FakeProvider([
      {
        text: "",
        toolCalls: [{ id: "call_1", name: "read_file", arguments: { path: "README.md" } }],
        stopReason: "tool_calls",
      },
      { text: "The readme says hello tools.", toolCalls: [], stopReason: "end" },
    ]);

    const done = startCli(config, provider, { input, output, error });
    input.write("What is in the readme?\n");
    await waitFor(() => printed.text().includes("The readme says hello tools."));
    input.end("/exit\n");
    await done;

    expect(printed.text()).toContain("tool  read_file  README.md");
    expect(printed.text()).toContain("The readme says hello tools.");
  });

  it("exits on end-of-input", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const error = new PassThrough();
    const provider = new FakeProvider([]);

    const done = startCli(await makeConfig(), provider, { input, output, error });
    input.end();
    await done;

    expect(provider.requests).toHaveLength(0);
  });

  it("parses --cwd", () => {
    expect(parseArgs(["--cwd", "/tmp/project"])).toEqual({ cwd: "/tmp/project" });
    expect(parseArgs(["--cwd=/tmp/project"])).toEqual({ cwd: "/tmp/project" });
  });
});

async function waitFor(predicate: () => boolean): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > 1000) {
      throw new Error("Timed out waiting for CLI output.");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

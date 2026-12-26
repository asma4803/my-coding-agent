import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { startCli } from "../src/cli.js";
import type { AppConfig } from "../src/config.js";
import { FakeProvider } from "../src/providers/fake.js";

const config: AppConfig = {
  provider: "inhouse",
  baseUrl: "https://llm.example.internal/v1",
  apiKey: "super-secret-key",
  model: "gemma4",
  authScheme: "bearer",
  timeoutMs: 1000,
  temperature: 0.2,
  maxTokens: 4096,
  maxIterations: 8,
  projectRoot: "/tmp/project",
};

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

    const done = startCli(config, provider, { input, output, error });
    input.end("Hello\n/exit\n");
    await done;

    expect(printed.text()).toContain("coding-agent");
    expect(printed.text()).toContain("Hello from the fake model.");
    expect(provider.requests).toHaveLength(1);
  });

  it("exits on end-of-input", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const error = new PassThrough();
    const provider = new FakeProvider([]);

    const done = startCli(config, provider, { input, output, error });
    input.end();
    await done;

    expect(provider.requests).toHaveLength(0);
  });
});

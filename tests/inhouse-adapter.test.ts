import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { ProviderError } from "../src/errors.js";
import { InHouseAdapter } from "../src/providers/inhouse.js";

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

describe("InHouseAdapter", () => {
  it("maps finish_reason stop to end and omits missing usage", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: { content: "Hello from the model." },
        },
      ],
    }), { status: 200 }));

    const adapter = new InHouseAdapter(config, fetchImpl as unknown as typeof fetch);
    const response = await adapter.complete({
      messages: [{ role: "user", content: "Hi" }],
    });

    expect(response).toEqual({
      text: "Hello from the model.",
      toolCalls: [],
      stopReason: "end",
    });
    expect(response.usage).toBeUndefined();

    const firstCall = fetchImpl.mock.calls.at(0) as [unknown, RequestInit] | undefined;
    expect(firstCall).toBeDefined();
    const init = firstCall?.[1] ?? {};
    const headers = (init.headers ?? {}) as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer super-secret-key");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.model).toBe("gemma4");
    expect(body.temperature).toBe(0.2);
    expect(body.max_tokens).toBe(4096);
    expect(body.tools).toBeUndefined();
  });

  it("maps HTTP 500 to ProviderError without the API key", async () => {
    const fetchImpl = vi.fn(async () => new Response("upstream failed super-secret-key", { status: 500 }));
    const adapter = new InHouseAdapter(config, fetchImpl as unknown as typeof fetch);

    await expect(adapter.complete({
      messages: [{ role: "user", content: "Hi" }],
    })).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(ProviderError);
      const message = (error as ProviderError).message;
      expect(message).toContain("HTTP 500");
      expect(message).not.toContain("super-secret-key");
      return true;
    });
  });

  it("maps hosted tool calls and usage when they are present", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: null,
            tool_calls: [
              {
                id: "call_1",
                function: {
                  name: "read_file",
                  arguments: "{\"path\":\"README.md\"}",
                },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 11,
        completion_tokens: 7,
        total_tokens: 18,
      },
    }), { status: 200 }));

    const adapter = new InHouseAdapter(config, fetchImpl as unknown as typeof fetch);
    const response = await adapter.complete({
      messages: [{ role: "user", content: "Read the readme" }],
      tools: [{ name: "read_file", description: "Read a file", parameters: { type: "object" } }],
    });

    expect(response.stopReason).toBe("tool_calls");
    expect(response.toolCalls).toEqual([
      { id: "call_1", name: "read_file", arguments: { path: "README.md" } },
    ]);
    expect(response.usage).toEqual({
      inputTokens: 11,
      outputTokens: 7,
      totalTokens: 18,
    });

    const firstCall = fetchImpl.mock.calls.at(0) as [unknown, RequestInit] | undefined;
    const body = JSON.parse(String(firstCall?.[1]?.body)) as { tools?: Array<{ function?: { name?: string } }> };
    expect(body.tools?.[0]?.function?.name).toBe("read_file");
  });

  it("strips hosted thought-channel markup from assistant text", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [
        {
          finish_reason: "stop",
          message: { content: "<|channel>thought\n<channel|>coding-agent" },
        },
      ],
    }), { status: 200 }));

    const adapter = new InHouseAdapter(config, fetchImpl as unknown as typeof fetch);
    const response = await adapter.complete({
      messages: [{ role: "user", content: "What is the package name?" }],
    });

    expect(response.text).toBe("coding-agent");
  });
});

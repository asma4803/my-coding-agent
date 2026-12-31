import { describe, expect, it } from "vitest";
import { History } from "../src/history.js";
import { runTurn } from "../src/loop.js";
import { SYSTEM_PROMPT } from "../src/prompt.js";
import { FakeProvider } from "../src/providers/fake.js";
import { ProviderError } from "../src/errors.js";

function seededHistory(): History {
  const history = new History();
  history.append({ role: "system", content: SYSTEM_PROMPT });
  return history;
}

describe("runTurn", () => {
  it("sends prior turns on the second request", async () => {
    const history = seededHistory();
    const provider = new FakeProvider([
      { text: "First reply", toolCalls: [], stopReason: "end" },
      { text: "Second reply", toolCalls: [], stopReason: "end" },
    ]);

    await runTurn({
      history,
      provider,
      userMessage: "Hello",
      maxIterations: 8,
    });
    await runTurn({
      history,
      provider,
      userMessage: "What did I just say?",
      maxIterations: 8,
    });

    expect(provider.requests).toHaveLength(2);
    expect(provider.requests[1]?.messages).toEqual([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Hello" },
      { role: "assistant", content: "First reply" },
      { role: "user", content: "What did I just say?" },
    ]);
  });

  it("keeps the user message and does not invent an assistant reply after a provider error", async () => {
    const history = seededHistory();
    const provider = new FakeProvider(() => {
      throw new ProviderError("The model request timed out.");
    });

    const result = await runTurn({
      history,
      provider,
      userMessage: "Summarize this repository",
      maxIterations: 8,
    });

    expect(result.stopReason).toBe("error");
    expect(result.error).toBe("The model request timed out.");
    expect(history.snapshot()).toEqual([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Summarize this repository" },
    ]);
  });

  it("returns truncated text when the stop reason is length", async () => {
    const history = seededHistory();
    const provider = new FakeProvider([
      { text: "Partial answer", toolCalls: [], stopReason: "length" },
    ]);

    const result = await runTurn({
      history,
      provider,
      userMessage: "Write a long answer",
      maxIterations: 8,
    });

    expect(result.truncated).toBe(true);
    expect(result.text).toBe("Partial answer");
    expect(history.snapshot().at(-1)).toEqual({ role: "assistant", content: "Partial answer" });
  });

  it("stops the turn at the iteration limit", async () => {
    const history = seededHistory();
    const provider = new FakeProvider([
      { text: "Should not run", toolCalls: [], stopReason: "end" },
    ]);

    const result = await runTurn({
      history,
      provider,
      userMessage: "Hello",
      maxIterations: 0,
    });

    expect(provider.requests).toHaveLength(0);
    expect(result.error).toBe("The turn stopped at the iteration limit.");
  });

  it("executes a tool call, appends the result, and asks the model again", async () => {
    const history = seededHistory();
    const provider = new FakeProvider([
      {
        text: "",
        toolCalls: [{ id: "call_1", name: "read_file", arguments: { path: "src/loop.ts" } }],
        stopReason: "tool_calls",
      },
      { text: "runTurn owns one user turn.", toolCalls: [], stopReason: "end" },
    ]);
    const registry = {
      definitions: () => [{ name: "read_file", description: "Read a file", parameters: {} }],
      execute: async () => ({ ok: true, output: "export async function runTurn() {}" }),
    };

    const result = await runTurn({
      history,
      provider,
      userMessage: "What does src/loop.ts do?",
      maxIterations: 8,
      registry: registry as never,
    });

    expect(result.text).toBe("runTurn owns one user turn.");
    expect(provider.requests).toHaveLength(2);
    expect(provider.requests[0]?.tools?.[0]?.name).toBe("read_file");
    expect(history.snapshot().slice(-3)).toEqual([
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "call_1", name: "read_file", arguments: { path: "src/loop.ts" } }],
      },
      {
        role: "tool",
        toolCallId: "call_1",
        content: "export async function runTurn() {}",
      },
      { role: "assistant", content: "runTurn owns one user turn." },
    ]);
  });

  it("returns unknown-tool and invalid-argument errors to the model", async () => {
    const history = seededHistory();
    const provider = new FakeProvider([
      {
        text: "",
        toolCalls: [
          { id: "call_1", name: "missing_tool", arguments: {} },
          { id: "call_2", name: "read_file", arguments: { path: 1 } },
        ],
        stopReason: "tool_calls",
      },
      { text: "I could not use those tools.", toolCalls: [], stopReason: "end" },
    ]);
    const registry = {
      definitions: () => [],
      execute: async (call: { name: string }) => (
        call.name === "missing_tool"
          ? { ok: false, output: "Unknown tool: missing_tool" }
          : { ok: false, output: "Invalid arguments for read_file." }
      ),
    };

    await runTurn({
      history,
      provider,
      userMessage: "Read a file",
      maxIterations: 8,
      registry: registry as never,
    });

    const toolMessages = history.snapshot().filter((message) => message.role === "tool");
    expect(toolMessages).toEqual([
      { role: "tool", toolCallId: "call_1", content: "Error: Unknown tool: missing_tool" },
      { role: "tool", toolCallId: "call_2", content: "Error: Invalid arguments for read_file." },
    ]);
  });

  it("stops after the same tool call is repeated beyond the limit", async () => {
    const history = seededHistory();
    const repeated = {
      text: "",
      toolCalls: [{ id: "call_1", name: "read_file", arguments: { path: "README.md" } }],
      stopReason: "tool_calls" as const,
    };
    const provider = new FakeProvider([repeated, repeated, repeated, repeated]);
    const registry = {
      definitions: () => [],
      execute: async () => ({ ok: true, output: "readme" }),
    };

    const result = await runTurn({
      history,
      provider,
      userMessage: "Keep reading",
      maxIterations: 8,
      registry: registry as never,
    });

    expect(result.error).toBe("The turn stopped after repeating the same tool call.");
    expect(provider.requests).toHaveLength(4);
  });
});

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
});

import type { History } from "./history.js";
import { ProviderError } from "./errors.js";
import type { CompletionResponse, ModelProvider, StopReason } from "./providers/types.js";

export interface TurnResult {
  text: string;
  stopReason: StopReason;
  truncated: boolean;
  error?: string;
}

export interface RunTurnOptions {
  history: History;
  provider: ModelProvider;
  userMessage: string;
  maxIterations: number;
  temperature?: number;
  maxTokens?: number;
}

export async function runTurn(options: RunTurnOptions): Promise<TurnResult> {
  const { history, provider, userMessage, maxIterations } = options;
  history.append({ role: "user", content: userMessage });

  let iterations = 0;
  while (iterations < maxIterations) {
    iterations += 1;

    let response: CompletionResponse;
    try {
      const request = {
        messages: history.snapshot(),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
      };
      response = await provider.complete(request);
    } catch (error) {
      return failedTurn(error);
    }

    if (response.stopReason === "error") {
      return {
        text: "",
        stopReason: "error",
        truncated: false,
        error: "The model returned an error.",
      };
    }

    if (response.stopReason === "tool_calls") {
      if (response.text) {
        history.append({
          role: "assistant",
          content: response.text,
          toolCalls: response.toolCalls,
        });
      }
      return {
        text: response.text,
        stopReason: "tool_calls",
        truncated: false,
        error: "The model requested a tool, but tools are not available in this phase.",
      };
    }

    const text = response.text;
    if (response.stopReason === "end" && text.trim() === "") {
      return {
        text: "",
        stopReason: "error",
        truncated: false,
        error: "The model returned an empty reply.",
      };
    }

    history.append({ role: "assistant", content: text });

    if (response.stopReason === "length") {
      return {
        text,
        stopReason: "length",
        truncated: true,
      };
    }

    return {
      text,
      stopReason: "end",
      truncated: false,
    };
  }

  return {
    text: "",
    stopReason: "error",
    truncated: false,
    error: "The turn stopped at the iteration limit.",
  };
}

function failedTurn(error: unknown): TurnResult {
  const message = error instanceof ProviderError
    ? error.message
    : error instanceof Error
      ? error.message
      : "The model request failed.";

  return {
    text: "",
    stopReason: "error",
    truncated: false,
    error: message,
  };
}

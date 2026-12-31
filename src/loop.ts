import type { History } from "./history.js";
import { ProviderError } from "./errors.js";
import type { CompletionResponse, ModelProvider, StopReason, ToolCall } from "./providers/types.js";
import type { ToolRegistry } from "./tools/registry.js";

const REPEATED_TOOL_CALL_LIMIT = 3;

export interface TurnResult {
  text: string;
  stopReason: StopReason;
  truncated: boolean;
  error?: string;
}

export interface ToolActivity {
  name: string;
  detail: string;
}

export interface RunTurnOptions {
  history: History;
  provider: ModelProvider;
  userMessage: string;
  maxIterations: number;
  temperature?: number;
  maxTokens?: number;
  registry?: ToolRegistry;
  onToolActivity?: (activity: ToolActivity) => void;
}

export async function runTurn(options: RunTurnOptions): Promise<TurnResult> {
  const { history, provider, userMessage, maxIterations, registry } = options;
  history.append({ role: "user", content: userMessage });

  const repeatedCalls = new Map<string, number>();
  let iterations = 0;

  while (iterations < maxIterations) {
    iterations += 1;

    let response: CompletionResponse;
    try {
      response = await provider.complete({
        messages: history.snapshot(),
        ...(registry ? { tools: registry.definitions() } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
      });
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
      if (!registry) {
        return {
          text: response.text,
          stopReason: "tool_calls",
          truncated: false,
          error: "The model requested a tool, but no tool registry is configured.",
        };
      }

      history.append({
        role: "assistant",
        content: response.text,
        toolCalls: response.toolCalls,
      });

      for (const call of response.toolCalls) {
        const fingerprint = toolFingerprint(call);
        const seen = (repeatedCalls.get(fingerprint) ?? 0) + 1;
        repeatedCalls.set(fingerprint, seen);
        if (seen > REPEATED_TOOL_CALL_LIMIT) {
          return {
            text: "",
            stopReason: "error",
            truncated: false,
            error: "The turn stopped after repeating the same tool call.",
          };
        }

        options.onToolActivity?.({
          name: call.name,
          detail: toolDetail(call),
        });

        const result = await registry.execute(call);
        history.append({
          role: "tool",
          toolCallId: call.id,
          content: result.ok ? result.output : `Error: ${result.output}`,
        });
      }

      continue;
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

function toolFingerprint(call: ToolCall): string {
  return `${call.name}:${stableStringify(call.arguments)}`;
}

function toolDetail(call: ToolCall): string {
  if (call.arguments && typeof call.arguments === "object" && "path" in call.arguments) {
    const pathValue = (call.arguments as { path?: unknown }).path;
    if (typeof pathValue === "string") {
      return pathValue;
    }
  }
  if (call.arguments && typeof call.arguments === "object" && "query" in call.arguments) {
    const queryValue = (call.arguments as { query?: unknown }).query;
    if (typeof queryValue === "string") {
      return queryValue;
    }
  }
  return call.name;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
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

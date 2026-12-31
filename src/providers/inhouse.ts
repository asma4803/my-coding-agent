import type { AppConfig } from "../config.js";
import { ProviderError, redactSecrets } from "../errors.js";
import type {
  CompletionRequest,
  CompletionResponse,
  Message,
  ModelProvider,
  StopReason,
  ToolCall,
  Usage,
} from "./types.js";

interface HostedToolCall {
  id?: unknown;
  function?: {
    name?: unknown;
    arguments?: unknown;
  };
  name?: unknown;
  arguments?: unknown;
}

interface HostedMessage {
  content?: unknown;
  tool_calls?: HostedToolCall[];
}

interface HostedChoice {
  message?: HostedMessage;
  finish_reason?: unknown;
}

interface HostedUsage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
  total_tokens?: unknown;
}

interface HostedResponse {
  choices?: HostedChoice[];
  usage?: HostedUsage;
}

export class InHouseAdapter implements ModelProvider {
  private readonly config: AppConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: AppConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(this.body(request)),
        signal: controller.signal,
      });

      const rawText = await response.text();
      if (!response.ok) {
        throw new ProviderError(this.safeMessage(`The model request failed with HTTP ${response.status}.`));
      }

      let payload: HostedResponse;
      try {
        payload = JSON.parse(rawText) as HostedResponse;
      } catch {
        throw new ProviderError("The model returned invalid JSON.");
      }

      return this.mapResponse(payload);
    } catch (error) {
      if (error instanceof ProviderError) {
        throw error;
      }
      if (isAbortError(error)) {
        throw new ProviderError("The model request timed out.");
      }
      const message = error instanceof Error ? error.message : "The model request failed.";
      throw new ProviderError(this.safeMessage(message));
    } finally {
      clearTimeout(timer);
    }
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (this.config.authScheme === "bearer" && this.config.apiKey) {
      headers.Authorization = `Bearer ${this.config.apiKey}`;
    } else if (this.config.authScheme === "basic" && this.config.apiKey) {
      headers.Authorization = `Basic ${this.config.apiKey}`;
    }

    return headers;
  }

  private body(request: CompletionRequest): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: request.messages.map(mapMessage),
      temperature: request.temperature ?? this.config.temperature,
      max_tokens: request.maxTokens ?? this.config.maxTokens,
    };

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      }));
    }

    return body;
  }

  private mapResponse(payload: HostedResponse): CompletionResponse {
    const choice = payload.choices?.[0];
    if (!choice?.message) {
      throw new ProviderError("The model response did not include a completion choice.");
    }

    const text = stripHostedMarkup(readText(choice.message.content));
    const toolCalls = mapToolCalls(choice.message.tool_calls);
    const stopReason = mapStopReason(choice.finish_reason, text, toolCalls);
    const usage = mapUsage(payload.usage);

    const response: CompletionResponse = {
      text,
      toolCalls,
      stopReason,
    };
    if (usage) {
      response.usage = usage;
    }
    return response;
  }

  private safeMessage(message: string): string {
    return redactSecrets(message, [this.config.apiKey]);
  }
}

function mapMessage(message: Message): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      tool_call_id: message.toolCallId,
      content: message.content,
    };
  }

  const mapped: Record<string, unknown> = {
    role: message.role,
    content: message.content,
  };

  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    mapped.tool_calls = message.toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: {
        name: call.name,
        arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments),
      },
    }));
  }

  return mapped;
}

function mapToolCalls(hosted: HostedToolCall[] | undefined): ToolCall[] {
  if (!hosted) {
    return [];
  }

  return hosted.map((call, index) => {
    const name = typeof call.function?.name === "string"
      ? call.function.name
      : typeof call.name === "string"
        ? call.name
        : "";
    const rawArgs = call.function?.arguments ?? call.arguments ?? {};
    return {
      id: typeof call.id === "string" && call.id.length > 0 ? call.id : `call_${index + 1}`,
      name,
      arguments: parseArguments(rawArgs),
    };
  });
}

function parseArguments(raw: unknown): unknown {
  if (typeof raw !== "string") {
    return raw;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function mapStopReason(finishReason: unknown, text: string, toolCalls: ToolCall[]): StopReason {
  if (finishReason === "stop" || finishReason === "end" || finishReason === "eos") {
    return "end";
  }
  if (finishReason === "tool_calls" || finishReason === "function_call") {
    return "tool_calls";
  }
  if (finishReason === "length" || finishReason === "max_tokens") {
    return "length";
  }
  if (toolCalls.length > 0) {
    return "tool_calls";
  }
  if (text.length > 0) {
    return "end";
  }
  return "error";
}

function mapUsage(usage: HostedUsage | undefined): Usage | undefined {
  if (!usage) {
    return undefined;
  }

  const mapped: Usage = {};
  if (typeof usage.prompt_tokens === "number") {
    mapped.inputTokens = usage.prompt_tokens;
  }
  if (typeof usage.completion_tokens === "number") {
    mapped.outputTokens = usage.completion_tokens;
  }
  if (typeof usage.total_tokens === "number") {
    mapped.totalTokens = usage.total_tokens;
  }

  return Object.keys(mapped).length > 0 ? mapped : undefined;
}

function stripHostedMarkup(text: string): string {
  const stripped = text
    .replace(/<\|channel>thought[\s\S]*?<channel\|>/g, "")
    .replace(/<\/?channel\|?>/g, "")
    .trim();
  return stripped.length > 0 ? stripped : text;
}

function readText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (content == null) {
    return "";
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "name" in error && error.name === "AbortError");
}

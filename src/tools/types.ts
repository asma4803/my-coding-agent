import type { ToolDefinition } from "../providers/types.js";

export interface ToolResult {
  ok: boolean;
  output: string;
}

export interface ToolContext {
  projectRoot: string;
}

export interface Tool {
  definition: ToolDefinition;
  execute(args: unknown, context: ToolContext): Promise<ToolResult>;
}

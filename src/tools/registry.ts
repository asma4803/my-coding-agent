import type { ToolCall, ToolDefinition } from "../providers/types.js";
import { listDirTool } from "./list-dir.js";
import { readFileTool } from "./read-file.js";
import { searchTool } from "./search.js";
import type { Tool, ToolResult } from "./types.js";

export class ToolRegistry {
  private readonly tools: Map<string, Tool>;
  private readonly projectRoot: string;

  constructor(projectRoot: string, tools: Tool[] = [readFileTool, listDirTool, searchTool]) {
    this.projectRoot = projectRoot;
    this.tools = new Map(tools.map((tool) => [tool.definition.name, tool]));
  }

  definitions(): ToolDefinition[] {
    return [...this.tools.values()].map((tool) => tool.definition);
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  async execute(call: ToolCall): Promise<ToolResult> {
    const tool = this.tools.get(call.name);
    if (!tool) {
      return { ok: false, output: `Unknown tool: ${call.name}` };
    }

    try {
      return await tool.execute(call.arguments, { projectRoot: this.projectRoot });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Tool execution failed.";
      return { ok: false, output: message };
    }
  }
}

export function createDefaultRegistry(projectRoot: string): ToolRegistry {
  return new ToolRegistry(projectRoot);
}

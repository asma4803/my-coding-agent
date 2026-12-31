import fs from "node:fs/promises";
import { z } from "zod";
import { PathGuardError, resolveInsideRoot } from "./path-guard.js";
import type { Tool, ToolResult } from "./types.js";

const schema = z.object({
  path: z.string().min(1),
});

export const listDirTool: Tool = {
  definition: {
    name: "list_dir",
    description: "List entries in a directory under the project root. Directories end with /.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path relative to the project root." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async execute(args, context) {
    const parsed = schema.safeParse(args);
    if (!parsed.success) {
      return fail("Invalid arguments for list_dir.");
    }

    try {
      const resolved = await resolveInsideRoot(context.projectRoot, parsed.data.path);
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        return fail(`Not a directory: ${parsed.data.path}`);
      }

      const entries = await fs.readdir(resolved, { withFileTypes: true });
      const lines = entries
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .sort((left, right) => left.localeCompare(right));

      return { ok: true, output: lines.join("\n") };
    } catch (error) {
      return fail(errorMessage(error, `Unable to list ${parsed.data.path}`));
    }
  },
};

function fail(output: string): ToolResult {
  return { ok: false, output };
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof PathGuardError) {
    return error.message;
  }
  if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
    return `Directory not found: ${fallback.replace("Unable to list ", "")}`;
  }
  return fallback;
}

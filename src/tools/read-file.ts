import fs from "node:fs/promises";
import { z } from "zod";
import { PathGuardError, resolveInsideRoot } from "./path-guard.js";
import type { Tool, ToolResult } from "./types.js";

export const READ_FILE_MAX_BYTES = 256 * 1024;

const schema = z.object({
  path: z.string().min(1),
});

export const readFileTool: Tool = {
  definition: {
    name: "read_file",
    description: "Read a text file under the project root.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to the project root." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  async execute(args, context) {
    const parsed = schema.safeParse(args);
    if (!parsed.success) {
      return fail("Invalid arguments for read_file.");
    }

    try {
      const resolved = await resolveInsideRoot(context.projectRoot, parsed.data.path);
      const stat = await fs.stat(resolved);
      if (!stat.isFile()) {
        return fail(`Not a file: ${parsed.data.path}`);
      }
      if (stat.size > READ_FILE_MAX_BYTES) {
        return fail(`File is larger than ${READ_FILE_MAX_BYTES} bytes.`);
      }

      const buffer = await fs.readFile(resolved);
      if (isBinary(buffer)) {
        return fail(`Not a text file: ${parsed.data.path}`);
      }

      return { ok: true, output: buffer.toString("utf8") };
    } catch (error) {
      return fail(errorMessage(error, `Unable to read ${parsed.data.path}`));
    }
  },
};

function isBinary(buffer: Buffer): boolean {
  return buffer.includes(0);
}

function fail(output: string): ToolResult {
  return { ok: false, output };
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof PathGuardError) {
    return error.message;
  }
  if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
    return fallback.replace("Unable to read", "File not found:");
  }
  return fallback;
}

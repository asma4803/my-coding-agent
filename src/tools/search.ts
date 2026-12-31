import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { READ_FILE_MAX_BYTES } from "./read-file.js";
import { isInsideRoot } from "./path-guard.js";
import type { Tool, ToolResult } from "./types.js";

const IGNORED_DIRECTORIES = new Set([".git", "node_modules", ".coding-agent"]);
const MAX_RESULTS = 50;
const EXCERPT_RADIUS = 60;

const schema = z.object({
  query: z.string().min(1),
  mode: z.enum(["name", "content"]),
});

export const searchTool: Tool = {
  definition: {
    name: "search",
    description: "Search file names or file contents under the project root.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text to find." },
        mode: { type: "string", enum: ["name", "content"], description: "Search file names or file contents." },
      },
      required: ["query", "mode"],
      additionalProperties: false,
    },
  },
  async execute(args, context) {
    const parsed = schema.safeParse(args);
    if (!parsed.success) {
      return { ok: false, output: "Invalid arguments for search." };
    }

    const hits: string[] = [];
    await walk(context.projectRoot, context.projectRoot, parsed.data.query, parsed.data.mode, hits);
    if (hits.length === 0) {
      return { ok: true, output: "No matches." };
    }
    return { ok: true, output: hits.join("\n") };
  },
};

async function walk(
  projectRoot: string,
  current: string,
  query: string,
  mode: "name" | "content",
  hits: string[],
): Promise<void> {
  if (hits.length >= MAX_RESULTS) {
    return;
  }

  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (hits.length >= MAX_RESULTS) {
      return;
    }

    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(entry.name)) {
        continue;
      }
      if (!(await staysInsideRoot(projectRoot, absolute))) {
        continue;
      }
      await walk(projectRoot, absolute, query, mode, hits);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }
    if (!(await staysInsideRoot(projectRoot, absolute))) {
      continue;
    }

    const relative = path.relative(projectRoot, absolute);
    if (mode === "name") {
      if (relative.toLowerCase().includes(query.toLowerCase())) {
        hits.push(relative);
      }
      continue;
    }

    const excerpt = await contentExcerpt(absolute, query);
    if (excerpt) {
      hits.push(`${relative}: ${excerpt}`);
    }
  }
}

async function staysInsideRoot(projectRoot: string, target: string): Promise<boolean> {
  try {
    const real = await fs.realpath(target);
    return isInsideRoot(projectRoot, real);
  } catch {
    return false;
  }
}

async function contentExcerpt(filePath: string, query: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(filePath);
    if (stat.size > READ_FILE_MAX_BYTES) {
      return undefined;
    }
    const buffer = await fs.readFile(filePath);
    if (buffer.includes(0)) {
      return undefined;
    }
    const text = buffer.toString("utf8");
    const index = text.toLowerCase().indexOf(query.toLowerCase());
    if (index < 0) {
      return undefined;
    }
    const start = Math.max(0, index - EXCERPT_RADIUS);
    const end = Math.min(text.length, index + query.length + EXCERPT_RADIUS);
    return text.slice(start, end).replace(/\s+/g, " ").trim();
  } catch {
    return undefined;
  }
}

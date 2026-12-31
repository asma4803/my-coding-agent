import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultRegistry } from "../src/tools/registry.js";
import { resolveProjectRoot } from "../src/tools/path-guard.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeProject(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "coding-agent-tools-"));
  tempDirs.push(dir);
  await fs.mkdir(path.join(dir, "src"));
  await fs.writeFile(path.join(dir, "src", "loop.ts"), "export function runTurn() {}\n");
  await fs.writeFile(path.join(dir, "README.md"), "Phase 2 tools live here.\n");
  await fs.mkdir(path.join(dir, "node_modules"));
  await fs.writeFile(path.join(dir, "node_modules", "ignored.ts"), "secret\n");
  return resolveProjectRoot(dir);
}

describe("read-only tools", () => {
  it("reads a file, lists a directory, and searches names and contents", async () => {
    const root = await makeProject();
    const registry = createDefaultRegistry(root);

    const read = await registry.execute({
      id: "1",
      name: "read_file",
      arguments: { path: "src/loop.ts" },
    });
    const listed = await registry.execute({
      id: "2",
      name: "list_dir",
      arguments: { path: "." },
    });
    const byName = await registry.execute({
      id: "3",
      name: "search",
      arguments: { query: "loop.ts", mode: "name" },
    });
    const byContent = await registry.execute({
      id: "4",
      name: "search",
      arguments: { query: "Phase 2", mode: "content" },
    });

    expect(read).toEqual({ ok: true, output: "export function runTurn() {}\n" });
    expect(listed.ok).toBe(true);
    expect(listed.output).toContain("src/");
    expect(listed.output).toContain("README.md");
    expect(byName.output).toContain("src/loop.ts");
    expect(byName.output).not.toContain("node_modules");
    expect(byContent.output).toContain("README.md");
  });

  it("rejects unknown tools, invalid arguments, and path escapes", async () => {
    const root = await makeProject();
    const registry = createDefaultRegistry(root);

    const unknown = await registry.execute({ id: "1", name: "write_file", arguments: { path: "x" } });
    const invalid = await registry.execute({ id: "2", name: "read_file", arguments: { path: 12 } });
    const escaped = await registry.execute({
      id: "3",
      name: "read_file",
      arguments: { path: "../outside.txt" },
    });

    expect(unknown).toEqual({ ok: false, output: "Unknown tool: write_file" });
    expect(invalid.ok).toBe(false);
    expect(escaped).toEqual({ ok: false, output: "Path is outside the project root." });
    expect(registry.names()).toEqual(["read_file", "list_dir", "search"]);
  });

  it("refuses a symlink that resolves outside the project root", async () => {
    const root = await makeProject();
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "coding-agent-outside-"));
    tempDirs.push(outside);
    await fs.writeFile(path.join(outside, "secret.txt"), "nope\n");
    await fs.symlink(path.join(outside, "secret.txt"), path.join(root, "leak.txt"));

    const registry = createDefaultRegistry(root);
    const result = await registry.execute({
      id: "1",
      name: "read_file",
      arguments: { path: "leak.txt" },
    });

    expect(result).toEqual({ ok: false, output: "Path is outside the project root." });
  });
});

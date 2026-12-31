import { realpathSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export class PathGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PathGuardError";
  }
}

export function resolveProjectRoot(root: string): string {
  const resolved = path.resolve(root);
  let real: string;
  try {
    real = realpathSync(resolved);
  } catch {
    throw new PathGuardError(`Project root does not exist: ${root}`);
  }

  if (!statSync(real).isDirectory()) {
    throw new PathGuardError(`Project root is not a directory: ${root}`);
  }

  return real;
}

export async function resolveInsideRoot(projectRoot: string, userPath: string): Promise<string> {
  if (!userPath.trim()) {
    throw new PathGuardError("Path is required.");
  }

  const candidate = path.resolve(projectRoot, userPath);
  await assertInsideRoot(projectRoot, candidate);

  try {
    const real = await fs.realpath(candidate);
    await assertInsideRoot(projectRoot, real);
    return real;
  } catch (error) {
    if (error instanceof PathGuardError) {
      throw error;
    }
    return candidate;
  }
}

export function isInsideRoot(projectRoot: string, target: string): boolean {
  const relative = path.relative(projectRoot, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function assertInsideRoot(projectRoot: string, target: string): Promise<void> {
  if (!isInsideRoot(projectRoot, target)) {
    throw new PathGuardError("Path is outside the project root.");
  }

  const ancestor = await nearestExistingAncestor(target);
  const realAncestor = await fs.realpath(ancestor);
  if (!isInsideRoot(projectRoot, realAncestor)) {
    throw new PathGuardError("Path is outside the project root.");
  }
}

async function nearestExistingAncestor(target: string): Promise<string> {
  let current = target;
  while (true) {
    try {
      await fs.lstat(current);
      return current;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return current;
      }
      current = parent;
    }
  }
}

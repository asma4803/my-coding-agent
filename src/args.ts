import { ConfigError } from "./errors.js";

export interface CliArgs {
  cwd?: string;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--cwd") {
      const value = argv[index + 1];
      if (!value || value.startsWith("-")) {
        throw new ConfigError("--cwd", "--cwd requires a path");
      }
      args.cwd = value;
      index += 1;
      continue;
    }

    if (token?.startsWith("--cwd=")) {
      const value = token.slice("--cwd=".length);
      if (!value) {
        throw new ConfigError("--cwd", "--cwd requires a path");
      }
      args.cwd = value;
      continue;
    }

    if (token?.startsWith("-")) {
      throw new ConfigError(token, `Unknown argument: ${token}`);
    }
  }

  return args;
}

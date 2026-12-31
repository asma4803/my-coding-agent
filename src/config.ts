import { ConfigError } from "./errors.js";
import { PathGuardError, resolveProjectRoot } from "./tools/path-guard.js";

export type AuthScheme = "bearer" | "basic" | "none";
export type ProviderName = "inhouse";

export interface AppConfig {
  provider: ProviderName;
  baseUrl: string;
  apiKey?: string;
  model: string;
  authScheme: AuthScheme;
  timeoutMs: number;
  temperature: number;
  maxTokens: number;
  maxIterations: number;
  projectRoot: string;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_TEMPERATURE = 0.2;
const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_MAX_ITERATIONS = 8;

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: { projectRoot?: string } = {},
): AppConfig {
  const provider = required(env, "LLM_PROVIDER");
  if (provider !== "inhouse") {
    throw new ConfigError("LLM_PROVIDER", "LLM_PROVIDER must be inhouse");
  }

  const baseUrl = normalizeBaseUrl(required(env, "LLM_BASE_URL"));
  const model = required(env, "LLM_MODEL");
  const authScheme = parseAuthScheme(required(env, "LLM_AUTH_SCHEME"));
  const apiKey = optional(env, "LLM_API_KEY");

  if (authScheme !== "none" && !apiKey) {
    throw new ConfigError("LLM_API_KEY", "LLM_API_KEY is required unless LLM_AUTH_SCHEME is none");
  }

  const config: AppConfig = {
    provider,
    baseUrl,
    model,
    authScheme,
    timeoutMs: optionalPositiveNumber(env, "LLM_TIMEOUT_MS", DEFAULT_TIMEOUT_MS),
    temperature: optionalNonNegativeNumber(env, "LLM_TEMPERATURE", DEFAULT_TEMPERATURE),
    maxTokens: optionalPositiveNumber(env, "LLM_MAX_TOKENS", DEFAULT_MAX_TOKENS),
    maxIterations: optionalPositiveNumber(env, "AGENT_MAX_ITERATIONS", DEFAULT_MAX_ITERATIONS),
    projectRoot: resolveConfiguredRoot(options.projectRoot ?? process.cwd()),
  };

  if (apiKey) {
    config.apiKey = apiKey;
  }

  return config;
}

function resolveConfiguredRoot(root: string): string {
  try {
    return resolveProjectRoot(root);
  } catch (error) {
    const message = error instanceof PathGuardError ? error.message : "Project root is invalid";
    throw new ConfigError("--cwd", message);
  }
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = optional(env, key);
  if (!value) {
    throw new ConfigError(key, `${key} is missing`);
  }
  return value;
}

function optional(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function parseAuthScheme(value: string): AuthScheme {
  if (value === "bearer" || value === "basic" || value === "none") {
    return value;
  }
  throw new ConfigError("LLM_AUTH_SCHEME", "LLM_AUTH_SCHEME must be bearer, basic, or none");
}

function normalizeBaseUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError("LLM_BASE_URL", "LLM_BASE_URL must be an http or https URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError("LLM_BASE_URL", "LLM_BASE_URL must be an http or https URL");
  }

  return value.replace(/\/+$/, "");
}

function optionalPositiveNumber(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = optional(env, key);
  if (raw === undefined) {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new ConfigError(key, `${key} must be a positive number`);
  }
  return value;
}

function optionalNonNegativeNumber(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = optional(env, key);
  if (raw === undefined) {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new ConfigError(key, `${key} must be a non-negative number`);
  }
  return value;
}

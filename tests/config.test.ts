import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { ConfigError } from "../src/errors.js";

const validEnv: Record<string, string> = {
  LLM_PROVIDER: "inhouse",
  LLM_BASE_URL: "https://llm.example.internal/v1/",
  LLM_API_KEY: "super-secret-key",
  LLM_MODEL: "gemma4",
  LLM_AUTH_SCHEME: "bearer",
};

describe("loadConfig", () => {
  it("loads required settings and strips a trailing slash from the base URL", () => {
    const config = loadConfig(validEnv);
    expect(config.provider).toBe("inhouse");
    expect(config.baseUrl).toBe("https://llm.example.internal/v1");
    expect(config.model).toBe("gemma4");
    expect(config.authScheme).toBe("bearer");
    expect(config.apiKey).toBe("super-secret-key");
    expect(config.timeoutMs).toBe(60_000);
    expect(config.temperature).toBe(0.2);
    expect(config.maxTokens).toBe(4096);
    expect(config.maxIterations).toBe(8);
  });

  it("rejects a missing LLM_MODEL and does not echo the API key", () => {
    const env = { ...validEnv };
    delete env.LLM_MODEL;

    try {
      loadConfig(env);
      throw new Error("expected loadConfig to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.setting).toBe("LLM_MODEL");
      expect(configError.message).toContain("LLM_MODEL");
      expect(configError.message).not.toContain("super-secret-key");
    }
  });

  it("requires LLM_API_KEY unless the auth scheme is none", () => {
    const env: Record<string, string> = { ...validEnv, LLM_AUTH_SCHEME: "none" };
    delete env.LLM_API_KEY;
    const config = loadConfig(env);
    expect(config.apiKey).toBeUndefined();

    expect(() => loadConfig({ ...validEnv, LLM_API_KEY: "" })).toThrow(/LLM_API_KEY/);
  });
});

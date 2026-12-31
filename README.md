# Coding Agent

A CLI coding agent built from scratch in TypeScript. The CLI reads a message, the loop sends in-memory history through a provider interface, and the in-house adapter calls a hosted chat-completions API. From Phase 2, the model can request read-only tools and the loop continues after the local results.

The loop does not import the hosted HTTP details. Endpoint, key, model name, and auth scheme come from `.env`.

## Setup

```bash
pnpm install
cp .env.example .env
```

Edit `.env` with the hosted model settings. Do not commit `.env`.

| Key | Required | Meaning |
|---|---|---|
| `LLM_PROVIDER` | yes | `inhouse` |
| `LLM_BASE_URL` | yes | Hosted API base URL, including `/v1` when the server expects it |
| `LLM_API_KEY` | unless auth is `none` | Key used to build the auth header |
| `LLM_MODEL` | yes | Hosted model name |
| `LLM_AUTH_SCHEME` | yes | `bearer`, `basic`, or `none` |
| `LLM_TIMEOUT_MS` | no | Request timeout, default `60000` |
| `LLM_TEMPERATURE` | no | Default `0.2` |
| `LLM_MAX_TOKENS` | no | Default `4096` |
| `AGENT_MAX_ITERATIONS` | no | Provider calls allowed in one turn, default `8` |

## Run

```bash
pnpm start
pnpm start -- --cwd /path/to/project
```

Type a message and press Enter. Leave the session with `/exit`, `/quit`, or end-of-input. `--cwd` sets the project root. The default is the current working directory.

## How a turn works

1. `runTurn` appends the user message to history.
2. The loop sends the current history and tool definitions to `ModelProvider.complete`.
3. The in-house adapter posts `{baseUrl}/chat/completions` with `fetch`.
4. The adapter maps the hosted response to `{ text, toolCalls, stopReason, usage }`.
5. On `tool_calls`, the registry validates and runs each call, the CLI prints a short activity line, and the loop calls the model again.
6. On `end`, the loop stores the assistant text and the CLI prints it.
7. On `length`, the CLI prints the partial text and a truncation notice.
8. On a provider error, the CLI prints the error and keeps the session. History keeps the user message and does not invent an assistant reply.

Phase 2 tools are read-only: `read_file`, `list_dir`, and `search`. Paths must stay inside the project root. Write, edit, and shell tools wait for Phase 3.

A turn stops at `AGENT_MAX_ITERATIONS` or after the same tool call is repeated more than 3 times.

## Tests

```bash
pnpm test
pnpm typecheck
```

Unit tests use a fake provider and do not need the network. The live smoke test runs only when `.env` exists:

```bash
pnpm smoke
```

## Live checks

These hosted-endpoint details are confirmed during smoke tests and recorded here:

- Endpoint reachability: confirmed against the configured `LLM_BASE_URL`.
- Auth scheme: `bearer` succeeded with the configured endpoint.
- Usage: the hosted chat-completions API returned `prompt_tokens`, `completion_tokens`, and `total_tokens`.
- Finish reasons: a normal reply mapped from hosted `stop` to `end`. A tool request mapped to `tool_calls`.
- Native tool calls: usable. The model returned `read_file` with `{ "path": "package.json" }`, and the loop continued to a final answer.
- Hosted reply markup: some final answers included thought-channel tags such as `<|channel>thought`. The in-house adapter strips that markup before the loop sees the text.

## Project documents

- [Project plan](docs/PROJECT_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [SRS](docs/SRS.md)
- [Technical design](docs/TECHNICAL_DESIGN.md)

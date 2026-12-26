# Coding Agent

A CLI coding agent built from scratch in TypeScript. Phase 1 is a conversation loop: the CLI reads a message, the loop sends in-memory history through a provider interface, and the in-house adapter calls a hosted chat-completions API.

The loop does not import the hosted HTTP details. Endpoint, key, model name, and auth scheme come from `.env`.

## Setup

```bash
pnpm install
cp .env.example .env
```

Edit `.env` with the hosted model settings. Do not commit `.env`.

| Key | Required | Meaning |
|---|---|---|
| `LLM_PROVIDER` | yes | `inhouse` in Phase 1 |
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
```

Type a message and press Enter. Leave the session with `/exit`, `/quit`, or end-of-input.

## How a turn works

1. The CLI appends nothing itself. `runTurn` appends the user message to history.
2. The loop sends the current history to `ModelProvider.complete`.
3. The in-house adapter posts `{baseUrl}/chat/completions` with `fetch`.
4. The adapter maps the hosted response to `{ text, toolCalls, stopReason, usage }`.
5. On `end`, the loop stores the assistant text and the CLI prints it.
6. On `length`, the CLI prints the partial text and a truncation notice.
7. On a provider error, the CLI prints the error and keeps the session. History keeps the user message and does not invent an assistant reply.

Phase 1 has no tools. Later phases add tools, approval, persistence, and context assembly on top of this same loop.

## Tests

```bash
pnpm test
pnpm typecheck
```

Unit tests use a fake provider and do not need the network. The live smoke test runs only when `.env` exists:

```bash
pnpm smoke
```

## Phase 1 live checks

These hosted-endpoint details are confirmed during the Phase 1 smoke test and recorded here:

- Endpoint reachability: not confirmed in this implementation session. `.env` was absent, and `https://ai.rolustech.com/v1/models` did not resolve from this machine.
- Auth scheme: still unconfirmed against the live endpoint. One existing local client sends `Authorization: Basic`. Continue uses an OpenAI-compatible client, which typically sends Bearer. Set `LLM_AUTH_SCHEME` after `pnpm smoke` succeeds.
- Usage: treated as absent when the hosted API omits it.
- Finish reasons: `stop`, `end`, and `eos` map to `end`. Unknown values follow the technical-design fallback.

## Project documents

- [Project plan](docs/PROJECT_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [SRS](docs/SRS.md)
- [Technical design](docs/TECHNICAL_DESIGN.md)

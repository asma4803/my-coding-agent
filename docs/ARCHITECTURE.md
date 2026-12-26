# AI Coding Agent — Architecture

**Status:** Approved  
**Date:** 21 December 2026  
**Project:** `~/coding-agent`  
**Depends on:** [PROJECT_PLAN.md](PROJECT_PLAN.md)  
**Scope of this document:** Step 2 of the collaboration workflow. Requirements are recorded in [SRS.md](SRS.md). Technical design is recorded in [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md).

## 1. Purpose

This document turns the approved project plan into a stable architecture. It decides what exists in each stage, which boundaries are real from Phase 1, and which details wait for later phases.

The architecture stays progressive. Phase 1 is a small CLI with a visible agent loop. Later phases add tools, guardrails, memory, context, extra providers, and evals without rewriting the loop.

## 2. Finalized decisions

These decisions are now part of the architecture:

1. The default and only live model in Phases 1–5 is the in-house hosted LLM.
2. The agent loop depends on a small `ModelProvider` interface from Phase 1.
3. The first adapter is `InHouseAdapter`. It speaks the hosted model's OpenAI-compatible chat-completions API.
4. Endpoint, API key, model name, auth scheme, timeout, and generation settings come from `.env`.
5. Provider-specific HTTP details stay inside the adapter. The loop never builds the hosted request.
6. Claude and other providers are added in Phase 6, and only when API access exists.
7. Writes and shell commands wait until Phase 3, after guardrails exist.
8. Memory, context, and caching remain separate components.
9. The agent loop, tool execution, and adapters are implemented in this repository. Agent frameworks are out of scope.
10. Tests use a fake provider from Phase 1. Live calls are optional smoke tests.

## 3. System context

The agent is a local CLI process. It talks to one configured model endpoint and, from Phase 2 onward, to files inside an approved project directory.

```mermaid
flowchart LR
  user[User] --> cli[CodingAgentCLI]
  cli --> model[InHouseHostedLLM]
  cli --> workspace[ApprovedProjectDirectory]
  envFile[EnvFile] --> cli
```

- The user types tasks in the terminal.
- The CLI loads configuration from `.env`.
- The in-house adapter sends chat-completions requests to the hosted model.
- Filesystem and shell tools, when they exist, operate only inside the approved project directory.

## 4. Runtime components

The target runtime has these components. Early phases implement only the ones they need.

| Component | Responsibility | First appears |
|---|---|---|
| CLI | Read user input, print assistant output, handle exit | Phase 1 |
| Config | Load and validate `.env` settings | Phase 1 |
| Agent loop | Own the turn cycle, history, and termination | Phase 1 |
| Model provider interface | Accept internal messages and return a normalized assistant result | Phase 1 |
| In-house adapter | Translate to and from the hosted chat-completions API | Phase 1 |
| Fake provider | Return scripted results for tests | Phase 1 |
| Tool registry | Hold tool definitions and dispatch execution | Phase 2 |
| Read-only tools | Read, list, and search inside the project | Phase 2 |
| Guardrails | Validate calls, sandbox paths, enforce command policy, request approval | Phase 3 |
| Mutating tools | Create, edit, and run commands behind guardrails | Phase 3 |
| Conversation memory | Hold the current session | Phase 1 in memory; Phase 4 on disk |
| Cache | Store reusable model or read-only tool results | Phase 4 |
| Context assembler | Choose what is sent to the model within a token budget | Phase 5 |
| Additional adapters | Translate other provider APIs | Phase 6 |
| Trace and evals | Record runs and score fixed tasks | Phase 7 |

Phase 1 keeps these pieces small. A single process and a handful of modules are enough. New interfaces appear when a later phase needs a testable boundary.

## 5. Phase 1 architecture

Phase 1 proves the agent loop. It has no tools.

```mermaid
flowchart TD
  cli[CLI] --> config[Config]
  cli --> loop[AgentLoop]
  config --> factory[ProviderFactory]
  factory --> inHouse[InHouseAdapter]
  factory --> fake[FakeProvider]
  loop --> memory[InMemoryHistory]
  loop --> provider[ModelProvider]
  inHouse --> provider
  fake --> provider
  inHouse --> hosted[HostedChatCompletionsAPI]
```

### 5.1 Control flow

1. The CLI loads config and creates the selected provider.
2. The user enters a message.
3. The loop appends the user message to history.
4. The loop sends the current messages to `ModelProvider.complete`.
5. The adapter returns a normalized assistant result.
6. The loop appends that result to history and prints the text.
7. If the stop reason is a final answer, the loop waits for the next user message.
8. The session ends on user exit, a maximum iteration or turn limit, or an unrecoverable API error.

Phase 1 termination does not yet include tool calls. A tool-call stop reason becomes meaningful in Phase 2.

### 5.2 Provider boundary

The loop sees only internal types:

- **Request:** messages, optional tool definitions, optional generation overrides.
- **Response:** assistant text, optional tool calls, normalized stop reason, optional usage.

Normalized stop reasons for the whole project:

- `end` — the model produced a final answer
- `tool_calls` — the model requested one or more tools
- `length` — the model hit the output limit
- `error` — the provider failed

The in-house adapter maps hosted `finish_reason` values onto this set. Unknown values become `error` or `end` according to a documented rule in technical design, and they never leak hosted field names into the loop.

### 5.3 In-house adapter

The adapter owns:

- `POST {LLM_BASE_URL}/chat/completions`
- JSON body fields used by the hosted API: `model`, `messages`, `temperature`, `max_tokens`, and later `tools`
- Auth header construction from `LLM_AUTH_SCHEME` and `LLM_API_KEY`
- Timeout handling
- Parsing `choices[0].message`, `finish_reason`, tool calls, and `usage` when present

Existing local clients already call this chat-completions shape. The current model name in those clients is `gemma4`. Continue has received OpenAI-style function tool calls from the same endpoint. Auth is still confirmed in Phase 1 because one local client sends `Authorization: Basic` and package notes say Bearer.

The adapter uses `fetch`. It does not use the OpenAI SDK.

### 5.4 Configuration

Config is loaded once at startup. Missing required values fail before the REPL starts.

Required for the in-house provider:

- `LLM_PROVIDER=inhouse`
- `LLM_BASE_URL`
- `LLM_MODEL`
- `LLM_AUTH_SCHEME` (`bearer`, `basic`, or `none`)
- `LLM_API_KEY` when the scheme is not `none`

Optional:

- `LLM_TIMEOUT_MS`
- `LLM_TEMPERATURE`
- `LLM_MAX_TOKENS`
- `AGENT_MAX_ITERATIONS`

`.env.example` contains placeholders. `.env` is gitignored. The loop and CLI read a typed config object. They do not read `process.env` throughout the codebase.

### 5.5 Phase 1 module layout

This layout is the starting point. Later phases add folders when a new concern appears.

```
src/
  cli.ts
  config.ts
  loop.ts
  history.ts
  providers/
    types.ts
    factory.ts
    inhouse.ts
    fake.ts
tests/
  loop.test.ts
  config.test.ts
  inhouse-adapter.test.ts
.env.example
```

`cli.ts` wires the process. `loop.ts` contains the agent cycle. `providers/types.ts` is the only model contract the loop imports.

## 6. Architecture evolution by phase

### Phase 2 — Tools

The loop gains a tool cycle:

1. Send messages and tool definitions to the provider.
2. If the stop reason is `tool_calls`, validate each call.
3. Execute the tool.
4. Append a tool-result message.
5. Call the provider again until a final answer or a limit.

Phase 2 tools are read-only: `read_file`, `list_dir`, and `search`. Path checks that keep reads inside the project root may be added here as simple guards. Full policy, approvals, writes, and shell wait for Phase 3.

The in-house adapter maps internal tool definitions to the hosted API's tool format and maps returned tool calls back to the internal shape.

### Phase 3 — Guardrails and mutating tools

Every tool call passes through guardrails before execution:

- schema validation
- project-root path resolution, including symlink checks
- command policy: project working directory, timeout, output cap, blocked destructive patterns
- interactive approval for writes, deletes, and shell commands

Denied or failed calls become tool-result errors. The loop continues or stops cleanly.

### Phase 4 — Memory and cache

Three stores stay separate:

- **History:** current conversation state
- **Persistent memory:** saved sessions that can be resumed later
- **Cache:** identical model requests and pure read-only tool results, invalidated when the source file changes

### Phase 5 — Context

The loop stops sending raw history blindly. A context assembler builds the provider request from:

- system instructions
- recent turns kept verbatim
- summarized older turns
- selected file excerpts
- recent tool results

The starting context budget is the hosted model's configured length. Local Continue configuration currently records 32768 tokens for this model. Phase 5 confirms the live limit.

### Phase 6 — Additional providers

The factory gains more adapters. `LLM_PROVIDER` selects the adapter. Each adapter maps its own auth, message format, tool-call format, stop reasons, and usage fields. The loop does not change.

If no second provider is available, Phase 6 still documents the adapter contract and keeps the in-house adapter as the working default.

### Phase 7 — Evals and traces

A runner executes fixed tasks against a chosen provider and configuration. Each run writes a trace: messages, tool calls, stop reasons, token usage when available, and pass or fail.

## 7. Technology choices

| Choice | Decision | Why |
|---|---|---|
| Language | TypeScript | Matches the project direction and keeps types on messages, tools, and config |
| Runtime | Node.js 24 | Already installed; includes `fetch` and `--env-file` |
| Package manager | pnpm | Already installed |
| CLI | Node `readline` | Enough for a REPL; no CLI framework in Phase 1 |
| HTTP | `fetch` inside adapters | Keeps the hosted request visible |
| Env loading | Node `--env-file=.env` | Avoids an extra dependency |
| Validation | `zod` from Phase 2 | Tool arguments need a schema checker |
| Tests | Vitest | TypeScript-native unit and integration tests |
| Persistence | JSON files in Phase 4 | Enough for sessions and traces |
| Model SDK | None in the initial scope | An SDK would hide the request cycle |

Excluded: LangChain, LangGraph, Vercel AI SDK agent helpers, OpenAI SDK, and any library that owns the agent loop.

## 8. Dependency rules

These rules keep the architecture stable as phases are added:

1. The CLI may depend on config, the loop, and the provider factory.
2. The loop may depend on history, the provider interface, and later on tools, guardrails, and context.
3. The loop must not import `inhouse.ts` or any other concrete adapter.
4. Adapters may depend on config and internal provider types.
5. Adapters must not import the CLI or the loop.
6. Tools must not call the model.
7. Guardrails wrap tool execution. Tools do not implement their own approval UI.
8. Cache and persistent memory are optional collaborators of the loop. They are not hidden inside the adapter.
9. Tests may use the fake provider in place of the in-house adapter.

## 9. Phase and component dependencies

- Phase 2 needs Phase 1 history, termination, config, and the provider interface.
- Phase 3 needs Phase 2 tool calls and results.
- Phase 4 needs the Phase 1–3 message and tool-result shapes.
- Phase 5 needs history, tool results, and a token budget.
- Phase 6 needs a loop that already uses the provider interface with tools and stop reasons.
- Phase 7 needs the fake provider and scripted tasks that exercise tools and guardrails.

Implementation still proceeds one phase at a time. A phase starts only after the previous phase meets its Definition of Done.

## 10. Security boundaries

Even in the architecture stage, these boundaries are fixed:

- Model output is untrusted.
- Secrets stay in `.env` and in memory. Logs and traces redact API keys.
- From Phase 2, file tools resolve paths against the approved project root.
- From Phase 3, writes and commands require policy checks and, where specified, user approval.
- Tool failures return to the model as results. They do not crash the process unless the failure is unrecoverable.

## 11. Open items for Phase 1 implementation

These items do not block architecture approval. They are confirmed during Phase 1:

1. The live auth scheme accepted by the hosted endpoint: Bearer, Basic, or none.
2. Whether the hosted API returns `usage` on chat completions.
3. The exact `finish_reason` values returned by the live endpoint.
4. Reachability of `LLM_BASE_URL` from the development machine.

Until those checks run, the adapter treats auth scheme as configuration and treats missing usage as absent rather than zero.

## 12. What this document does not decide

The following belong to later workflow steps:

- Functional and non-functional requirements: SRS
- Exact TypeScript interfaces, message field names, and sequence diagrams: technical design
- Source code, package setup, and tests: implementation

## 13. Next step

Review [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md). Implementation starts only after that review.

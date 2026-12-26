# AI Coding Agent — Project Plan

**Status:** Approved  
**Date:** 21 December 2026  
**Revision:** Initial model provider changed from Anthropic Claude to the in-house hosted LLM  
**Project:** `~/coding-agent`  
**Scope of this document:** Step 1 of the collaboration workflow. Architecture is recorded in [ARCHITECTURE.md](ARCHITECTURE.md). Requirements are recorded in [SRS.md](SRS.md). Technical design is recorded in [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md).

The existing `~/cli-ai-agent` folder is a separate Python caption pipeline. This project is new.

The plan, architecture, and SRS are approved. Technical design is recorded in [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md). After that review, implementation starts one phase at a time.

## Revision note

The first live model is the in-house hosted LLM. Anthropic Claude and other providers stay in the later provider phase, and only when API access is available.

This revision makes four architecture changes and leaves the phased learning order otherwise intact:

- The default provider is the in-house hosted model.
- Endpoint, API key if required, model name, and related settings come from `.env`.
- The agent loop talks to a small provider interface from Phase 1.
- The first adapter speaks the hosted model's OpenAI-compatible chat-completions API.

## 1. Project vision and objectives

Build a CLI coding agent in TypeScript and Node.js whose internals stay visible. The agent loop, tool calling, permissions, memory, context assembly, and provider adapters are implemented in this repository.

Two objectives:

- Produce a working coding agent that can hold a conversation, call local tools, and operate inside a project directory.
- Learn how modern coding agents work by building those mechanisms directly.

Reference concepts from systems such as Claude Code (loop, tools, permissions, context) inform the design. The implementation stays original.

The project follows a progressive architecture. It starts as a simple CLI application, grows into a modular agent runtime, and then becomes an extensible coding agent. Interfaces and abstractions appear when growing complexity justifies them.

## 2. Learning objectives and expected outcomes

By the end of the initial scope, the developer should be able to explain and implement:

- The difference between one LLM completion and an agent loop with termination conditions.
- The tool-calling lifecycle: schema, model request, validation, execution, result, continuation.
- Why filesystem and shell tools need a policy layer before they run.
- The distinction among conversation state, persistent memory, cache, and model context.
- How a context budget decides what the model sees.
- How a provider adapter keeps the loop independent of the in-house hosted model, Anthropic, or another compatible endpoint.
- How to measure tool-call accuracy, task completion, token use, and regressions.

Expected outcome: a CLI that can be pointed at a local project, answer questions about the code, and make approved edits, with tests and a small eval set.

The learning method for every phase is:

1. **Concept.** Explain what is being built and why it matters.
2. **Theory.** Explain how the underlying mechanism works.
3. **Architecture.** Describe the components and their interactions.
4. **Implementation.** Break the work into small coding tasks.
5. **Testing.** Validate the implementation with practical examples.
6. **Review.** Explain the important code, decisions, and trade-offs.
7. **Completion.** Confirm the phase Definition of Done before proceeding.

One new mechanism is introduced at a time.

## 3. Proposed progressive architecture

**Stage 1 — Simple CLI (Phases 1–2).** One process, a REPL, conversation history in memory, and one model adapter for the in-house hosted LLM. The loop calls a small `ModelProvider` interface. Tools are added as plain functions once the loop works.

**Stage 2 — Modular runtime (Phases 3–5).** Split loop, tools, guardrails, storage, and context assembly when each concern becomes hard to test in one file. Interfaces appear at those boundaries.

**Stage 3 — Extensible agent (Phases 6–7).** Additional provider adapters, eval harness, and traces. New tools and providers plug in without rewriting the loop.

Abstraction rule: Phase 1 introduces only the provider boundary that this project now needs. The loop depends on an internal request and response shape. One adapter translates that shape to the hosted model's API. Endpoint, key, model name, timeout, and generation settings are loaded from configuration. A fake model is used in tests from Phase 1 so the loop can be tested without the network. Additional adapters wait until Phase 6.

The provider interface stays small:

- Input: internal messages, optional tool definitions, and generation settings.
- Output: assistant text and/or tool calls, a normalized stop reason, and usage when the API returns it.

The in-house adapter owns the hosted API details: URL path, auth header, request JSON, and response parsing. The loop does not import those details.

Architectural principles that guide the whole project:

1. Build the agent loop in this repository. Do not start with LangChain, LangGraph, or another framework that owns the execution cycle.
2. Introduce abstraction gradually. The Phase 1 provider interface is included because configuration and future providers must stay outside the loop.
3. Keep model integrations behind provider adapters. The first adapter is the in-house hosted model.
4. Evolve coding tools incrementally, starting with read-only filesystem operations.
5. Keep memory, context, and caching as separate concerns.
6. Treat model-generated tool calls as untrusted. Validate, restrict, and approve them.
7. Add tests and measurable checks in every phase.
8. Learn the mechanism before introducing a library or pattern for it.

## 4. High-level component diagram

Target shape after Stage 3. Early phases implement the loop, configuration, and the in-house adapter. Later adapters are added in Phase 6.

```mermaid
flowchart TD
  envFile[EnvConfig] --> provider[ModelProvider]
  cli[CLI_REPL] --> loop[AgentLoop]
  loop --> context[ContextAssembler]
  loop --> provider
  provider --> inHouse[InHouseAdapter]
  provider --> anthropic[AnthropicAdapter]
  provider --> otherCompat[OtherCompatibleAdapter]
  loop --> tools[ToolRegistry]
  tools --> guard[Guardrails]
  guard --> fsTools[FilesystemTools]
  guard --> shell[ShellTool]
  loop --> memory[ConversationMemory]
  memory --> persist[PersistentStore]
  loop --> cache[ResponseAndToolCache]
  loop --> trace[TraceAndEvals]
  context --> memory
  context --> fsTools
```

Phase 1 contains the CLI, the loop, in-memory history, `.env` configuration, the provider interface, and the in-house adapter. Phase 2 adds the tool registry and read-only tools. Phase 3 inserts guardrails in front of every tool. Phase 6 adds further adapters. Later phases add the remaining boxes.

## 5. Recommended technology stack and justification

Local environment at planning time: Node.js v24.14.1, npm 11.19.1, and pnpm 10.33.0.

- **TypeScript + Node.js 24.** Matches the project direction. Built-in `fetch`, optional `node:test`, stable ESM, and `--env-file` for loading `.env` without an extra package.
- **pnpm.** Already installed. Strict dependency layout and fast installs. npm remains acceptable if a later constraint requires it.
- **CLI.** Node `readline` for the REPL. No CLI framework in Phase 1. A small argument parser can be added when flags such as `--cwd` and `--model` appear.
- **Model access in Phase 1.** Direct `fetch` from the in-house adapter to the hosted model's OpenAI-compatible chat-completions API. This keeps request shape, finish reasons, and tool-call fields visible. The loop never builds that HTTP request.
- **Hosted model API.** Existing local clients call `POST {baseUrl}/chat/completions` with `model`, `messages`, and optional `temperature`, `max_tokens`, and `response_format`. The current model name in those clients is `gemma4`. Continue has already received OpenAI-style function tool calls from this endpoint. Auth in existing clients is not fully consistent: one client sends `Authorization: Basic`, and the package notes say Bearer. Phase 1 confirms the accepted scheme against the live endpoint and records it in configuration.
- **Schema validation.** `zod` starting in Phase 2, when tool arguments must be checked. It validates data. It does not run the agent.
- **Tests.** Vitest for TypeScript unit and integration tests. A scripted fake model drives loop tests. Live hosted-model tests run only when the `.env` settings are present.
- **Config.** A gitignored `.env` file, loaded by Node. `.env.example` holds placeholders only. Provider-specific values stay in configuration and in the adapter.
- **Storage.** In-memory first. JSON files on disk when persistence is introduced in Phase 4. A database is out of initial scope.
- **Excluded.** LangChain, LangGraph, the Vercel AI SDK agent helpers, the OpenAI SDK, and similar libraries that hide the request cycle or the agent loop.

### Configuration

Phase 1 reads at least these settings from `.env`:

- `LLM_PROVIDER` — default `inhouse`
- `LLM_BASE_URL` — hosted API base URL, including `/v1` when the server expects it
- `LLM_API_KEY` — used when the endpoint requires a key
- `LLM_MODEL` — model name, for example the currently hosted model
- `LLM_AUTH_SCHEME` — `bearer`, `basic`, or `none`, confirmed during the Phase 1 smoke test
- `LLM_TIMEOUT_MS` — request timeout
- `LLM_TEMPERATURE` and `LLM_MAX_TOKENS` — optional generation defaults

The implementation does not hardcode the endpoint, key, model name, or auth header. Changing those values is a configuration change.

## 6. Detailed development roadmap

The original phase order ships file writes and shell execution in Phase 2, then adds guardrails in Phase 3. Mutating tools should run only after a policy layer exists. The learning order stays the same; the dangerous tools move behind that layer.

Recommended sequence:

1. **Phase 1 — Agent loop.** Conversation with the in-house hosted model through the provider interface, `.env` configuration, history, termination.
2. **Phase 2 — Tool calling and read-only tools.** Schemas, registry, lifecycle. Tools: read file, list directory, search files and content.
3. **Phase 3 — Guardrails, then mutating tools.** Validation, project-root sandbox, command policy, approvals, failure handling. Then create/edit files and execute commands through that policy.
4. **Phase 4 — Memory, persistence, and caching.** Keep these three concepts separate.
5. **Phase 5 — Context engineering.** Budgets, history trimming, summarization, relevant-file selection.
6. **Phase 6 — Additional providers.** Add adapters for Claude and other compatible providers when API access exists. The loop and the in-house adapter stay in place.
7. **Phase 7 — Evals, observability, and regression.** Formal dataset and traces. Unit tests and a short manual checklist still ship with every earlier phase.

Phase 6 stays after context work. By then the adapter contract already includes messages, tools, stop reasons, and usage, so a second provider can be added against a stable loop. Provider switching does not depend on context engineering technically; the order is for learning.

Realistic pace for one developer, part time: about 10 to 15 weeks. Phase 1 is 1–2 weeks. Phases 2, 3, 5, and 7 are the longer ones.

Each phase follows the learning method in section 2. One new mechanism at a time.

### Phase 1 — Agent loop

- Understand what an AI agent is, and how it differs from a single LLM request.
- Load model settings from `.env`.
- Define the small provider interface and implement the in-house adapter against the hosted chat-completions API.
- Build the basic loop: send internal messages through the provider, read the normalized stop reason, finish or continue.
- Handle user input and model responses.
- Keep conversation history in memory.
- Stop on a final text answer, user exit, maximum iteration count, or API error.

### Phase 2 — Tool calling

- Define tools with names, descriptions, and JSON schemas.
- Register and execute tools.
- Pass tool definitions through the provider interface. The in-house adapter maps them to the hosted API's tool format.
- Return tool results to the model and continue the loop.
- Implement read file, list directory, and search by filename and content.
- Confirm live tool calling against the hosted model. Continue has already observed OpenAI-style function calls from this endpoint; Phase 2 verifies that behavior for this agent.
- Leave writes, deletes, and shell execution for Phase 3.

### Phase 3 — Guardrails, then mutating tools

- Validate model-generated tool calls.
- Restrict filesystem access to the approved project root.
- Apply command execution policy: locked working directory, timeout, output cap, blocked destructive patterns.
- Require user approval for writes, deletes, and shell commands.
- Return structured tool failures to the model.
- Then add create file, edit file, and run command behind that policy.

### Phase 4 — Memory, persistence, and caching

- Keep conversation history, persistent session storage, and caches as separate stores.
- Persist and resume a session.
- Cache identical model requests and pure read-only tool results.
- Invalidate a cached read when the underlying file changes.
- Record token and cost for a session when the hosted API returns usage. If usage is absent, record that gap rather than inventing counts.

### Phase 5 — Context engineering

- Count tokens and allocate a context budget.
- Trim and summarize older conversation history.
- Select relevant files and code for the current task.
- Collect project-level context without sending the whole repository.
- Use the hosted model's configured context length as the starting budget. Local Continue configuration currently records 32768 tokens for this model; Phase 5 confirms the live limit.

### Phase 6 — Additional providers

- Keep the Phase 1 provider interface.
- Add an Anthropic adapter when an API key is available.
- Add another compatible adapter only if a second endpoint is needed.
- Select the provider with `LLM_PROVIDER` and provider-specific `.env` values.
- Keep the core loop independent of any one provider.
- Record capability differences, such as tool-call format, stop reasons, and usage fields, inside each adapter.

### Phase 7 — Evals, testing, and observability

- Build a small evaluation dataset of representative coding tasks.
- Measure tool-calling accuracy, task completion, token use, and cost.
- Write an execution trace for each run.
- Compare at least two agent configurations and catch regressions.

## 7. Phase dependencies and implementation sequence

- Phase 2 depends on Phase 1 history, termination, and the provider interface. Tool results are just more messages in the loop. Tool definitions are passed through the same interface.
- Phase 3 depends on Phase 2 tool calls. Read-only tools can ship with path checks; write and shell wait for approvals and command policy.
- Phase 4 depends on a stable message and tool-result shape from Phases 1–3.
- Phase 5 depends on history, tool results, and token usage. Caching from Phase 4 is an optimization input, not a prerequisite for the first budget logic.
- Phase 6 depends on a loop that already sends tools and reads stop reasons through the provider interface, so a second adapter can be added without changing the loop.
- Phase 7 depends on scripted tasks that use tools and guardrails. The fake model from Phase 1 is the base of the eval harness.

Implementation proceeds one phase at a time. A phase starts only after the previous phase meets its Definition of Done and has been reviewed.

## 8. Learning objectives for each phase

**Phase 1.** An agent is a loop: send messages, read the stop reason, either finish or continue. A single completion has no loop, no tools, and no external state. The provider adapter translates between the loop's internal messages and the hosted API. Termination covers a final text answer, a user exit, a maximum iteration count, and an API error.

**Phase 2.** The model does not run tools. It returns a structured tool request. The runtime validates the request, executes local code, appends the result, and calls the model again. The adapter maps the hosted model's tool-call format into the loop's internal tool-call shape.

**Phase 3.** Model output is untrusted. Paths must stay inside the approved project root, including `..` and symlink escapes. Shell commands need an allow/deny policy and approval for destructive actions. Tool errors return to the model as results so the loop can recover.

**Phase 4.** Conversation history is the current session. Persistent memory is information kept for a later session. A cache stores a previous result to avoid repeating work, and it needs an invalidation rule. These are separate stores.

**Phase 5.** The context window is a budget. The assembler chooses system instructions, recent turns, tool results, and file excerpts. Older turns may be summarized. Files are included because they are relevant to the task, not because they exist.

**Phase 6.** Providers differ in message format, tool-call format, auth, streaming, and usage fields. The loop speaks one internal format. Each adapter translates. Adding a provider means adding an adapter and configuration.

**Phase 7.** Agent quality is measured on fixed tasks: did it call the right tool, did it finish, how many tokens did it use, and did a change regress a previously passing task.

## 9. Scope and deliverables for each phase

**Phase 1 deliverables**

- TypeScript CLI with a REPL in `~/coding-agent`.
- `.env.example` and config loading for provider, base URL, API key, model name, auth scheme, timeout, and generation defaults.
- Small `ModelProvider` interface used by the agent loop.
- In-house adapter that calls the hosted chat-completions API with `fetch`.
- In-memory conversation history.
- Loop limits and clear exit behavior.
- README explaining the loop, the adapter boundary, and `.env` setup.
- Tests with a fake model: multi-turn history, exit, and max-iteration stop.
- Adapter tests that map a sample hosted response into the internal assistant message.
- Optional live smoke test when `.env` is configured.

Out of scope: tools, streaming UI, Claude, and other live providers.

**Phase 2 deliverables**

- Tool definition format: name, description, JSON schema.
- Registry and executor.
- Read file, list directory, search by filename and by content.
- Provider support for sending tool definitions and reading tool calls from the hosted model.
- Loop continuation after tool results, including multiple tool calls in one model turn if the API returns them.
- Tests for schema rejection, unknown tools, and a scripted read-then-answer task.
- A live check that the hosted model can request at least one read-only tool.

Out of scope: writes, deletes, shell.

**Phase 3 deliverables**

- Argument validation before execution.
- Project-root sandbox for all filesystem tools.
- Command policy: working directory locked to the project, timeout, output size cap, blocked destructive patterns.
- Interactive approval for writes, deletes, and shell commands.
- Structured tool errors returned to the model.
- Create file, edit file, and run command, all behind the policy.
- Tests for path traversal, denied commands, rejected approval, and tool failure recovery.

**Phase 4 deliverables**

- Session persistence to disk and resume.
- Separate cache for identical model requests and for pure read-only tool results.
- Invalidation when the underlying file changes.
- A short note recording token and cost for a session, using hosted usage fields when present.
- Tests that a cache hit skips work and that a file edit invalidates the cached read.

**Phase 5 deliverables**

- Token counting and a configurable context budget.
- History trimming and summarization of older turns.
- Selection of relevant files for the current task, within the budget.
- Tests that an oversized history is reduced and that required recent tool results are kept.

**Phase 6 deliverables**

- Anthropic adapter, added only when API access is available.
- Any other adapter required by a newly available compatible endpoint.
- Config switch through `LLM_PROVIDER` without changing the loop.
- Tests that the loop runs unchanged against the fake provider, the in-house adapter fixtures, and each new adapter's translation fixtures.

If no second provider is available yet, Phase 6 still documents the adapter contract and leaves the in-house adapter as the working default.

**Phase 7 deliverables**

- Eval dataset of representative coding tasks with expected tool use and success checks.
- Runner that records pass/fail, tool-call accuracy, iterations, tokens, and cost.
- Execution trace written per run for debugging.
- Comparison of at least two configurations, for example with and without context trimming.

## 10. Testing and validation strategy

- **Unit tests** for the loop, config loading, adapter request and response mapping, schema validation, path sandbox, command policy, cache keys, and context budget. The fake model returns scripted assistant messages, including tool calls and malformed calls.
- **Integration tests** run the CLI loop against a temporary project directory with the fake model.
- **Live smoke tests** call the in-house hosted model only when `.env` is present. They are optional in normal test runs.
- **Safety tests** are mandatory from Phase 3: `../` paths, symlink escape, command outside the project, and user denial.
- **Manual checklist** at the end of each phase, using a small sample repository.
- **Evals** in Phase 7 reuse the same tasks so later phases can be compared with earlier ones.

Each phase is reviewed before the next begins: what the code does, why the boundary was drawn there, and what was left out.

## 11. Definition of Done for each phase

**Phase 1.** A user can start the CLI with settings from `.env`, hold a multi-turn conversation with the in-house hosted model, exit cleanly, and see the loop stop at the iteration limit. History is sent on the next turn. The loop depends on the provider interface. Fake-model tests pass. No endpoint, key, or model name is hardcoded in the agent loop.

**Phase 2.** The agent can answer a question that requires reading or searching a local file, by requesting a tool and continuing after the result. Invalid tool calls are rejected and reported. No write or shell tool exists yet.

**Phase 3.** Read tools cannot leave the project root. Writes and commands require approval. A denied or failed tool returns an error result and the loop continues or stops cleanly. Approved edits and commands work inside the project.

**Phase 4.** A session can be saved and resumed. Memory, persistence, and cache are separate modules. A repeated identical read can hit cache, and a changed file misses cache.

**Phase 5.** A long conversation stays within the configured budget. The agent can still use recent tool results and selected files. Token counts are visible for the turn when the model or the local counter can supply them.

**Phase 6.** The same loop runs against the in-house adapter and, when available, against a second provider by configuration. Adding a provider means adding an adapter.

**Phase 7.** The eval runner executes the dataset, writes traces, and reports completion rate, tool-call accuracy, and token use. A known regression fails the run.

The initial project is done when Phases 1–7 meet these criteria and the README explains how to run, test, and configure the agent.

## 12. Potential technical challenges and architectural trade-offs

- **Nondeterminism.** Live model tests are flaky. Correctness of the runtime is tested with the fake model; live runs are smoke checks and evals.
- **Hosted API compatibility.** The first adapter must match the live endpoint: chat-completions path, auth scheme, model name, and response fields. Existing local clients disagree on Basic versus Bearer auth, so Phase 1 confirms the scheme with a smoke test and stores it in `.env`.
- **Tool-call reliability.** Continue has received OpenAI-style function calls from this hosted model. Phase 2 still verifies that the model returns usable tool calls for this agent's schemas. If native tool calls prove unreliable, the fallback is a documented adapter change, not a change to the loop.
- **Malformed tool calls.** The model may invent tool names or invalid JSON. The executor rejects them and returns an error result instead of throwing out of the loop.
- **Infinite loops.** A hard iteration cap and a repeated-identical-tool-call detector stop runaway sessions.
- **Prompt injection in files.** File contents can contain instructions. Guardrails still constrain tools; the system prompt states that file text is data. This reduces risk and does not remove it.
- **Path and shell safety.** String prefix checks are insufficient. Resolve real paths, reject escapes, set timeouts, and cap output. Full OS sandboxing (containers, seccomp) is a later enhancement.
- **Provider interface in Phase 1.** The earlier plan delayed this interface until a second provider existed. The interface now belongs in Phase 1 because the loop must stay free of hardcoded endpoint, key, and model settings, and because later providers must plug in without rewriting the loop. The interface stays small: one request shape, one response shape, one in-house adapter.
- **Raw `fetch` vs. SDK.** Raw calls teach the hosted protocol. An SDK would hide the request cycle this project is meant to teach. Phase 1 uses `fetch` inside the adapter.
- **Summarization quality.** A summary can drop a fact the next turn needs. Keep recent turns verbatim and summarize only older history.
- **Cost and usage.** A self-hosted model may omit token usage or price fields. Log whatever the API returns, and use a local token estimate in Phase 5 when needed.
- **Network reachability.** The hosted endpoint must be reachable from the development machine. Live smoke tests are skipped when it is not.

## 13. Future enhancements beyond the initial scope

Outside the initial scope, and only after Phase 7:

- Streaming token output in the terminal.
- Diff-based edits and a patch review step.
- Git status, diff, and commit tools under the same approval policy.
- MCP client so external tools can be registered.
- Subagents for isolated subtasks.
- Project instruction files loaded into context.
- Containerized command execution.
- A non-interactive mode for evals and scripts: `agent run "task"`.
- Additional hosted or commercial providers beyond the Phase 6 adapters.

## Collaboration workflow

1. **Project planning.** This document. Review and finalize it together.
2. **Architecture finalization.** Refine architecture, technology choices, phases, and dependencies.
3. **Software Requirements Specification.** Convert the approved plan into functional and non-functional requirements.
4. **Technical design.** Define component responsibilities, interfaces, data structures, execution flows, and technical decisions.
5. **Implementation.** Implement one phase at a time, starting with the basic agent loop.
6. **Validation and iteration.** Test each phase, review the implementation, document learnings, and only then proceed.

## Next step

Review [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md) and [implementation-flow.html](implementation-flow.html). Implementation starts only after that review.

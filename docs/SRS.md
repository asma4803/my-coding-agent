# AI Coding Agent — Software Requirements Specification

**Status:** Approved  
**Date:** 22 December 2026  
**Project:** `~/coding-agent`  
**Depends on:** [PROJECT_PLAN.md](PROJECT_PLAN.md), [ARCHITECTURE.md](ARCHITECTURE.md)  
**Scope of this document:** Step 3 of the collaboration workflow. Technical design is recorded in [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md). Implementation starts only after technical design review.

## 1. Introduction

### 1.1 Purpose

This SRS defines what the CLI coding agent must do, how it must behave, and how each requirement will be accepted. It is the contract for technical design and phased implementation.

### 1.2 Scope

The product is a local TypeScript CLI that:

- holds a multi-turn conversation with the in-house hosted LLM
- later calls local coding tools inside an approved project directory
- keeps model access behind a provider adapter
- grows through seven learning phases without rewriting the agent loop

In scope for the initial product: Phases 1–7 as defined in the project plan.

Out of scope for the initial product: IDE plugins, streaming terminal UI, MCP, subagents, container sandboxing, Git commit tools, and live providers other than the in-house model until Phase 6 and only when access exists.

### 1.3 Definitions

| Term | Meaning |
|---|---|
| Agent loop | The cycle that sends messages to a model, reads the result, and either finishes or continues |
| Provider | A model backend reached through an adapter |
| Adapter | Code that translates between internal messages and one provider API |
| Tool | A local function the model may request, such as reading a file |
| Guardrail | A check that runs before a tool executes |
| History | The current session's messages |
| Memory | Information kept for a later session |
| Cache | A stored previous result reused to avoid repeating work |
| Context | The messages and excerpts assembled for one model call |
| Project root | The approved directory the agent may inspect or change |

### 1.4 References

- Project plan: `docs/PROJECT_PLAN.md`
- Architecture: `docs/ARCHITECTURE.md`

## 2. Overall description

### 2.1 Product perspective

The agent is a standalone CLI. It depends on:

- Node.js 24
- a reachable in-house hosted LLM
- a local `.env` file
- a local project directory, once tools exist

It does not depend on an agent framework, a model SDK, or a database.

### 2.2 Users

The primary user is the developer running the CLI on a local machine. The same person reviews tool approvals from Phase 3 onward.

### 2.3 Operating environment

- Linux development machine
- Terminal session
- Network access to `LLM_BASE_URL` for live model calls
- Read access to the approved project directory; write access from Phase 3 when the user approves mutations

### 2.4 Assumptions

- The hosted model exposes an OpenAI-compatible `POST {LLM_BASE_URL}/chat/completions` API.
- The model name, endpoint, and credentials are supplied by the user in `.env`.
- The hosted model can return assistant text. Native tool calling is verified in Phase 2.
- Auth scheme is one of `bearer`, `basic`, or `none`, confirmed during Phase 1.
- The user has permission to read, and later modify, the chosen project root.

### 2.5 Constraints

- The agent loop is implemented in this repository.
- Provider endpoint, key, model name, and auth header are not hardcoded.
- The loop depends on the provider interface, not on a concrete adapter.
- Mutating tools are unavailable until guardrails exist.
- Secrets are not written to logs or traces.
- Implementation proceeds one phase at a time.

## 3. External interfaces

### 3.1 User interface

The product is a terminal REPL.

- The user types a message and submits it.
- The agent prints assistant text.
- From Phase 2, the agent may print a short tool-activity line.
- From Phase 3, the agent asks for approval before writes, deletes, and shell commands.
- The user can exit the session with a documented command such as `/exit`.

### 3.2 Model interface

Phase 1 live interface:

- Method: `POST`
- Path: `{LLM_BASE_URL}/chat/completions`
- Body includes `model` and `messages`
- Optional body fields: `temperature`, `max_tokens`, and from Phase 2 `tools`
- Auth header is built from `LLM_AUTH_SCHEME` and `LLM_API_KEY`

The loop never constructs this HTTP request. The in-house adapter does.

### 3.3 Configuration interface

Startup reads `.env` through Node `--env-file`. Required and optional keys are listed in FR-CFG.

### 3.4 Filesystem and process interface

From Phase 2, tools read the local filesystem under the project root. From Phase 3, approved tools may write files and run commands with the working directory locked to the project root.

## 4. Functional requirements

Each requirement has an ID, a phase, and a statement. "Shall" means mandatory for that phase's Definition of Done.

### 4.1 Configuration

**FR-CFG-01** Phase 1. The agent shall load configuration from `.env` at startup.

**FR-CFG-02** Phase 1. The agent shall require `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_AUTH_SCHEME` for the in-house provider.

**FR-CFG-03** Phase 1. The agent shall require `LLM_API_KEY` when `LLM_AUTH_SCHEME` is `bearer` or `basic`.

**FR-CFG-04** Phase 1. The agent shall accept optional `LLM_TIMEOUT_MS`, `LLM_TEMPERATURE`, `LLM_MAX_TOKENS`, and `AGENT_MAX_ITERATIONS`.

**FR-CFG-05** Phase 1. The agent shall refuse to start the REPL when a required setting is missing or invalid, and shall print a clear error that does not include the API key.

**FR-CFG-06** Phase 1. `.env.example` shall list every supported key with placeholder values.

**FR-CFG-07** Phase 1. `.env` shall be gitignored.

**FR-CFG-08** Phase 1. Application code shall read a typed config object. Provider URL, key, model name, and auth scheme shall not be hardcoded.

**FR-CFG-09** Phase 6. The agent shall select the adapter from `LLM_PROVIDER` without changing the loop.

### 4.2 CLI and session

**FR-CLI-01** Phase 1. The agent shall start an interactive REPL.

**FR-CLI-02** Phase 1. The agent shall accept a user message, send it through the loop, and print the assistant reply.

**FR-CLI-03** Phase 1. The agent shall keep the session open for further messages until the user exits.

**FR-CLI-04** Phase 1. The agent shall exit cleanly on the documented exit command and on end-of-input.

**FR-CLI-05** Phase 1. The agent shall print a readable error when a model call fails, then either continue the session or stop according to the failure type defined in technical design.

**FR-CLI-06** Phase 2. The agent shall accept a project root, defaulting to the current working directory unless technical design specifies a flag.

**FR-CLI-07** Phase 3. The agent shall prompt the user to approve or deny a write, delete, or shell command before execution.

**FR-CLI-08** Phase 4. The agent shall support saving and resuming a session through a documented CLI action.

### 4.3 Agent loop and history

**FR-LOOP-01** Phase 1. The loop shall append each user message to in-memory history.

**FR-LOOP-02** Phase 1. The loop shall send the current history to the provider interface.

**FR-LOOP-03** Phase 1. The loop shall append the assistant result to history.

**FR-LOOP-04** Phase 1. The loop shall include prior turns in later model calls in the same session.

**FR-LOOP-05** Phase 1. The loop shall stop the current turn when the provider returns stop reason `end`.

**FR-LOOP-06** Phase 1. The loop shall stop the current turn when the provider returns stop reason `length`, and shall tell the user the reply was truncated.

**FR-LOOP-07** Phase 1. The loop shall stop the current turn when the provider returns stop reason `error` or the adapter throws a provider error.

**FR-LOOP-08** Phase 1. The loop shall enforce `AGENT_MAX_ITERATIONS` so a turn cannot continue without bound.

**FR-LOOP-09** Phase 1. The loop shall call only the provider interface. It shall not import a concrete adapter.

**FR-LOOP-10** Phase 2. When the stop reason is `tool_calls`, the loop shall execute the requested tools, append tool results, and call the provider again.

**FR-LOOP-11** Phase 2. The loop shall support more than one tool call in a single model response when the provider returns them.

**FR-LOOP-12** Phase 2. The loop shall stop a turn that repeats the same tool call with the same arguments beyond a documented limit.

**FR-LOOP-13** Phase 5. The loop shall send the context assembler's output to the provider, not the raw unbounded history.

### 4.4 Model provider

**FR-PROV-01** Phase 1. The product shall define a provider interface with one completion operation.

**FR-PROV-02** Phase 1. A completion request shall include internal messages and optional generation settings.

**FR-PROV-03** Phase 1. A completion response shall include assistant text, normalized stop reason, optional tool calls, and optional usage.

**FR-PROV-04** Phase 1. Normalized stop reasons shall be `end`, `tool_calls`, `length`, and `error`.

**FR-PROV-05** Phase 1. The in-house adapter shall call the hosted chat-completions API with `fetch`.

**FR-PROV-06** Phase 1. The in-house adapter shall send `model` and `messages`, and shall send configured temperature and max tokens when those settings exist.

**FR-PROV-07** Phase 1. The in-house adapter shall apply the configured auth scheme.

**FR-PROV-08** Phase 1. The in-house adapter shall enforce the configured timeout.

**FR-PROV-09** Phase 1. The in-house adapter shall map the hosted response into the internal completion response.

**FR-PROV-10** Phase 1. The in-house adapter shall treat missing usage as absent.

**FR-PROV-11** Phase 1. A fake provider shall return scripted completion responses for tests.

**FR-PROV-12** Phase 2. A completion request shall be able to include tool definitions.

**FR-PROV-13** Phase 2. The in-house adapter shall map internal tool definitions to the hosted tool format and map returned tool calls back to the internal shape.

**FR-PROV-14** Phase 2. If the hosted model does not return usable native tool calls, the project shall record that finding and change only the adapter, not the loop.

**FR-PROV-15** Phase 6. An additional adapter shall be addable without changing the loop.

**FR-PROV-16** Phase 6. If no second provider is available, the in-house adapter shall remain the working default.

### 4.5 Tools

**FR-TOOL-01** Phase 2. Each tool shall have a name, description, and argument schema.

**FR-TOOL-02** Phase 2. The agent shall provide `read_file`, `list_dir`, and `search`.

**FR-TOOL-03** Phase 2. `read_file` shall return the contents of a text file under the project root, or a structured error.

**FR-TOOL-04** Phase 2. `list_dir` shall return entries of a directory under the project root, or a structured error.

**FR-TOOL-05** Phase 2. `search` shall find matching file names or file contents under the project root, or a structured error.

**FR-TOOL-06** Phase 2. The agent shall reject an unknown tool name and return that error to the model.

**FR-TOOL-07** Phase 2. The agent shall reject tool arguments that fail schema validation and return that error to the model.

**FR-TOOL-08** Phase 2. Write, delete, and shell tools shall not be registered.

**FR-TOOL-09** Phase 2. File tools shall refuse paths that resolve outside the project root.

**FR-TOOL-10** Phase 3. The agent shall provide create-file, edit-file, and run-command tools.

**FR-TOOL-11** Phase 3. Mutating tools shall execute only after guardrails succeed.

**FR-TOOL-12** Phase 3. A denied or failed tool shall return a structured error result to the model.

### 4.6 Guardrails

**FR-GRD-01** Phase 3. Every tool call shall pass validation before execution.

**FR-GRD-02** Phase 3. Filesystem tools shall resolve real paths and reject `..` escapes and symlink escapes outside the project root.

**FR-GRD-03** Phase 3. Command execution shall use the project root as the working directory.

**FR-GRD-04** Phase 3. Command execution shall enforce a timeout and an output size cap.

**FR-GRD-05** Phase 3. Command execution shall block documented destructive patterns.

**FR-GRD-06** Phase 3. Writes, deletes, and shell commands shall require explicit user approval.

**FR-GRD-07** Phase 3. A user denial shall skip execution and return a denial result to the model.

**FR-GRD-08** Phase 3. Guardrail failures shall not crash the process.

### 4.7 Memory, persistence, and cache

**FR-MEM-01** Phase 1. Session history shall live in memory.

**FR-MEM-02** Phase 4. The agent shall persist a session to disk and resume it later.

**FR-MEM-03** Phase 4. Persistent session storage shall be separate from the response cache and the tool-result cache.

**FR-MEM-04** Phase 4. The agent shall cache an identical model request when caching is enabled.

**FR-MEM-05** Phase 4. The agent shall cache a pure read-only tool result when caching is enabled.

**FR-MEM-06** Phase 4. A cached file read shall be invalidated when that file changes.

**FR-MEM-07** Phase 4. The agent shall record token usage for a session when the provider returns usage.

### 4.8 Context management

**FR-CTX-01** Phase 5. The agent shall count or estimate tokens for the assembled context.

**FR-CTX-02** Phase 5. The agent shall enforce a configurable context budget.

**FR-CTX-03** Phase 5. The assembler shall keep recent turns verbatim and may summarize older turns.

**FR-CTX-04** Phase 5. The assembler shall keep recent tool results needed for the current turn.

**FR-CTX-05** Phase 5. The assembler shall include selected file excerpts relevant to the current task, within the budget.

**FR-CTX-06** Phase 5. The agent shall display token counts for the turn when a count is available.

**FR-CTX-07** Phase 5. The starting budget shall use the hosted model's configured context length, confirmed against the live model. Local Continue configuration currently records 32768 tokens.

### 4.9 Evaluation and observability

**FR-EVAL-01** Phase 1. The repository shall include automated tests for the loop, config loading, and adapter mapping.

**FR-EVAL-02** Phase 1. Live smoke tests shall run only when `.env` is present.

**FR-EVAL-03** Each phase. The phase shall add tests for the behavior introduced in that phase.

**FR-EVAL-04** Phase 3. Safety tests shall cover path traversal, symlink escape, denied commands, and user denial.

**FR-EVAL-05** Phase 7. The product shall include an eval dataset of representative coding tasks.

**FR-EVAL-06** Phase 7. The eval runner shall record pass or fail, tool-call accuracy, iteration count, and token use when available.

**FR-EVAL-07** Phase 7. Each eval run shall write an execution trace.

**FR-EVAL-08** Phase 7. The runner shall compare at least two configurations.

**FR-EVAL-09** Phase 7. A known regression shall fail the eval run.

**FR-EVAL-10** All phases. Logs and traces shall redact API keys.

## 5. Non-functional requirements

### 5.1 Learnability and structure

**NFR-01** The implementation shall keep the agent loop readable as a single cycle of send, receive, and continue or stop.

**NFR-02** New providers shall be added as adapters. The loop shall remain provider-agnostic.

**NFR-03** New tools shall be registered without rewriting the loop.

**NFR-04** Each phase shall leave the previous phase's behavior working.

### 5.2 Reliability

**NFR-05** A malformed model response or tool call shall produce a handled error, not an uncaught crash.

**NFR-06** A provider timeout shall end the current model call and surface an error to the user.

**NFR-07** The iteration cap shall stop runaway turns.

**NFR-08** Automated tests shall be able to run without the live model by using the fake provider.

### 5.3 Security and privacy

**NFR-09** API keys shall not appear in source, `.env.example`, logs, traces, or error messages.

**NFR-10** Model-generated tool calls shall be treated as untrusted input.

**NFR-11** From Phase 2, file access shall stay inside the project root.

**NFR-12** From Phase 3, mutating operations shall require policy checks and user approval.

**NFR-13** The system prompt shall treat file contents as data.

### 5.4 Performance and cost

**NFR-14** A model call shall honor `LLM_TIMEOUT_MS`.

**NFR-15** From Phase 4, a cache hit shall skip the repeated model or read-only tool operation.

**NFR-16** From Phase 5, assembled context shall stay within the configured budget.

**NFR-17** Token usage shall be recorded when the provider returns it. Missing usage shall be recorded as absent.

### 5.5 Compatibility

**NFR-18** The product shall run on Node.js 24 with pnpm.

**NFR-19** The in-house adapter shall remain compatible with the hosted chat-completions API used by existing local clients.

**NFR-20** Configuration changes shall be sufficient to point the same adapter at another deployment of the same API.

### 5.6 Operability

**NFR-21** The README shall explain setup, `.env` keys, how to run the CLI, and how to run tests.

**NFR-22** Startup errors shall name the missing or invalid setting.

**NFR-23** From Phase 7, a trace file shall be sufficient to reconstruct one run's messages, tool calls, and outcome.

## 6. Phase acceptance criteria

A phase is accepted only when its functional requirements and the matching Definition of Done are met.

**Phase 1.** FR-CFG-01 through FR-CFG-08, FR-CLI-01 through FR-CLI-05, FR-LOOP-01 through FR-LOOP-09, FR-PROV-01 through FR-PROV-11, FR-MEM-01, FR-EVAL-01, FR-EVAL-02, and FR-EVAL-10. The user can hold a multi-turn conversation with the in-house model using `.env` settings.

**Phase 2.** Phase 1 remains accepted. FR-CLI-06, FR-LOOP-10 through FR-LOOP-12, FR-PROV-12 through FR-PROV-14, and FR-TOOL-01 through FR-TOOL-09. The agent can answer a question that requires reading or searching a local file.

**Phase 3.** Phase 2 remains accepted. FR-CLI-07, FR-TOOL-10 through FR-TOOL-12, FR-GRD-01 through FR-GRD-08, and FR-EVAL-04. Reads cannot leave the project root. Writes and commands require approval.

**Phase 4.** Phase 3 remains accepted. FR-CLI-08 and FR-MEM-02 through FR-MEM-07. A session can be saved and resumed. Cache hit and invalidation tests pass.

**Phase 5.** Phase 4 remains accepted. FR-LOOP-13 and FR-CTX-01 through FR-CTX-07. A long conversation stays within budget and still uses recent tool results.

**Phase 6.** Phase 5 remains accepted. FR-CFG-09, FR-PROV-15, and FR-PROV-16. The same loop runs against the in-house adapter and, when available, a second provider.

**Phase 7.** Phase 6 remains accepted. FR-EVAL-05 through FR-EVAL-09. The eval runner reports completion, tool-call accuracy, and token use, and a known regression fails the run.

## 7. Requirements traceability

| Source | SRS coverage |
|---|---|
| Plan Phase 1 loop, history, termination | FR-CLI, FR-LOOP, FR-MEM-01 |
| Plan `.env` and no hardcoded provider settings | FR-CFG, NFR-09, NFR-20 |
| Architecture provider interface and in-house adapter | FR-PROV, NFR-02 |
| Plan Phase 2 read-only tools | FR-TOOL-01 through FR-TOOL-09 |
| Plan Phase 3 guardrails and mutating tools | FR-GRD, FR-TOOL-10 through FR-TOOL-12 |
| Plan memory vs cache vs context | FR-MEM, FR-CTX |
| Plan Phase 6 additional providers | FR-CFG-09, FR-PROV-15, FR-PROV-16 |
| Plan Phase 7 evals | FR-EVAL-05 through FR-EVAL-09 |
| Architecture security boundaries | NFR-09 through NFR-13 |
| Architecture open Phase 1 checks | Assumptions 2.4, FR-PROV-07, FR-PROV-10 |

## 8. Open items

These items do not block SRS review. They are confirmed during Phase 1 or Phase 2 implementation:

1. Live auth scheme accepted by the hosted endpoint.
2. Whether chat completions return `usage`.
3. Exact hosted `finish_reason` values.
4. Reachability of `LLM_BASE_URL` from the development machine.
5. Whether native tool calls are reliable enough for Phase 2.

## 9. Next step

Review [TECHNICAL_DESIGN.md](TECHNICAL_DESIGN.md) and [implementation-flow.html](implementation-flow.html). Implementation starts only after that review.

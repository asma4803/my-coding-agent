# AI Coding Agent — Technical Design

**Status:** Approved  
**Date:** 25 December 2026  
**Project:** `~/coding-agent`  
**Depends on:** [PROJECT_PLAN.md](PROJECT_PLAN.md), [ARCHITECTURE.md](ARCHITECTURE.md), [SRS.md](SRS.md)  
**Interactive flows:** [implementation-flow.html](implementation-flow.html), [user-flow.html](user-flow.html)  
**Scope of this document:** Step 4 of the collaboration workflow. This defines component responsibilities, interfaces, data structures, execution flows, and technical decisions. Implementation starts only after this document is reviewed.

## 1. Purpose

This design turns the SRS into implementable contracts. It specifies what each module owns, the TypeScript shapes that cross module boundaries, the runtime sequences, and the decisions that were left open by the architecture and SRS.

The design stays progressive. Phase 1 implements the contracts needed for a conversational loop. Later phases extend those contracts. They do not replace the loop.

## 2. Design decisions

These decisions close items that earlier documents left open.

| Topic | Decision |
|---|---|
| Exit commands | `/exit` and `/quit`. End-of-input also exits. |
| Project root | Phase 2 adds `--cwd <path>`. Default is `process.cwd()`. |
| Session commands | Phase 4 adds `/save` and `/resume <id>`. |
| Config failure | Print the missing or invalid key. Do not start the REPL. Do not print the API key. |
| Provider failure | Print a readable error. Keep the session. Do not append a fake assistant message. |
| Truncation | Print the partial text and a truncation notice. Keep the session. |
| `AGENT_MAX_ITERATIONS` | Default `8`. Counts provider calls inside one user turn. |
| Repeated tool calls | Stop the turn after `3` identical name-plus-arguments calls. |
| Unknown `finish_reason` | If tool calls exist, use `tool_calls`. Else if text exists, use `end`. Else use `error`. |
| Default timeout | `60000` ms |
| Default temperature | `0.2` |
| Default max tokens | `4096` |
| Default provider | `inhouse` |
| System prompt | Inserted as the first history message in Phase 1. File text is described as data. |
| Approval prompt | Phase 3 asks `Approve? [y/N]`. Anything other than `y` or `yes` is a denial. |
| Local state directory | `.coding-agent/` under the project root, gitignored. Sessions, cache, and traces live there from the phase that introduces them. |
| Search ignores | `.git`, `node_modules`, and `.coding-agent` |
| Read size cap | Phase 2 refuses a text file larger than 256 KiB and returns a structured error. |
| Command timeout | Phase 3 default `30000` ms |
| Command output cap | Phase 3 default `64` KiB |

## 3. Repository layout

Phase 1 creates this layout. Later phases add files; they do not reshuffle Phase 1 modules.

```
coding-agent/
  docs/
    PROJECT_PLAN.md
    ARCHITECTURE.md
    SRS.md
    TECHNICAL_DESIGN.md
    implementation-flow.html
  src/
    cli.ts
    config.ts
    loop.ts
    history.ts
    prompt.ts
    providers/
      types.ts
      factory.ts
      inhouse.ts
      fake.ts
    tools/                 # Phase 2
      types.ts
      registry.ts
      read-file.ts
      list-dir.ts
      search.ts
      path-guard.ts
      write-file.ts        # Phase 3
      edit-file.ts         # Phase 3
      run-command.ts       # Phase 3
    guardrails/            # Phase 3
      validate.ts
      approve.ts
      command-policy.ts
    memory/                # Phase 4
      session-store.ts
      cache.ts
    context/               # Phase 5
      assemble.ts
      tokens.ts
    evals/                 # Phase 7
      run.ts
  tests/
  .env.example
  .gitignore
  package.json
  tsconfig.json
  README.md
```

## 4. Component responsibilities

### 4.1 `cli.ts`

Owns process startup and the REPL.

- Load config.
- Create the provider through the factory.
- Create empty history and insert the system prompt.
- Read lines with `readline`.
- Ignore blank lines.
- Exit on `/exit`, `/quit`, or end-of-input.
- Pass each user message to `runTurn`.
- Print assistant text, truncation notices, tool-activity lines, and errors.

The CLI does not call `fetch` and does not parse hosted responses.

### 4.2 `config.ts`

Owns environment parsing and validation.

- Read `process.env` once.
- Return a typed `AppConfig`.
- Throw `ConfigError` with the setting name when validation fails.

No other module reads `process.env` for model settings.

### 4.3 `history.ts`

Owns the in-memory message list.

- Append messages.
- Return a snapshot for the provider request.
- Phase 4 can replace the in-memory store with a session that was loaded from disk. The loop still talks to the same history operations.

### 4.4 `loop.ts`

Owns one user turn.

Phase 1 `runTurn`:

1. Append the user message.
2. Call `provider.complete`.
3. Append the assistant message.
4. Return text and stop reason to the CLI.

Phase 2 extends the same function with the tool cycle. The function name and provider call stay the same.

### 4.5 `providers/types.ts`

Owns the only model contract imported by the loop.

### 4.6 `providers/factory.ts`

Owns adapter selection from `config.provider`.

- `inhouse` returns `InHouseAdapter`.
- `fake` is used by tests. The live CLI does not select it unless a later debug flag is added.
- Phase 6 adds more cases. The loop does not change.

### 4.7 `providers/inhouse.ts`

Owns the hosted HTTP call and response mapping.

### 4.8 `providers/fake.ts`

Owns scripted responses for tests. It records the requests it received so tests can assert that history was sent.

### 4.9 Later components

- Tool registry: lookup and execute by name.
- Path guard: resolve a user path against the project root.
- Guardrails: schema, path, command policy, approval.
- Session store: save and load history JSON.
- Cache: model-request cache and read-only tool cache.
- Context assembler: build the message list that fits the budget.
- Eval runner: execute dataset tasks and write traces.

## 5. Data structures

These are the internal contracts. Hosted field names stay inside adapters.

```ts
type Role = "system" | "user" | "assistant" | "tool";

type StopReason = "end" | "tool_calls" | "length" | "error";

interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

interface Message {
  role: Role;
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

interface CompletionRequest {
  messages: Message[];
  tools?: ToolDefinition[];
  temperature?: number;
  maxTokens?: number;
}

interface CompletionResponse {
  text: string;
  toolCalls: ToolCall[];
  stopReason: StopReason;
  usage?: Usage;
}

interface ModelProvider {
  complete(request: CompletionRequest): Promise<CompletionResponse>;
}

interface AppConfig {
  provider: "inhouse" | "fake" | string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  authScheme: "bearer" | "basic" | "none";
  timeoutMs: number;
  temperature: number;
  maxTokens: number;
  maxIterations: number;
  projectRoot: string;
}

interface ToolResult {
  ok: boolean;
  output: string;
}

interface TurnResult {
  text: string;
  stopReason: StopReason;
  truncated: boolean;
  error?: string;
}
```

Rules:

- `assistant` messages may contain `toolCalls`.
- `tool` messages must contain `toolCallId` and the tool output in `content`.
- `complete` resolves with `stopReason: "error"` or rejects with `ProviderError`. The loop treats both as a failed turn.
- Usage is omitted when the hosted API omits it.

## 6. Configuration contract

`.env.example`:

```
LLM_PROVIDER=inhouse
LLM_BASE_URL=https://llm.example.internal/v1
LLM_API_KEY=replace-me
LLM_MODEL=replace-me
LLM_AUTH_SCHEME=bearer
LLM_TIMEOUT_MS=60000
LLM_TEMPERATURE=0.2
LLM_MAX_TOKENS=4096
AGENT_MAX_ITERATIONS=8
```

Validation:

- `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_AUTH_SCHEME` are required.
- `LLM_BASE_URL` must be an `http` or `https` URL. A trailing slash is stripped.
- `LLM_AUTH_SCHEME` must be `bearer`, `basic`, or `none`.
- `LLM_API_KEY` is required unless the scheme is `none`.
- Numeric optional values must be positive numbers when present.
- Phase 2 sets `projectRoot` from `--cwd` or `process.cwd()`, then resolves it to an absolute real path.

Auth headers:

- `bearer` → `Authorization: Bearer <key>`
- `basic` → `Authorization: Basic <key>`
- `none` → no `Authorization` header

The live smoke test confirms which scheme the hosted endpoint accepts. The chosen value is stored in `.env`.

## 7. In-house adapter mapping

### 7.1 Request

`POST {baseUrl}/chat/completions`

```json
{
  "model": "<LLM_MODEL>",
  "messages": [],
  "temperature": 0.2,
  "max_tokens": 4096,
  "tools": []
}
```

Message mapping:

- `system`, `user`, and `assistant` become the same roles.
- An assistant message with tool calls includes hosted `tool_calls`.
- A `tool` message becomes hosted role `tool` with `tool_call_id` and `content`.

Tool definition mapping, from Phase 2:

```json
{
  "type": "function",
  "function": {
    "name": "read_file",
    "description": "Read a text file under the project root.",
    "parameters": {}
  }
}
```

`tools` is omitted in Phase 1.

### 7.2 Response

Read `choices[0].message.content`, `choices[0].message.tool_calls`, `choices[0].finish_reason`, and `usage` when present.

`finish_reason` mapping:

| Hosted value | Internal stop reason |
|---|---|
| `stop`, `end`, `eos` | `end` |
| `tool_calls`, `function_call` | `tool_calls` |
| `length`, `max_tokens` | `length` |
| missing or unknown | apply the unknown-value rule in section 2 |

Hosted tool calls map to `{ id, name, arguments }`. If `arguments` is a JSON string, parse it. If parsing fails, keep the raw string and let the tool executor reject it.

HTTP errors, timeouts, invalid JSON, and a missing `choices[0]` become `ProviderError`. The error message may include the HTTP status. It must not include the API key or the raw `Authorization` header.

## 8. Execution flows

### 8.1 Startup

```mermaid
sequenceDiagram
  participant User
  participant CLI
  participant Config
  participant Factory
  participant Adapter
  User->>CLI: start process
  CLI->>Config: loadConfig()
  alt invalid config
    Config-->>CLI: ConfigError
    CLI-->>User: print setting error and exit
  else valid config
    Config-->>CLI: AppConfig
    CLI->>Factory: createProvider(config)
    Factory->>Adapter: new InHouseAdapter(config)
    Factory-->>CLI: ModelProvider
    CLI->>CLI: create history with system prompt
    CLI-->>User: show prompt
  end
```

### 8.2 Phase 1 turn

```mermaid
sequenceDiagram
  participant User
  participant CLI
  participant Loop
  participant History
  participant Provider
  User->>CLI: enter message
  CLI->>Loop: runTurn(message)
  Loop->>History: append user message
  Loop->>History: snapshot messages
  Loop->>Provider: complete(request)
  Provider-->>Loop: CompletionResponse
  alt stopReason end
    Loop->>History: append assistant text
    Loop-->>CLI: text
    CLI-->>User: print reply
  else stopReason length
    Loop->>History: append partial text
    Loop-->>CLI: text and truncated
    CLI-->>User: print reply and truncation notice
  else provider error
    Loop-->>CLI: error
    CLI-->>User: print error and keep session
  end
```

### 8.3 Phase 2 tool cycle

```mermaid
sequenceDiagram
  participant Loop
  participant Provider
  participant Registry
  participant Tool
  Loop->>Provider: complete(messages, tools)
  Provider-->>Loop: tool_calls
  Loop->>Loop: check iteration and repeat limits
  Loop->>Registry: execute each call
  Registry->>Tool: validate and run
  Tool-->>Registry: ToolResult
  Registry-->>Loop: tool result messages
  Loop->>Provider: complete again
  Provider-->>Loop: end with text
```

If a tool name is unknown or arguments fail validation, the registry returns `ok: false`. The loop still appends that result and continues, unless an iteration limit is hit.

### 8.4 Phase 3 approval

For `write_file`, `edit_file`, and `run_command`:

1. Validate schema.
2. Apply path or command policy.
3. Ask the user to approve.
4. On approval, execute.
5. On denial, return a denial result to the model.

Read-only tools skip the approval prompt. They still pass schema and path checks.

## 9. Tool contracts

### 9.1 `read_file`

Arguments: `{ "path": string }`  
Success: file text  
Errors: missing file, path outside root, file too large, not a text file

### 9.2 `list_dir`

Arguments: `{ "path": string }`  
Success: newline-separated entry names, directories marked with `/`  
Errors: missing directory, path outside root

### 9.3 `search`

Arguments: `{ "query": string, "mode": "name" | "content" }`  
Success: matching relative paths, plus a short content excerpt in content mode  
Limits: skip ignored directories; cap results at 50

### 9.4 Phase 3 tools

- `write_file`: `{ "path": string, "content": string }`
- `edit_file`: `{ "path": string, "oldText": string, "newText": string }`
- `run_command`: `{ "command": string }`

`edit_file` replaces the first exact match of `oldText`. If `oldText` is missing or not unique, it returns an error and does not write.

Blocked command patterns include `rm -rf`, `sudo`, `mkfs`, `dd if=`, `:(){ :|:& };:`, and redirects that write outside the project root. Technical design treats this list as the Phase 3 starting policy. The implementation may add patterns; it may not remove the approval requirement.

## 10. Error handling

| Failure | Loop behavior | CLI behavior |
|---|---|---|
| Invalid config | Does not start | Print setting name and exit non-zero |
| Provider timeout or HTTP error | Return turn error; history unchanged except the user message already appended | Print error; keep REPL |
| Empty assistant text with `end` | Treat as `error` | Print error; keep REPL |
| `length` | Keep partial text | Print text and truncation notice |
| Unknown tool or bad arguments | Append tool error; continue if under limits | Print a short tool-activity line |
| Path escape | Append tool error | Print a short tool-activity line |
| User denial | Append denial result | Print that the action was denied |
| Iteration or repeat limit | Stop the turn | Print that the turn stopped at the limit |

The user message is appended before the provider call so a retry still has the question in history. A failed assistant result is not invented.

## 11. Testing design

Phase 1 tests:

- Config rejects missing `LLM_MODEL` and does not echo a key.
- Fake provider multi-turn test: second request contains the first user and assistant messages.
- `/exit` ends the session.
- Max iterations is irrelevant in Phase 1 if each turn makes one provider call; the loop still stores the limit for Phase 2.
- Adapter maps a fixture `finish_reason: "stop"` to `end`.
- Adapter maps HTTP 500 to `ProviderError` without the key.

Later phases add the tests named in the SRS. Live smoke tests run only when `.env` exists and `LLM_BASE_URL` is reachable.

## 12. Phase 1 implementation tasks

Implement in this order:

1. Create `package.json`, `tsconfig.json`, `.gitignore`, and Vitest.
2. Implement `config.ts` and config tests.
3. Implement provider types, fake provider, and in-house adapter with fixture tests.
4. Implement history, system prompt, and `runTurn`.
5. Implement the REPL and wire startup.
6. Add `.env.example` and README.
7. Run unit tests. Run the live smoke test only if `.env` is configured.
8. Confirm auth scheme, usage, finish reasons, and endpoint reachability, and record the results in the README.

Do not add tools in Phase 1.

## 13. Later-phase extension points

- Phase 2 passes `tools` into `complete` and branches on `tool_calls`.
- Phase 3 inserts guardrails between the registry and tool execution.
- Phase 4 wraps history with load/save and optional caches.
- Phase 5 replaces `history.snapshot()` with `assembleContext()`.
- Phase 6 adds factory cases.
- Phase 7 adds a non-interactive runner that calls the same `runTurn`.

## 14. Traceability

| Design section | Requirements |
|---|---|
| Config contract | FR-CFG-01 to FR-CFG-08, NFR-09, NFR-22 |
| Provider types and adapter | FR-PROV-01 to FR-PROV-11, FR-LOOP-09 |
| Phase 1 turn flow | FR-CLI-01 to FR-CLI-05, FR-LOOP-01 to FR-LOOP-08, FR-MEM-01 |
| Tool cycle and tool contracts | FR-LOOP-10 to FR-LOOP-12, FR-TOOL-01 to FR-TOOL-09 |
| Approval and path policy | FR-GRD-01 to FR-GRD-08, FR-CLI-07 |
| Error table | FR-CLI-05, NFR-05, NFR-06 |
| Testing design | FR-EVAL-01, FR-EVAL-02, NFR-08 |

## 15. Next step

Review this technical design and the interactive implementation flow. After approval, implementation starts with Phase 1 only.

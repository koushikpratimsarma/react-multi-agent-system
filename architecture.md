# Gyanesh architecture and workflow

This document describes the repository implementation inspected on 2026-12-14. It is for engineers extending, debugging, or deploying the system. Links are relative to the repository root. The active web application uses React/TypeScript and FastAPI; older JSX code and the CLI are separate entry points.

## 1. System overview

Gyanesh has two user-selected modes:

- **Chat:** a supervisor answers directly or delegates to specialist agents.
- **Deep research:** a LangGraph workflow returns a conversational reply or generates a plan, waits for human approval, investigates questions concurrently, accepts additional tasks during investigation, and synthesizes a final report.

Communication uses authenticated HTTP requests and server-sent event (SSE) responses. Research runs inside the API process handling the request. PostgreSQL stores conversations, workflow checkpoints, coordination phases, and queued steering tasks. There is no separate background worker or message broker.

```mermaid
flowchart TB
    User["User"] --> UI["React workspace"]
    UI --> API["FastAPI routes with JWT authentication"]
    API --> Chat["Chat supervisor"]
    API --> Graph["Deep research workflow"]
    Chat --> Specialists["Web / News / Research / arXiv agents"]
    Chat --> Direct["Direct deep-agent tool"]
    Graph --> Planner["Plan or conversational reply"]
    Planner --> Approval["Human approval interrupt"]
    Approval --> Questions["Concurrent question investigations"]
    Questions --> Deep["Deep agent"]
    Direct --> Deep
    Specialists --> Tools["Search / HTML / PDF tools"]
    Deep --> Tools
    Tools --> Sources["Tavily / Exa / arXiv / source websites"]
    Questions --> Synthesis["Report synthesis"]
    Chat --> SSE["SSE events"]
    Graph --> SSE
    SSE --> Projection["Frontend adapter and reducer"]
    Projection --> UI
    API <--> DB[("PostgreSQL")]
    Graph <--> DB
    Projection --> Local["Owner-scoped browser checkpoints"]
```

**Approval scope:** dedicated Deep research mode uses the approval graph. The Chat supervisor also has an `ask_deep_research_agent` tool that invokes the deep agent directly, without the planning/approval graph. Chat delegation does not provide the dedicated workflow's human approval guarantee.

## 2. Code map

| Area | Files and responsibilities |
| --- | --- |
| Browser bootstrap | [frontend/index.html](frontend/index.html), [main.tsx](frontend/src/main.tsx): mount active application and load styles |
| Authentication gate | [App.tsx](frontend/src/App.tsx), [Login.tsx](frontend/src/features/research/Login.tsx): session validation, registration, login, logout |
| Workspace | [Workspace.tsx](frontend/src/features/research/Workspace.tsx), [Composer.tsx](frontend/src/features/research/Composer.tsx): queries, modes, follow-ups, steering, panels |
| Client orchestration | [useResearch.ts](frontend/src/features/research/useResearch.ts): per-turn streams, approval, cancellation, history, local persistence |
| Client protocol/state | [transport.ts](frontend/src/features/research/transport.ts), [model.ts](frontend/src/features/research/model.ts): SSE parsing, normalization, validation, reducer |
| Plan/report/evidence UI | [ResearchControls.tsx](frontend/src/features/research/ResearchControls.tsx), [Report.tsx](frontend/src/features/research/Report.tsx), [Sources.tsx](frontend/src/features/research/Sources.tsx) |
| API assembly | [api/main.py](api/main.py): lifespan, CORS, routers, health check |
| API schemas/routes | [api/schemas/chat.py](api/schemas/chat.py), [api/router/chat.py](api/router/chat.py) |
| Chat orchestration/context | [api/service/chat.py](api/service/chat.py), [chat_context.py](api/service/chat_context.py) |
| Supervisor/specialists | [supervisor_agent.py](agents/supervisor_agent.py), [web_agent.py](agents/web_agent.py), [news_agent.py](agents/news_agent.py), [research_agent.py](agents/research_agent.py), [arxiv_agent.py](agents/arxiv_agent.py) |
| Research graph | [workflow.py](agents/deep_research/workflow.py): planning, approval, execution, synthesis |
| Structured planning | [planner.py](agents/deep_research/planner.py) |
| Deep agent construction | [agent.py](agents/deep_research/agent.py) |
| Steering/run coordination | [run_queue.py](agents/deep_research/run_queue.py) |
| Cancellation supervisor | [cancellation.py](agents/deep_research/cancellation.py) |
| Database access | [db/database.py](db/database.py) |
| Identity/instructions | [prompts.py](prompts.py), planner's local prompt, [branding.ts](frontend/src/features/research/branding.ts), [descriptions.json](descriptions.json) |
| Model/environment | [config.py](config.py), [.env.example](.env.example), [frontend/.env.example](frontend/.env.example) |

`frontend/src/App.jsx`, legacy hooks/components, and `main.jsx` remain in the repository, but `index.html` mounts `main.tsx`. Edit the TypeScript workspace for the active web experience.

## 3. Authentication and API boundary

1. Registration sends JSON credentials to `POST /api/auth/register`.
2. Login sends URL-encoded credentials to `POST /api/auth/login`.
3. Both return an access token and public user information.
4. The browser stores the JWT as `localStorage.access_token`.
5. On page load, `App.tsx` validates an existing token with `GET /api/auth/me` before mounting the workspace.
6. Protected requests send `Authorization: Bearer <token>`.
7. `get_current_user` verifies the JWT and checks that its user still exists.
8. Conversation operations verify ownership of `thread_id`. Unknown or unowned conversations return `404`.

Passwords use salted PBKDF2-HMAC-SHA256 with 600,000 iterations. JWT subjects are usernames; the default expiry is 1,440 minutes and the default algorithm is HS256.

The app listens for `auth:unauthorized` and returns to login. Streaming, steering, and cancellation paths invoke that handler on `401`. The generic JSON API helper throws on HTTP errors; not every JSON call automatically performs the same logout handling.

### Endpoint reference

All endpoints below except registration, login, and health require a Bearer token.

| Endpoint | Input | Result |
| --- | --- | --- |
| `POST /api/auth/register` | JSON username/password | `201`, token/user; duplicate username: `409` |
| `POST /api/auth/login` | URL-encoded username/password | Token/user; invalid credentials: `401` |
| `GET /api/auth/me` | Bearer token | Public authenticated user |
| `POST /chat/stream` | `message`, optional `thread_id`, `mode` | SSE for Chat or research planning |
| `POST /deep-research/approve` | `thread_id`, `approved`, optional `plan` | SSE resuming the interrupted graph |
| `POST /deep-research/steer` | `thread_id`, `run_id`, `question` | Queued-question JSON acknowledgement |
| `POST /deep-research/cancel` | `thread_id` | `200 {"status":"cancelled"}` or `202 {"status":"cancelling"}` |
| `GET /conversations` | No body | Owned conversation metadata |
| `GET /conversations/{thread_id}` | Owned conversation ID | Saved messages, activity, sources |
| `DELETE /conversations/{thread_id}` | Owned conversation ID | Conversation deletion |
| `POST /chat` | Chat request | Non-streaming supervisor answer/thread ID |
| `GET /health` | No authentication | `{"status":"ok"}`; not a dependency readiness probe |

`ChatRequest.mode` accepts `"chat"` or `"deep_research"` and defaults to `"chat"`. A nonempty message is required.

**The non-streaming `/chat` service currently always invokes the supervisor and does not branch on Deep research mode.** Use `/chat/stream` and `/deep-research/approve` for the human approval workflow.

## 4. Identifiers and ownership

| Identifier | Created by | Purpose |
| --- | --- | --- |
| `user_id` | Database/authentication | Ownership and access checks |
| `thread_id` | Server | One conversation containing multiple user turns |
| Frontend session/run `id`; canonical event `runId` | Browser | One query/answer turn and its event state |
| `previousId` | Browser | Links a turn to the preceding turn |
| Workflow thread ID | Server | `<thread_id>_deep_research`; persistent LangGraph state |
| `research_runs.run_id` | Server | Coordination ID for a planning or execution run |
| `backendRunId` | Browser projection | Execution run ID received in `deep_research_started`, used for steering |
| `question_id` | Server | Individual investigation or added task |
| Tool call ID | Agent/runtime | Correlates tool start, progress, output, failure |

Planning and approved execution create **different** `research_runs` rows. Planning starts with zero questions and phase `planning`. Approval creates a new execution ID with the approved question count.

Each question attempt uses a separate deep-agent thread derived from execution ID, question ID, and attempt number. Do not substitute the frontend turn ID for an execution ID in steering requests.

## 5. Common query path and memory

1. The user types into `Composer.tsx`. Enter sends; Shift+Enter inserts a newline.
2. `Workspace.submit()` trims the message.
3. If the selected research turn is active and steerable, submission adds a task to that run.
4. Otherwise, `useResearch.start()` creates a browser turn and opens an authenticated POST stream.
5. UI mode `chat` maps to API `"chat"`; UI `research` maps to `"deep_research"`.
6. A follow-up includes the existing conversation `thread_id`; a new conversation sends `null`.
7. Before returning the stream, the route authenticates and calls `prepare_chat_context()`.
8. A new conversation gets a UUID and a title from the first 60 message characters. An existing conversation is ownership-checked and its messages are loaded.
9. The stream emits `thread_id` and preparation status, saves the user message, then follows the requested mode.

```http
POST /chat/stream
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "message": "Research self-evolving agents: limitations, improvements, and implementation.",
  "thread_id": null,
  "mode": "deep_research"
}
```

`conversation_messages()` includes saved user messages and visible assistant records with `agent_name` equal to `null`, `supervisor_agent`, or `deep_research_report`. Internal specialist answers are excluded. The latest query is appended once.

For web API Chat calls, the supervisor is constructed with checkpointing disabled because visible history is explicitly supplied from PostgreSQL. There is no explicit history truncation/summarization in this helper.

Switching mode changes the next ordinary message without unmounting the workspace. Existing streams remain owned by `useResearch`; selecting another conversation does not automatically stop them.

## 6. Chat workflow

The supervisor is a LangChain agent using `SUPERVISOR_PROMPT` and the shared model.

1. The service emits coordinator-start activity.
2. The supervisor answers directly or calls a specialist agent tool.
3. Specialist custom events become progress/sources events.
4. Only supervisor model tokens become the final Chat answer stream.
5. The service collects the final answer, activity, deduplicated sources, and available usage.
6. A nonempty final answer is saved as `agent_name="supervisor_agent"`.
7. `chat_complete` ends the turn.

| Agent | Explicit capabilities | Configured limit |
| --- | --- | --- |
| Supervisor | Web, Research, News, direct Deep Research delegation | 3 delegated agent calls through `AgentCallLimitMiddleware` |
| Web | Tavily search | 3 Tavily tool calls |
| News | Exa search | 3 Exa tool calls |
| Research | Web search, HTML, PDF, arXiv delegation | 8 tool calls |
| arXiv | arXiv search | 3 arXiv tool calls |
| Direct deep-agent tool | Shared deep agent without approval graph | No explicit enabled tool-call cap in `agent.py` |

Ordinary specialists use `checkpointer=False` and receive their delegated query as initial context. The shared deep agent uses `InMemorySaver` instead.

## 7. Deep research lifecycle

```mermaid
sequenceDiagram
    actor User
    participant UI as React workspace
    participant API as FastAPI
    participant Graph as Research graph
    participant DB as PostgreSQL
    participant Tasks as Question investigations
    participant Model as Synthesis model
    User->>UI: Submit research query
    UI->>API: POST /chat/stream, mode=deep_research
    API->>DB: Save user and create planning run
    API->>Graph: Start planning with visible history
    Graph-->>UI: Understanding / generating plan events
    Graph->>DB: Checkpoint at approval interrupt
    API-->>UI: deep_research_plan
    Note over UI,API: First stream ends; research has not started
    User->>UI: Edit questions and approve
    UI->>API: POST /deep-research/approve
    API->>DB: Validate phase and create execution run
    API->>Graph: Command(resume=approved plan)
    API-->>UI: deep_research_started and run_id
    Graph->>Tasks: Schedule concurrent investigations
    Tasks-->>UI: Question, tool, source events over SSE
    User->>UI: Add another task
    UI->>API: POST /deep-research/steer
    API->>DB: Lock run and queue question
    Graph->>DB: Claim added questions
    Graph->>Tasks: Schedule additional work
    Graph->>DB: Atomically close steering when work drains
    Graph->>Model: Synthesize plan and findings
    Model-->>UI: report_token over SSE
    API->>DB: Save final report, activity, sources
    API-->>UI: deep_research_complete
    UI-->>User: Completed report and Markdown download
```

### 7.1 Planning: conversation or investigation

`planning_node()` emits `planning_started` and calls `generate_research_plan()`.

The planner produces structured output:

```json
{
  "result": {
    "research_topic": "Self-evolving agents",
    "objective": "Evaluate limitations, improvements, and implementation",
    "research_questions": [
      "What limits the reliability of self-evolving agents?",
      "Which improvements have measured evidence?",
      "How are these systems implemented and evaluated?"
    ]
  }
}
```

For greetings, identity questions, casual conversation, or missing essential details, it can return a conversational response:

```json
{"result": {"response": "What aspect would you like to investigate?"}}
```

`PlanningDecision.result` is a required non-null union of `ResearchPlan` and `ResearchReply`. The model chooses based on the conversation; there is no hardcoded greeting-response lookup.

The prompt asks for 3-8 distinct questions. The schema accepts 3-20, supporting edited plans and the overall question ceiling. A validator removes leading numbering. The frontend also validates trimmed question length on approval.

The planning service applies a **30-second timeout** and closes its graph stream on failure or cancellation. Timeout/provider failures become explicit error events and a failed planning run.

Invalid structured output gets up to **three total attempts**, with format-correction instructions. Exhaustion raises `PlanningOutputError` and becomes a failed planning state. These retries catch output parsing/validation failures, not all provider failures.

When streamed partial output first contains plan fields, the callback emits `plan_generation_started`. The UI changes from "Understanding your request..." to "Generating research plan..." based on observed model output.

| Outcome | Graph | Browser |
| --- | --- | --- |
| Conversational reply | `responded`, then END | Saves reply; emits `token` and `chat_complete`; no approval card or download |
| Research plan | `awaiting_approval`, enters approval | Shows editable plan and waits |
| Invalid output after retries | `failed`, then END | Error and retry controls |

### 7.2 Human approval and plan editing

`approval_node()` calls LangGraph `interrupt()` with the plan. `AsyncPostgresSaver` persists state under `<thread_id>_deep_research`.

The first SSE request ends after `deep_research_plan`. Waiting for the human does not keep a research loop or model call running.

The user can edit, add, and remove questions. Edits stay local until approval. The UI requires 3-20 nonempty questions.

```json
{
  "thread_id": "<conversation-id>",
  "approved": true,
  "plan": {
    "research_topic": "Self-evolving agents",
    "objective": "Evaluate practical implementation",
    "research_questions": [
      "What are the reliability limitations?",
      "Which improvements have measured evidence?",
      "How should an implementation be evaluated?"
    ]
  }
}
```

The approval route:

1. Checks ownership.
2. Requires a plan for positive approval and validates `ResearchPlan`.
3. Derives the workflow thread ID on the server.
4. Locks the conversation through `start_run(require_approval=True)` and checks that the latest previous coordination run, when one exists, is awaiting approval.
5. Creates a new execution coordination run.
6. Resumes the checkpointed graph with `Command(resume={"approved": true, "plan": validated_plan})`.
7. The approval node validates the resumed plan again and stores `approved_plan`.

Stale/duplicate approval can return `409`. Invalid payloads return `422`.

Dismissal posts `{"thread_id":"...","approved":false}`. The resumed graph records `rejected` and ends without investigation. The UI treats that completion as cancelled. No execution run is created for dismissal.

### 7.3 Concurrent investigation

`research_execution_node()` accepts only an approved plan.

- Each initial question becomes an asyncio task.
- A semaphore limits simultaneous question investigations.
- `RESEARCH_CONCURRENCY` defaults to **4**, clamped to **1-20**.
- This is a per-run limit, not a global provider/user budget.
- Each question receives the topic, objective, and its own task text.
- Each attempt has isolated deep-agent in-memory thread state.
- The loop collects completions and checks the steering queue approximately every 0.5 seconds while work remains.

Question events include queued, started, retrying, completed, and failed. Tool lifecycle events are extracted from agent messages, enriched with question metadata, and combined with custom tool/source events forwarded inside `agent_progress`.

`research_question_token` may contain intermediate question model text. It is not the synthesized report. The current adapter does not render it as the final answer, and the route excludes it from saved activity.

Findings are sorted by question number, not completion time. Added tasks are included in the expanded `approved_plan.research_questions` passed to synthesis.

### 7.4 Deep agent and tools

`create_deep_agent()` uses the shared model, `DEEP_RESEARCH_AGENT_PROMPT`, `InMemorySaver`, and these explicit application tools:

| Tool | Implementation |
| --- | --- |
| `tavily_web_search` | Advanced Tavily web search, up to 5 results, 30-second HTTP timeout |
| `arxiv_search` | arXiv Atom/XML API, up to 5 results, 30-second HTTP timeout |
| `crawl_html_page` | HTML download/BeautifulSoup extraction, up to 20,000 text characters |
| `extract_pdf_text` | PDF download with 60-second HTTP timeout, PyMuPDF extraction, up to 40,000 characters |

Exa belongs to the News specialist path and is not in this explicit deep-agent tool list.

Configured skill directories provide web research, academic research, and fact-checking instructions:

- `agents/deep_research/skills/web-research`
- `agents/deep_research/skills/academic-research`
- `agents/deep_research/skills/fact-checking`

These are agent instructions, not a separate automated fact-verification service. Tools emit source/progress events and save audit records with `async_save_tool_call()`. HTML/PDF tools do not provide JavaScript browser rendering or OCR.

### 7.5 Retry and partial failure

Each question has at most **two total attempts**.

A second attempt is allowed for an empty answer, provider `429`/`5xx`, timeout, or recognized network/connection failure. It waits one second before retrying. Provider `401`/`403` and unclassified failures are not automatically retried by this policy.

A final failure returns a finding with `failed=true` and a safe reason. If another question succeeds, synthesis continues with a deterministic **Research gaps** section listing the failures. If all questions fail, execution raises instead of producing an apparently complete report.

Some tools return error text and emit `tool_error` rather than raising. The question-level retry policy therefore does not guarantee a retry for every tool-level error.

### 7.6 Synthesis and final report

After work and the steering queue drain, `synthesis_node()`:

1. Emits `synthesis_started`.
2. Adds the explicit gaps notice when needed.
3. Calls `model.astream()` with the expanded approved plan and findings.
4. Emits final answer text as `report_token`.
5. Rejects an empty synthesized response.
6. Stores `final_report` and `status="completed"`.

The synthesis call has no search tools. The prompt requests preserved source URLs, comparisons, disagreements, limitations, recommendations, references, and no invented evidence.

The approval route reads the final checkpoint. A completed nonempty report is saved as `agent_name="deep_research_report"` with non-token activity and deduplicated retrieved sources. `deep_research_complete` includes status, findings, and the final report. Its snapshot replaces accumulated browser report text.

## 8. Steering an active run

Steering adds a question to the current execution. It does not restart the graph, create another conversation, or directly interrupt an investigation.

Both the plan's add-question form and the main composer call `useResearch.steer()`.

```http
POST /deep-research/steer
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "thread_id": "<conversation-id>",
  "run_id": "<execution-run-id>",
  "question": "Also compare evaluation cost and deployment constraints."
}
```

The API checks ownership, trims text, rejects empty questions, and applies the request schema's 1-2,000 character limit.

`add_question()` performs a transaction:

1. Select the matching conversation/run with `phase='researching'` using `FOR UPDATE`.
2. Reject a stale/closed run or question count of 20 with `409`.
3. Increment `question_count`.
4. Insert a `research_run_questions` row with `claimed=false` and an assigned number.
5. Return question ID, number, and text.

The frontend projects an acknowledged task as queued. Errors preserve the draft. No success toast is necessary; the new task appears in the plan.

`take_questions()` locks the same run row, marks unclaimed tasks as claimed, and returns them in question-number order. These tasks use the same execution semaphore and retry path as initial questions.

### Atomic transition to synthesis

When no investigations remain, execution calls `take_questions(run_id, close_if_empty=True)`:

- If a steering transaction locks first, its inserted task is subsequently claimed.
- If the drain transaction locks first and finds no queued tasks, it changes phase to `synthesizing`; later additions are rejected.

The empty-queue check and phase change use the same lock. This prevents a task being acknowledged just as investigation closes and then silently skipped.

The UI's `canSteerResearch()` also requires a running turn, conversation/execution IDs, no pending Stop, and no synthesis/writing event. The backend is authoritative if the UI is behind. During synthesis/writing the composer can hold a draft but cannot send it into the finishing run.

## 9. State models

```mermaid
flowchart LR
    Start["New query"] --> Planning["planning"]
    Planning --> Reply["responded / END"]
    Planning --> Failed["failed"]
    Planning --> Wait["awaiting_approval / interrupt"]
    Wait --> Rejected["rejected / END"]
    Wait --> Approved["approved"]
    Approved --> Research["research_execution"]
    Research --> Findings["research_completed"]
    Findings --> Synthesis["synthesis"]
    Synthesis --> Complete["completed / END"]
    Research --> Failed
    Synthesis --> Failed
```

There are separate state models:

| Layer | Main values |
| --- | --- |
| Graph | `pending`, `awaiting_approval`, `responded`, `approved`, `rejected`, `research_completed`, `completed`, `failed` |
| SQL coordination | `planning`, `awaiting_approval`, `researching`, `synthesizing`, `cancel_requested`, `cancelled`, `completed`, `failed` |
| Browser lifecycle | `idle`, `running`, `awaiting_approval`, `completed`, `cancelled`, `failed` |
| Browser connection | `connecting`, `connected`, `offline`, `reconnecting`, `interrupted` |
| Question/tool UI | `queued`, `running`, `success`, `error`, `retrying`, `interrupted` |

The six UI phases (Planning, Searching, Reading, Analyzing, Synthesizing, Writing) are activity projections, not six backend graph nodes. Some are inferred from tool events. Search and reading can overlap across concurrent questions.

## 10. Stop, cancellation, and disconnection

Deep Research Stop requires server confirmation:

1. The browser projects `stop_requested` and displays "Stopping...".
2. It waits for a conversation ID if necessary, then posts `/deep-research/cancel`.
3. The API checks ownership and marks active coordination rows for that conversation cancelled/cancel-requested.
4. `controlled_stream()` polls the phase every 0.25 seconds.
5. Its watcher cancels and awaits the stream producer before recording cancellation.
6. Execution-node cleanup cancels and awaits child investigation tasks.
7. The stream can emit `deep_research_cancelled` with `acknowledged=true`.
8. The cancel endpoint waits up to five seconds; pending confirmation returns `202 cancelling`, otherwise `200 cancelled`.
9. The browser polls confirmation up to six attempts and aborts the stream after confirmation.

The stream wrapper has a bounded asyncio queue of 32 frames. It is an in-process buffer, not a durable event log.

If confirmation fails, the UI offers a Stop retry and does not claim success. Cancellation targets active runs for the conversation, not just a frontend turn. Remote provider processing already submitted is outside the local task cancellation guarantee.

Chat Stop instead aborts the browser request and marks reception stopped without positive backend cancellation acknowledgement.

Tab closure, logout, or a disconnected stream is not a durable background-execution feature. Stream cleanup cancels the local producer; no external worker takes over. Checkpoints alone do not restart interrupted research.

Partial text/evidence already received remains local after failure or cancellation. The approval route saves a completed final report; it does not guarantee backend history persistence of every partial token.

## 11. SSE and frontend state projection

The client uses **fetch-based POST SSE**, not EventSource or WebSockets, allowing JSON request bodies and Bearer headers.

```text
data: {"type":"deep_research_progress","data":{"event":"tool_started","tool_name":"tavily_web_search","tool_call_id":"call-1","tool_input":{"query":"agent evaluation"}}}

```

### Wire events

| Event | Meaning/projection |
| --- | --- |
| `thread_id` | Set conversation ID |
| `status` | Preparation information; currently ignored by projection |
| `progress` | Chat coordinator/specialist activity |
| `sources` | Chat source metadata |
| `token` | Chat/conversational-reply text |
| `usage` | Available supervisor usage |
| `chat_complete` | Complete reply |
| `deep_research_plan` | Create plan and enter approval |
| `deep_research_started` | Mark approved and capture execution run ID |
| `deep_research_progress` | Planning, questions, tools, nested sources, synthesis, report tokens |
| `deep_research_update` | Raw graph updates; currently ignored by projection |
| `deep_research_complete` | Final report snapshot and terminal state |
| `deep_research_cancelled` | Confirmed cancellation |
| `error` | Failed turn |

The service adds timestamps with `encode_stream_event()`; the approval route timestamps custom progress. Some legacy frames lack timing/identity, so the adapter uses receipt time and generated IDs.

```mermaid
flowchart LR
    Fetch["Response body"] --> Parser["Incremental SSE parser"]
    Parser --> Adapter["Backend event adapter"]
    Adapter --> Schema["Zod canonical event validation"]
    Schema --> Batch["50 ms batches"]
    Batch --> Reducer["Pure reducer"]
    Reducer --> Thinking["Thinking / plan / activity"]
    Reducer --> Evidence["Sources / citations"]
    Reducer --> Report["Report"]
    Reducer --> Local["Local checkpoint"]
```

`readSSE()` handles split chunks, multiline data, CRLF, and `[DONE]`. Malformed JSON/unsupported events become explicit failures. Unconsumed parser buffering is limited to 4 MiB.

Canonical events contain `id`, `runId`, `seq`, `at`, and `type`. Legacy frames are normalized into that format. The adapter correlates outer agent tool events and nested custom events and keeps question scopes separate.

The reducer ignores duplicate IDs and events for another frontend run, deterministically reprojects late events, maintains source aliases, preserves failure history, and marks unfinished tools interrupted at termination.

**There is no durable resumable SSE event log in the current backend.** The frontend has optional replay transport using a replay URL/cursor, but these API routes do not supply it. Broken streams retain received results; Retry starts a new request. Creation POSTs are not automatically repeated after network loss.

Animated Thinking dots reflect observed active work. They stop for approval, Stop, and interrupted/offline states. The activity view is not the model's private chain of thought.

## 12. Evidence, citations, and report download

The frontend accepts HTTP/HTTPS source URLs, deduplicates canonical URLs, removes fragments/common tracking parameters, and correlates tools where possible. It resolves explicit citations and numeric Markdown reference links.

Missing source metadata remains pending/unavailable. Retrieved snippets are distinct from exact supporting passages; exact passages are displayed only when provided.

[activityPresentation.ts](frontend/src/features/research/activityPresentation.ts) maps Tavily/Exa tool identifiers to **Web search** in user-facing activity. Raw event metadata remains available internally.

`Report.tsx` uses react-markdown, GitHub-flavored Markdown, sanitization, and disabled raw HTML. Known source links become citation controls. Copy returns response Markdown.

Download is shown only for a completed research turn with `reportKind="research"`. A greeting in research mode is a conversational reply and has no download.

The browser generates a Markdown Blob, derives its filename from the query, and appends source references if no separate sources section exists. There is no server download endpoint or PDF export.

## 13. Persistence and history

### PostgreSQL

| Data | Purpose |
| --- | --- |
| `users` | Identity and password hashes |
| `conversations` | Ownership, title, timestamps |
| `chat_messages` | Messages, agent name, activity/sources used by save/read functions |
| `tool_calls` | Tool input/output audit trail |
| `research_runs` | Coordination phase and question count |
| `research_run_questions` | Added tasks, assigned order, claimed flag |
| LangGraph saver-managed tables | Workflow checkpoints and approval interrupts |

Run questions reference runs with cascading deletion; runs reference conversations with cascading deletion. Message access/ownership is enforced through application queries, rather than equivalent conversation foreign keys in the shown definitions.

`init_db()` runs in a worker thread during FastAPI startup. LangGraph saver setup runs when checkpoint connections open.

### Browser checkpoints and backend history

`useResearch` saves turn metadata and canonical events under:

```text
research-events:v1:live:<authenticated-user-id>
```

Writes are debounced by 600 ms and attempted on `pagehide`. Storage errors show a warning while in-memory content remains usable.

On reload, saved events rebuild state through the same reducer. Restored running turns become interrupted checkpoints. The sidebar also loads backend conversations; selecting server history converts messages, activity, and sources into turn events. Internal specialist answers are filtered out. An unanswered new query is not assigned an earlier topic's answer.

A persistent approval interrupt can be resumed by a client retaining the plan and conversation ID. However, there is no dedicated endpoint/UI to reconstruct a pending approval plan from its graph checkpoint if the local browser checkpoint is lost. Conversation history is not a complete pending-workflow recovery API.

### Deletion

The UI requests Stop for active turns before deletion. The server checks ownership, deletes exact-thread messages/tool calls, then the conversation. SQL cascades remove coordination runs and added questions.

Current deletion does not explicitly purge LangGraph checkpoints or tool audit rows under derived child/attempt thread IDs. Browser checkpoints are separately updated by the UI.

## 14. Configuration and deployment

| Setting | Purpose |
| --- | --- |
| `POSTGRES_URI`, fallback `DATABASE_URL` | PostgreSQL |
| `MODEL_PROVIDER` | Default `nvidia`; alternative `openai` |
| `NVIDIA_API_KEY`, `NVIDIA_BASE_URL`, `NVIDIA_MODEL` | NVIDIA via an OpenAI-compatible client |
| `OPENAI_API_KEY` | Required for OpenAI provider; current code uses `gpt-4.1-mini` |
| `TAVILY_API_KEY`, `EXA_API_KEY` | Both required by configuration validation |
| `RESEARCH_CONCURRENCY` | Per-run simultaneous questions: default 4, clamped 1-20 |
| `JWT_SECRET`, `JWT_ALGORITHM` | JWT signing/verification |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Default 1440 |
| `VITE_API_BASE_URL` | Browser API origin; empty means same-origin |
| `NGINX_PORT` | Compose proxy host port; default 8080 |

The shared model is constructed with temperature zero in `config.py` and reused by planner, agents, and synthesis. Backend credentials must not be frontend build variables. The Python project requires Python 3.13 or later; the Docker build uses Python 3.13 and Node 22.

### Local development

```powershell
# Repository root, after setting backend environment values
uv sync
uv run uvicorn api.main:app --reload

# Separate terminal
cd frontend
npm ci
npm run dev
```

When the frontend and API use separate origins, set `VITE_API_BASE_URL` in the frontend environment. The checked-in Vite configuration has no API proxy.

### Container topology and schema compatibility

Compose declares PostgreSQL, the API, and Nginx. The API exposes port 8000 internally; Nginx publishes the configurable host port. PostgreSQL publishes host port 5433 to container port 5432.

Nginx serves the host's `frontend/dist` directory and proxies authenticated API/SSE routes. Both exact and nested Chat/conversation paths are matched. Build the frontend on the host with a same-origin API base before starting Compose; the Dockerfile's build stage does not populate that bind-mounted directory.

Compose passes NVIDIA/OpenAI provider settings and per-run concurrency to the app. The selected provider defaults to NVIDIA.

Nginx disables stream buffering/cache and sets one-hour send/read timeouts. Additional proxies must preserve streaming delivery.

`init_db()` creates `chat_messages.activity` and `chat_messages.sources` as JSONB columns with empty-array defaults. An idempotent additive migration also supplies missing columns on existing databases without deleting messages or metadata. Startup completes this transaction before serving requests; the application database role needs permission to alter the table. See [README.md](README.md) for deployment and manual repair instructions.

## 15. Constraints technical maintainers should know

| Current constraint | Consequence |
| --- | --- |
| Request-bound execution | No worker takeover after process restart or request loss |
| Steering queue has a claimed flag only | No task lease/acknowledgement/requeue protocol after a crash |
| No durable SSE cursor | Local playback/history works; seamless server stream resume does not |
| No creation idempotency key | Automatically retrying POSTs could duplicate work |
| Concurrency is per run | Multiple users/runs multiply provider load |
| In-memory deep-agent checkpoints | Question working state is lost across process restart |
| Full visible context loaded | Long histories grow model input; no explicit context budget |
| Completed-report persistence | Partial tokens/pending plans are not fully recoverable through history |
| Approval bookkeeping | Approval creates a new run; dismissal does not explicitly retire the earlier planning coordination row |
| Per-operation DB connections | No application-managed shared connection pool |
| Shallow health check | Process health does not verify schema/providers |

Other concrete boundaries:

- Set a real `JWT_SECRET`; code otherwise uses a known development fallback. CORS is currently permissive and should match deployment origins.
- Provider labels are presentation, not redaction. Internal payloads can contain provider names and retrieved content.
- Tokens live in browser localStorage. Queries, retrieved content, and tool input/output can appear in logs or database audit records.
- HTML/PDF tools accept URLs and redirects without an explicit private-network allowlist/blocklist. Hosted URL/network policy is an extension point.
- Research instructions and sanitization do not establish factual correctness; there is no separate claim-entailment/citation-verification engine.
- The CLI and non-streaming API are separate paths; do not assume the web workspace's approval, steering, and cancellation semantics apply there.

## 16. Where to change behavior

| Desired change | Main locations |
| --- | --- |
| Displayed name | `branding.ts` |
| Chat identity/routing | `prompts.py`, `SUPERVISOR_PROMPT` |
| Research identity and conversation-vs-plan | `agents/deep_research/planner.py` |
| Research instructions | `DEEP_RESEARCH_AGENT_PROMPT` and deep-agent skill directories |
| Plan validation/editing | `ResearchPlan`, approval route, `ResearchControls.tsx`, `useResearch.approve()` |
| Approval checkpoint/resume | `workflow.py` approval node and approval route |
| Execution, retries, synthesis | `agents/deep_research/workflow.py` |
| Steering acceptance/drain | `run_queue.py`, steer route, `useResearch.steer()`, `canSteerResearch()` |
| Cancellation | `cancellation.py`, cancel route, execution cleanup, `useResearch.cancel()` |
| Providers/tools/limits | `tools/`, agent construction, `middleware/agent_limit.py` |
| API event format | Chat service, approval route, tool custom events |
| Event compatibility/lifecycle | `transport.ts`, `model.ts` |
| Thinking text/animation | `ChatActivity.tsx`, `compact.css` |
| Citation/evidence presentation | `Sources.tsx`, `Citation.tsx`, `model.ts`, `reportContent.ts` |
| Markdown/download | `Report.tsx` |
| Persistence/history | `db/database.py`, `history.ts`, `useResearch.ts` |
| Deployment | `Dockerfile`, `docker-compose.yml`, `nginx/default.conf`, `api/main.py` |

Changes may need coordinated updates to graph/SQL state, wire events, and the frontend reducer. A new backend event is not automatically supported in the browser.

## 17. Validation and debugging

### Existing checks

```powershell
# Frontend directory
npm run build
npm run lint
npm test
npm run test:e2e

# Repository root
python -m unittest discover -s api/service -p "test_*.py"
```

Backend tests cover planning, context, research failure handling, and cancellation. Frontend tests cover event adaptation/reducers, editing, sources/citations, and reports. Browser tests cover authentication, approval, steering, history, mode switching, and responsive UI.

Browser tests use intercepted APIs, saved test events, or controllable streams. Passing them does not verify live provider access, a fresh production database, or container deployment.

The files agents/deep_research/test_planner.py and test_workflow.py are manual live-provider smoke scripts, not unittest test cases. Running them can call models/tools; the workflow script exercises planning, approval resume, investigation, and synthesis with an in-memory graph checkpointer.

### Trace a request

1. Capture conversation `thread_id` from the first SSE frame.
2. Capture execution `run_id` from `deep_research_started`.
3. Inspect the latest `research_runs` phase and question count.
4. For steering, inspect queued/claimed `research_run_questions`.
5. For approval, inspect the graph checkpoint under `<thread_id>_deep_research`.
6. Correlate provider failures by question ID/number, attempt, and tool call ID.
7. For display bugs, compare wire frame, canonical event, and reducer state.
8. For missing history, confirm a completed assistant message with the expected `agent_name`, activity, and sources was saved.

| Symptom | First checks |
| --- | --- |
| Greeting becomes a plan | Planner instructions/output and visible context |
| Plan never starts | Approval request, ownership, run phase, graph interrupt/checkpoint, approval SSE |
| Added task gets `409` | Wrong execution ID, synthesis started, or 20-question ceiling |
| Stop stays pending | Cancel response, coordination phase, watcher, child cleanup |
| Tools appear duplicated | Outer/custom correlation and question scope |
| Unknown citation | Retrieved metadata and reference URL mapping; do not invent a match |
| No report download | Turn mode, completed state, `reportKind="research"` |
| Reload loses active work | Local checkpoint and missing durable resume API |
| Save fails with missing activity/sources columns | Deploy/restart the updated backend so its startup migration runs; check ALTER permission or use README manual repair SQL |
| Container root does not show UI | Host frontend/dist build, static mount, proxy routes |

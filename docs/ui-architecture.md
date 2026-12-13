# Deep Research UI architecture

## Repository decisions and milestones

The inspected repository uses React 19, Vite 8, Tailwind 4, JavaScript hooks, authenticated fetch POST SSE, and react-markdown. The research workspace keeps that stack, authentication helpers, API URL configuration and conversation endpoints. New research code uses strict TypeScript. Normal chat is the default view and is also available at `?view=chat`; it is lazy loaded with its existing styles. A visible Chat / Deep research switch opens the research workspace at `?view=research`. Switching carries an unsent question in the URL. The existing composer research selector opens this workspace as well.

Six implementation milestones:
1. Design tokens and responsive three-pane shell.
2. Validated events, pure reducer, SSE adapter and timed mock stream.
3. Live timeline, plan checklist, parallel tools and inspector primitives.
4. Sanitized report, citations, source previews and exports.
5. Authenticated integration, history, explicit states, themes and responsive accessibility.
6. Regression tests, browser screenshots, visual review and production checks.

## Files and responsibilities

All feature code is in `frontend/src/features/research/`.

| File | Responsibility |
| --- | --- |
| model.ts | Zod discriminated event union, inferred types, pure run reducer, URL normalization and citation selectors |
| transport.ts | Incremental SSE parser, authenticated requests, legacy backend adapter and optional GET replay transport |
| useResearch.ts | Per-session event delivery, 50ms batching, abort ownership, approval requests, history and checkpoints |
| Workspace.tsx | Pane composition, UI selection, theme, responsive dialogs and scroll-follow behavior |
| ModeSwitcher.tsx | Explicit Chat / Deep research navigation and unsent question transfer |
| NewResearch.tsx | Query composer, example prompts and explicit mock replay controls |
| RunHeader.tsx / RunNotices.tsx | Real counters, elapsed time, cancellation, failures, rate limits and connection states |
| Timeline.tsx / ToolCard.tsx | Observed phases, plan checklist, overlapping calls, honest error history and expandable tool output |
| Report.tsx / Citation.tsx | Markdown AST citation transform, sanitized report, hover previews, source selection and exports |
| Sources.tsx | Searchable evidence list, claim-specific supporting passage and raw tool inspector |
| Sidebar.tsx | Searchable sessions grouped by local calendar dates |
| VirtualList.tsx | Measured TanStack virtualization for more than 100 calls or sources |
| primitives.tsx | Pane error boundaries, clipboard feedback and focus-managed Radix mobile dialogs |
| JsonView.tsx | Lazy, syntax-highlighted JSON rendered as React nodes |
| fixtures.ts | Timed three-minute research fixture and abortable replay |
| research.css | Shared light/dark palette, spacing, typography, radii, shadows and base layout |
| features.css / workspace.css | Activity, evidence, report, responsive and print styles |

CSS loads in that order from main.tsx so feature and responsive rules override the base shell predictably. Colors are tokens, with one indigo accent and restrained semantic status colors. UI typography uses Inter when installed and a local system fallback. Report text uses a maximum 70-character reading width.

## Data flow

```mermaid
flowchart LR
  SSE[Authenticated POST SSE] --> Adapter[Validate and adapt]
  Replay[Mock or saved event log] --> Validate[Zod validation]
  Adapter --> Batch[50ms batch]
  Validate --> Batch
  Batch --> Reducer[Pure run reducer]
  Reducer --> Timeline
  Reducer --> Report
  Reducer --> Evidence[Sources and inspector]
  Reducer --> Checkpoint[Owner-scoped local checkpoint]
```

Run state is derived from events. UI-only concerns such as a selected source, inspector tab, draft, theme and collapsed panes stay outside the reducer. Session list metadata and history loading errors are separate from a run.

RunState contains the ordered event log, received event IDs, lifecycle, connection state, plan, keyed tool calls, canonical sources and aliases, explicit citation mappings, report text, summaries and optional usage totals. Tool histories preserve errors after recovery. Run termination marks unfinished calls interrupted instead of pretending they succeeded.

The reducer ignores duplicate IDs and events for another run. Events sort by sequence, timestamp and ID. Normal delivery projects incrementally; late events trigger deterministic reprojection. Tests cover reverse delivery, missing events arriving after resume, duplicates, failures and cancellation. Finished backend history is converted to the same events and reducer.

### Canonical envelope

```json
{
  "id": "run-123:42",
  "runId": "frontend-session-id",
  "seq": 42,
  "at": 1797116400000,
  "type": "tool_call_finished",
  "callId": "call-8",
  "output": "Retrieved evidence...",
  "resultCount": 5,
  "httpStatus": 200
}
```

The schema is the single source of truth; RunEvent is inferred with z.infer. Event variants include:

- run_started, run_metadata
- plan_created, plan_approved, plan_item_updated, phase_changed
- tool_call_started, tool_call_progress, tool_call_finished, tool_call_failed
- source_found, reasoning_summary, citation_added
- report_delta, report_snapshot, usage_updated, connection_changed
- run_completed, run_failed, run_cancelled

The compatibility adapter generates session-local IDs and receive-order sequence numbers because the current backend has no durable event identity. Those IDs make a saved frontend checkpoint replayable; they cannot deduplicate an unidentifiable legacy event across server reconnections. Canonical payloads already containing the envelope pass validation directly and must carry the owning frontend session runId.

### Existing backend mapping

| Backend SSE | Research projection |
| --- | --- |
| thread_id | run_metadata.threadId |
| deep_research_plan | plan_created, awaiting explicit user approval |
| deep_research_started | plan_approved and backend run metadata |
| planning_started | Planning phase |
| research_question_queued/started/completed/failed/retrying | Checklist status and explicit failure/retry message |
| tool_started/tool_completed | Tool lifecycle using tool_call_id |
| agent_progress.data tool_start/progress/complete/error | Enrich the same outer tool call rather than adding another card |
| agent_progress.data source / sources | source_found, without reusing search-local result indexes as citations |
| synthesis_started | Synthesizing phase |
| report_token / token | report_delta and Writing when first report content arrives |
| deep_research_complete | Authoritative report_snapshot and terminal state |
| error / HTTP 429 | run_failed, optionally rateLimited |

A legacy phase is labeled as inferred when derived from a tool or workflow event. The stepper marks only observed phases complete. Simultaneous or overlapping tool intervals render as a parallel group. The UI does not turn a list of calls into invented sequential progress.

SSE parsing handles arbitrary UTF-8 chunks, CRLF boundaries, multiline data, comments, final frames, malformed JSON and reader cleanup. Consumer exceptions are not swallowed as parse warnings. Event data is capped at 4MiB per frame. Invalid schemas produce a readable failure while retaining received results.

## Citation and evidence rules

Sources deduplicate by normalized URL, removing fragments and known tracking parameters while preserving semantic query parameters. Aliases reconcile IDs arriving later.

Bare [n] citations resolve only from an explicit citation_added event or an explicit Markdown reference/numbered link containing the source URL. Search result indexes restart on each search and are never treated as global citation numbers. Exact report URL links can match known sources without inventing a passage.

Unresolved numbers remain reserved and get a visible pending-source fallback. Discovery-order numbering cannot silently claim an unresolved citation. The report and exports include a Sources section with every citation number, including multiple numbers referring to one canonical source. Clicking a particular claim selects its corresponding passage, rather than always showing the first passage attached to that source.

Supporting passages are shown only when provided. Search snippets are labeled retrieved excerpts; absence of claim-level support is explicit. The interface does not invent confidence scores, publication dates, HTTP statuses, token counts, favicons or source assessments. Missing favicons use a local icon fallback.

Markdown passes through react-markdown and rehype-sanitize, with HTML skipped. Citation transforms operate on Markdown text nodes and skip code. Raw model HTML is never injected. Source URLs require HTTP(S). External links use a new tab and rel="noopener noreferrer". Remote report images are not loaded.

Markdown export preserves citation text and reference definitions. PDF export opens the browser print/save-to-PDF flow with report-focused print styles; it does not use a server PDF service.

## Interaction, states and performance

Desktop has three panes. Tablet hides sessions behind a focus-managed dialog and keeps the evidence panel. Mobile uses one main column and a bottom source/inspector sheet. Modal focus returns to the invoking control. Inspector tabs, native tool disclosures, citations and controls support keyboard operation; status announcements use a concise polite live region. There are visible focus rings, a skip link, semantic lists and reduced-motion rules.

The empty view provides query examples. Connecting uses skeletons. Running, awaiting approval, 30+ minute runs, partial reports, cancellation, failure, rate limits, offline/interrupted/reconnecting, empty sources and large reports have explicit content. Failed and cancelled runs keep their completed work and exports. Browser-initiated cancellation is labeled unconfirmed unless the backend acknowledges it.

Scroll-follow stops when the user reads earlier content. Jump to latest restores it. Sources and inspector have their own scrolling and isolated error boundaries.

Events batch every 50ms. Timeline items are memoized; completed tool timers do not keep changing. The Markdown body receives only report/evidence data and a stable source callback, avoiding reparsing on every activity update. Report and raw JSON views are lazy loaded. Lists virtualize beyond 100 underlying calls/sources, including very large overlapping groups. Virtual positioning uses measured DOM transforms and spacer heights rather than per-card presentational inline styles.

Development React Profiler samples appear as Performance entries named research-render. Browser tests collect these durations while exercising the stream. Checkpoints debounce local writes and use a user-specific key; mock checkpoints use a separate namespace. Storage failures leave the current run usable and show a recovery message. Saved research remains on the device until browser storage is cleared.

## Adding a new tool card

1. Prefer the existing generic tool card. Send tool_call_started with a stable callId, clear summary, name and input; use the same ID for progress, finish or failure.
2. Add an icon/name rule to ToolIcon and a tool-specific preview component only when it adds useful structure, such as code execution output. Keep raw details behind disclosure.
3. Associate source_found records with toolId. Supply resultCount or httpStatus only when actually observed.
4. If a new structured payload is required, add it to the relevant Zod event variant, infer its TypeScript type, and project it in the pure reducer. Do not mutate component state directly from a tool callback.
5. Extend the legacy adapter only if the wire format requires it. Include question/attempt scope to avoid correlating concurrent same-name calls incorrectly.
6. Add one reducer test for its lifecycle, a component test for useful output and failure behavior, and a mock fixture event. Reuse semantic design tokens and accessible controls.

## Backend additions still needed

No backend files were changed. The frontend works against the existing planning/approval and conversation endpoints; these additions are needed to close the remaining server guarantees:

| Gap | Minimal change |
| --- | --- |
| Durable event identity | Persist id, run_id, monotonic sequence and occurred_at for every event, including report deltas. Emit the same IDs in SSE id fields and JSON. |
| Resume after network loss | Add an owner-scoped GET /research/runs/:id/events?after=:cursor that replays persisted events and then tails the run. Advertise its replayUrl in run_metadata. Echo an optional client_run_id as canonical runId, and retain the internal ID as backendRunId. |
| Exact claim support | Emit citation_added with number, canonical source ID/URL, claimId and exact retrieved passage during synthesis. Preserve these mappings in stored history. |
| Unambiguous tool correlation | Include tool_call_id, question_id and attempt in custom tool events as well as outer workflow events. Current fallback correlation cannot distinguish all concurrent same-name calls without IDs. |
| Confirmed cancellation | Add an owner-scoped cancel endpoint and terminal run_cancelled acknowledgement, including cancellation of child tasks and saved partial work. |
| Complete telemetry | Supply usage_updated totals, real HTTP status, publication dates and optional source assessments. Emit short reasoning_summary events if summaries are desired; raw question tokens are not presented as private reasoning. |
| Complete historical replay | Persist the approved plan, canonical event stream, citation mappings and terminal timestamps alongside reports. Current history cannot reconstruct telemetry never saved by the backend. |

The frontend offers GET replay only when the backend advertises it and validates the replay URL against the configured API origin before attaching credentials. It never automatically repeats a creation POST to reconnect. A legacy stream interruption preserves its checkpoint and explains that retry starts a new attempt.

## Running locally

From frontend:

```powershell
npm ci
npm run dev
```

Configure VITE_API_BASE_URL in frontend/.env.local when FastAPI runs on a different origin. The default empty value uses the frontend origin; production can route API paths through its web server. No API host or credentials are hardcoded.

For the independent replay:

```powershell
npm run dev:mock
```

Open the printed local URL with `/?mock=1`. The default fixture lasts three minutes. The UI offers 10x and 30x replay, a completed-report scenario and cancellation during writing. All passages and findings are visibly illustrative fixtures, not verified quotations. Query parameter `speed=30` is convenient for review.

Production builds require explicit VITE_ENABLE_MOCK_REPLAY=true to expose `?mock=1`. See frontend/.env.example. Normal authentication remains required for real requests.

## Verification

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run test:e2e
```

Install the Playwright browser with `npm exec playwright install chromium` when needed. PLAYWRIGHT_CHANNEL=chrome can use an installed Chrome instead; the default Chromium channel uses Playwright's full browser build. PLAYWRIGHT_BASE_URL can point the tests at an existing preview.

Verified in this workspace:

- 26 unit/component tests: deterministic replay, duplicate/out-of-order events, failure, cancellation, resume, source aliases, rigorous citation numbering, claim-specific passage selection, unsafe Markdown and SSE parsing/correlation.
- 15 Playwright tests: run/timeline/citation/export, actual PDF file generation, cancellation, authenticated planning/approval contract, rate limits, network loss, checkpoint reopening, 150-item virtualization, normal-chat mode and round-trip draft switching on desktop/mobile, plus desktop/tablet/mobile in light/dark.
- Screenshot review at 1440x1000, 900x1100 and 390x844. Corrected narrow phase overflow, mobile text spacing and competing citation popover/source-sheet behavior.
- No app console warnings/errors in the successful full research/export browser flow.

Local review artifacts are in frontend/artifacts/screenshots/ (16 images, including normal chat on desktop and mobile) and frontend/artifacts/research-report.pdf. Playwright HTML reports and traces live under its ignored report directories. They are intentionally excluded from Git.

Real provider/database execution was not verified with an authenticated backend account. Browser integration tests intercept the existing endpoints with contract fixtures; they verify the real client transport and approval behavior, not provider availability. Server-side resume, exact live claim passages, usage totals and acknowledged cancellation require the additions above.

# Deep Research UI architecture

## Repository decisions and milestones

The inspected repository uses React 19, Vite 8, Tailwind 4, JavaScript hooks, authenticated fetch POST SSE, and react-markdown. The research workspace keeps that stack, authentication helpers, API URL configuration and conversation endpoints. New research code uses strict TypeScript. Chat and Deep research share one mounted workspace, one design system, one authentication flow and one mode selector. Chat is the default; `?view=chat` and `?view=research` initialize the selected mode. Mode buttons update local state and replace the URL without navigating. The selected mode applies to the next message; current research continues until it finishes or the user stops it. Drafts stay in memory. Legacy App.jsx and its stylesheet are no longer mounted.

Six implementation milestones:
1. Design tokens and responsive three-pane shell.
2. Validated events, pure reducer, SSE adapter and timed mock stream.
3. Live timeline, plan checklist, parallel tools and inspector primitives.
4. Sanitized report, citations, source previews and Markdown copying.
5. Authenticated integration, history, explicit states, themes and responsive accessibility.
6. Regression tests, browser screenshots, visual review and production checks.

## Files and responsibilities

All feature code is in `frontend/src/features/research/`.

| File | Responsibility |
| --- | --- |
| model.ts | Zod discriminated event union, inferred types, pure run reducer, URL normalization and citation selectors |
| transport.ts | Incremental SSE parser, authenticated requests, legacy backend adapter and optional GET replay transport |
| useResearch.ts | Per-turn event delivery, 50ms batching, abort ownership, edited approval requests, live steering, full conversation history and checkpoints |
| Workspace.tsx | Pane composition, UI selection, theme, responsive dialogs and scroll-follow behavior |
| ModeSwitcher.tsx | One in-place Chat / Deep research selector; never unmounts the stream owner |
| PastTurn.tsx | Memoized earlier conversation turns with stable citation/inspector callbacks; old reports do not reparse on every new token |
| ChatActivity.tsx / Composer.tsx | Compact chat work disclosures, measured usage and a shared follow-up composer |
| ResearchControls.tsx | Editable plan questions, add/remove controls, validation, approval and live steering with failed-task retry |
| NewResearch.tsx | Query composer, example prompts and explicit mock replay controls |
| RunHeader.tsx / RunNotices.tsx | Real counters, elapsed time, cancellation, failures, rate limits and connection states |
| Timeline.tsx / ToolCard.tsx | Observed phases, overlapping calls, honest error history and expandable tool input/output |
| Report.tsx / Citation.tsx | Markdown AST citation transform, sanitized report, hover previews, source selection and Markdown copying |
| Sources.tsx | Searchable evidence list, claim-specific supporting passage and raw tool inspector |
| Sidebar.tsx | Searchable sessions grouped by local calendar dates |
| VirtualList.tsx | Measured TanStack virtualization for more than 100 calls or sources |
| primitives.tsx | Pane error boundaries, clipboard feedback and focus-managed Radix mobile dialogs |
| JsonView.tsx | Lazy, syntax-highlighted JSON rendered as React nodes |
| fixtures.ts | Timed three-minute research fixture and abortable replay |
| research.css | Shared light/dark palette, spacing, typography, radii, shadows and base layout |
| features.css / workspace.css / conversation.css | Activity, evidence, report, responsive and print styles |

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

Each turn has its own event-derived run. Session metadata links previousId to earlier turns; the sidebar presents the latest turn for a conversation while earlier queries, answers, activity and metrics remain inspectable. Follow-ups retain the backend conversation thread_id. New conversations use a new thread. Source and tool selection resets when changing turns to prevent evidence from a prior topic appearing as current evidence.

Run state is derived from events. UI-only concerns such as a selected source, inspector tab, draft, theme and collapsed panes stay outside the reducer. Session list metadata and history loading errors are separate from a run.

RunState contains the ordered event log, received event IDs, lifecycle, connection state, plan, keyed tool calls, canonical sources and aliases, explicit citation mappings, report text, summaries and optional usage totals. Tool histories preserve errors after recovery. Run termination marks unfinished calls interrupted instead of pretending they succeeded. stop_requested/stop_failed events track pending acknowledgement and retryable stop errors.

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
| progress agent_start/complete/error | Brief recorded work updates; never private chain-of-thought |
| usage | usage_updated with input/output/cache totals reported by the supervisor model |
| chat_complete | Explicit normal-chat completion; successful EOF remains compatible with older backends |
| error / HTTP 429 | run_failed, optionally rateLimited |

A legacy phase is labeled as inferred when derived from a tool or workflow event. The stepper marks only observed phases complete. Simultaneous or overlapping tool intervals render as a parallel group. The UI does not turn a list of calls into invented sequential progress.

SSE parsing handles arbitrary UTF-8 chunks, CRLF boundaries, multiline data, comments, final frames, malformed JSON and reader cleanup. Consumer exceptions are not swallowed as parse warnings. Event data is capped at 4MiB per frame. Invalid schemas produce a readable failure while retaining received results.

## Citation and evidence rules

Sources deduplicate by normalized URL, removing fragments and known tracking parameters while preserving semantic query parameters. Aliases reconcile IDs arriving later.

Bare [n] citations resolve only from an explicit citation_added event or an explicit Markdown reference/numbered link containing the source URL. Search result indexes restart on each search and are never treated as global citation numbers. Exact report URL links can match known sources without inventing a passage.

Unresolved numbers remain reserved and get a visible pending-source fallback. Discovery-order numbering cannot silently claim an unresolved citation. The collapsed Sources section includes every mapped citation number, including multiple numbers referring to one canonical source. Clicking a particular claim selects its corresponding passage, rather than always showing the first passage attached to that source.

Supporting passages are shown only when provided. Search snippets are labeled retrieved excerpts; absence of claim-level support is explicit. The interface does not invent confidence scores, publication dates, HTTP statuses, token counts, favicons or source assessments. Missing favicons use a local icon fallback.

Markdown passes through react-markdown and rehype-sanitize, with HTML skipped. Citation transforms operate on Markdown text nodes and skip code. Raw model HTML is never injected. Source URLs require HTTP(S). External links use a new tab and rel="noopener noreferrer". Remote report images are not loaded.

Copy response preserves exactly the original model Markdown and inline citations; it does not append app-generated reference definitions. Download and Print controls were removed from both modes at the user’s request.

## Interaction, states and performance

Desktop has three panes. Tablet hides sessions behind a focus-managed dialog and keeps the evidence panel. Mobile uses one main column and a bottom source/inspector sheet. Modal focus returns to the invoking control. Inspector tabs, native tool disclosures, citations and controls support keyboard operation; status announcements use a concise polite live region. There are visible focus rings, a skip link, semantic lists and reduced-motion rules.

The empty view provides query examples. Connecting uses skeletons. Running, awaiting approval, 30+ minute runs, partial reports, cancellation, failure, rate limits, offline/interrupted/reconnecting, empty sources and large reports have explicit content. Failed and cancelled runs keep their completed work and Markdown copying. Browser-initiated cancellation is labeled unconfirmed unless the backend acknowledges it.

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

Backend changes in this revision:
- Chat context is built from visible user/final-assistant messages once. Stored internal subagent findings are excluded.
- The normal supervisor and web/news/research/arXiv task agents explicitly disable checkpoint inheritance. The database preserves conversational context; old execution tasks and tool calls cannot be replayed into a new question.
- The supervisor prompt prioritizes the latest user question when topics change.
- Normal chat emits chat_complete and actual supervisor model input/output/cached token usage when the provider supplies it. Structured message blocks stream only public text, excluding private reasoning.
- Search source events include the retrieved excerpt. The frontend labels these excerpts separately from exact claim-level supporting passages.
- Existing research planning, approval and steering endpoints are reused. Approval submits edited questions; steering sends thread_id, run_id and question and adds the acknowledged task to the same event-derived plan.

These additions are still needed to close the remaining server guarantees:

| Gap | Minimal change |
| --- | --- |
| Durable event identity | Persist id, run_id, monotonic sequence and occurred_at for every event, including report deltas. Emit the same IDs in SSE id fields and JSON. |
| Resume after network loss | Add an owner-scoped GET /research/runs/:id/events?after=:cursor that replays persisted events and then tails the run. Advertise its replayUrl in run_metadata. Echo an optional client_run_id as canonical runId, and retain the internal ID as backendRunId. |
| Exact claim support | Emit citation_added with number, canonical source ID/URL, claimId and exact retrieved passage during synthesis. Preserve these mappings in stored history. |
| Unambiguous tool correlation | Include tool_call_id, question_id and attempt in custom tool events as well as outer workflow events. Current fallback correlation cannot distinguish all concurrent same-name calls without IDs. |
| Persisted partial cancellation history | Stop acknowledgement and task termination are implemented. Persist canonical partial-run events alongside reports to recover all partial work on another device. |
| Complete telemetry | Supply all-agent usage and billing totals, real HTTP status, publication dates and optional source assessments. Current chat telemetry is explicitly labeled assistant model usage; costs and missing model usage are never fabricated. Emit short reasoning_summary events if summaries are desired; raw question tokens are not presented as private reasoning. |
| Complete historical replay | Persist the approved plan, canonical event stream, citation mappings and terminal timestamps alongside reports. Current history cannot reconstruct telemetry never saved by the backend. |

The frontend offers GET replay only when the backend advertises it and validates the replay URL against the configured API origin before attaching credentials. It never automatically repeats a creation POST to reconnect. A legacy network interruption or full page reload preserves its checkpoint and explains that retry starts a new attempt. Switching modes or selecting another conversation does not close the connection or require backend resume.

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

- 37 unit/component tests: deterministic replay, duplicate/out-of-order events, failure, cancellation, resume, source aliases, rigorous citation numbering, claim-specific passage selection, unsafe Markdown, SSE parsing/correlation, chat usage/completion, edited plan approval, question limits and steering rejection.
- 25 Playwright tests cover run/timeline/citation/copy controls, absence of Download/Print, cancellation, authenticated planning/approval, edited plans, live steering, rate limits, network loss, checkpoint reopening, virtualization, new-topic isolation, unanswered history turns and actual stream continuity while switching modes. Normal chat and research screenshots cover desktop/tablet/mobile in light/dark.
- Screenshot review at 1440x1000, 900x1100 and 390x844. Corrected narrow phase overflow, mobile text spacing and competing citation popover/source-sheet behavior.
- Eleven Python regressions cover chat context, current-query isolation, model usage/public text, cancellation ownership, acknowledgement ordering, planning/disconnect cleanup, and cancellation of the real workflow’s parallel question tasks. Run with `python -B -m unittest api.service.test_chat_context api.service.test_research_cancellation -v`.
- No app console warnings/errors in the successful research/citation browser flow.

Local screenshots for both modes at desktop, tablet and mobile sizes in light/dark themes are in frontend/artifacts/screenshots/. Playwright HTML reports and traces live under its ignored report directories. These review artifacts are intentionally excluded from Git. Download and Print are absent from the application.

Real provider/database execution was not verified with an authenticated backend account. Browser integration tests intercept the existing endpoints with contract fixtures; they verify the real client transport and approval behavior, not provider availability. Server-side resume, exact live claim passages and all-agent usage totals require the additions above. Backend cancellation and ownership are covered by isolated tests; a live provider/database deployment still needs an integration check.

Both modes show plain user messages and one collapsed Thinking disclosure. Running status, plan generation, phases, tool calls, brief updates and optional usage stay inside that disclosure. A plan ready for approval is readable outside it, with an explicit Edit plan action and add/remove controls. During execution the checklist and steering controls remain inside Thinking. Greetings show only the answer, without completed labels, zero counters, report placeholders or empty Sources sections. Sources at the end of an answer are collapsed. Copy response copies exactly the model response without appending UI source lists, status or telemetry. Enter submits both initial and follow-up composers; Shift+Enter inserts a newline and IME composition is preserved.

The existing owner-scoped conversation DELETE endpoint is restored in the sidebar. Deleting a conversation removes its connected local turns and checkpoints, and waits for active research to stop before deleting backend history. A failed delete retains the conversation and shows an error.

Stop uses POST /deep-research/cancel with thread_id. Ownership is checked before changing research_runs. Planning, research and synthesis executions have persistent phases; cancel requests work across API workers. An independent watcher cancels the actual stream producer, closes provider generators and awaits the workflow's child-task cleanup. The server acknowledges cancellation only after that cleanup. Paused plans are marked cancelled and cannot be approved afterward. HTTP 202 means cancellation is still pending; the client keeps the stream alive and polls rather than pretending the work stopped. Normal completion and cancellation updates cannot overwrite a cancelled run. No new table is required beyond the existing research_runs schema.

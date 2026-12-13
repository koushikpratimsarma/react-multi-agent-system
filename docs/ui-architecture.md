# Research workspace architecture

## Inspection and plan

The existing application uses React 19 + Vite, Tailwind 4, JavaScript hooks, react-markdown and authenticated fetch POST SSE. Keep these foundations, existing authentication/API helpers and the legacy chat; add a strictly typed research feature instead of migrating the server or framework.

Milestones (commit each):
1. Semantic design tokens and responsive three-pane shell.
2. Zod discriminated event schema, deterministic reducer, SSE adapter and timed mock fixtures.
3. Timeline, plan checklist, tool cards and inspector.
4. Sanitized report, citation reconciliation, source previews and exports.
5. Explicit run/network states, history, responsive dialogs and accessibility.
6. Reducer/component/browser tests, screenshots, visual corrections and production build.

Feature structure: src/features/research/{model,transport,fixtures,useResearch,Workspace,Timeline,ToolCard,Report,Sources,Sidebar,primitives}. RunState contains ordered validated events, plan items, keyed tool calls, canonical sources, citation mappings, report and lifecycle. UI-only state (selection, panels, theme, draft) is outside the reducer. Network and history changes become events. Tokens render in 50ms batches. Report markdown is memoized and heavy rendering is lazy loaded.

## Existing wire mapping

| Backend SSE | Canonical event |
| --- | --- |
| thread_id | run_metadata |
| deep_research_plan | plan_created (requires user approval) |
| deep_research_started | plan_approved + run_metadata |
| planning_started/completed | phase_changed / reasoning_summary |
| research_question_queued/started/completed/failed/retrying | plan_item_updated |
| tool_started/tool_completed | tool_call_started/finished/failed |
| agent_progress.data tool_start/progress/complete/error | tool lifecycle (enrich outer calls rather than duplicate them) |
| agent_progress.data source, sources | source_found |
| synthesis_started/completed | phase_changed |
| report_token, token | report_delta |
| deep_research_complete | report_snapshot + run_completed/failed/cancelled |
| error, HTTP 429 | run_failed / rate_limited |

## Backend limits and minimal contracts

The frontend must not invent telemetry, confidence, evidence passages or progress. Existing tool results and source snippets are displayed as retrieved excerpts, never as verified claim support.

Needed for server-grade resumability: append every event to an owner-scoped run log with stable id, monotonic sequence, run_id and occurred_at; send SSE id fields; expose GET /research/runs/:id/events?after=:cursor. Do not repeat the POST to reconnect (it would start work again). Frontend checkpoints can replay locally; interrupted legacy SSE cannot safely resume.

Needed for rigorous citations: synthesis should emit citation_added with number, canonical source URL/id, claim id and exact supporting passage from retrieved text. Search indexes restart per search and cannot serve as report citation numbers. Until supplied, ambiguous bare [n] stays unresolved; exact report URL links can map safely to a known source.

Needed for reliable correlation: include tool_call_id, question_id, attempt on custom tool events as well as outer workflow events. Include parallel_group only for known concurrent batches. HTTP status, usage totals, publication dates and relevance/credibility assessments are optional; show unavailable when absent.

Needed for cancellation: owner-scoped POST /research/runs/:id/cancel and an acknowledged run_cancelled event. Current AbortController stops the client stream; it cannot prove backend work stopped.

No backend changes are made implicitly; compatibility is implemented against current endpoints and the extended canonical contract can be adopted incrementally.

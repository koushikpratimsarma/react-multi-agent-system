# Deep Research: Gyanesh vs ChatGPT vs Gemini

## 1. Executive assessment

Gyanesh combines ordinary Chat with an approved-plan Deep Research workflow. It can answer conversational requests naturally, generate an editable research plan, wait for human approval, investigate questions concurrently, accept additional questions during investigation, and stream a consolidated report with recorded activity and sources. Completed research reports can be copied or downloaded as Markdown.

Its clearest value is control over the application: branding, orchestration, persistence, tools, and deployment can be adapted to a client's workflow. The reviewed implementation does not establish equivalent research accuracy, completeness, reliability, or performance to ChatGPT or Gemini.

The appropriate positioning is **a customizable research application with an implemented end-to-end workflow**. A production-readiness or quality-parity claim requires operational checks and measured evaluations.

### Current Gyanesh updates

| Area | Current implementation |
| --- | --- |
| Identity and welcome | Gyanesh branding is shared through `branding.ts`; the Deep Research welcome introduces Gyanesh as an intelligent research companion. |
| Workspace access | Login or registration is required. Existing sessions are checked through `/api/auth/me`; unauthorized responses return the user to login. |
| Planning feedback | The stream distinguishes understanding the request from generating a plan. Invalid structured output receives up to three attempts within the scoped planning timeout. |
| Human review | Users can edit, add and remove plan questions, then approve or dismiss the plan. Research begins after approval in the dedicated workflow. |
| Live steering | The main message composer can submit additional questions during investigation. Plan controls also support additions before synthesis closes intake. |
| Report delivery | Only a completed research report receives Download report. Ordinary replies do not. Downloads are Markdown files with a sources section added when needed. |
| Stop | Deep Research requests backend cancellation and waits for confirmation; the UI distinguishes stopping from confirmed cancellation. |
| Deployment integration | Nginx matches exact and nested Chat/conversation paths. Compose passes provider and concurrency settings; host frontend assets still need building before deployment. |

See [README.md](README.md) for setup and [architecture.md](architecture.md) for the detailed technical workflow.

## 2. What is being compared?

| Name | Meaning in this document |
| --- | --- |
| Gyanesh | This repository's React/FastAPI application and LangGraph research workflow. |
| ChatGPT Deep Research | The user-facing research experience documented for ChatGPT Work. "GPT" alone names a model family and is not the full research product. |
| Gemini Deep Research | The user-facing Deep Research feature in Gemini Apps. |
| Developer APIs | Separate services for embedding vendor capabilities into an application. Their controls are not automatically features of the consumer interfaces. |

Official ChatGPT documentation describes multi-source research using Deep research in Work, with relevant files or connected context and a reviewable report. Availability depends on the account and workspace. [OpenAI: web search and Deep research](https://learn.chatgpt.com/docs/web-search)

Gemini documents a research plan that can be edited before starting, followed by report generation. Its availability and quotas depend on the user's plan and account. [Google: Deep Research in Gemini Apps](https://support.google.com/gemini/answer/15719111?hl=en)

Vendor features below are documentation-based, not results of testing these products in a specific client account. "Not established" means the reviewed documentation did not resolve the detail; it does not mean the feature is absent.

## 3. Capability comparison

References in vendor cells link to the official source. Local capabilities are detailed in Sections 4-6.

| Capability | Gyanesh: current code | ChatGPT | Gemini Apps |
| --- | --- | --- | --- |
| Multi-source investigation | Tavily web search, arXiv, HTML and PDF URL readers. | Multi-source research and report review. [Source](https://learn.chatgpt.com/docs/web-search) | Google Search by default. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Plan review | Explicit approval; edit, add or remove questions before starting. | Exact structured approval/edit controls not established by reviewed sources. | Edit plan before starting. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Additional direction | Add questions from the main composer or plan controls until synthesis starts; running questions are not rewritten. | Follow-up questions documented; exact mid-run controls not established. [Source](https://learn.chatgpt.com/docs/web-search) | Exact mid-run controls not established by reviewed source. |
| Parallel work | Configurable question concurrency; default four per run. | Internal scheduling not established. | Internal scheduling not established. |
| Uploaded/private information | No file-upload research flow or business-source connectors in the reviewed implementation. | Files and connected context supported. [Source](https://learn.chatgpt.com/docs/web-search) | Files, NotebookLM; connected Gmail/Drive. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Source transparency | Tool activity, queries, findings and deduplicated source links. | Report sources and recorded search activity. [Source](https://learn.chatgpt.com/docs/web-search) | Research report; source selection controls. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Claim verification | Citation instructions; no deterministic claim-to-source validation. | No accuracy guarantee established by reviewed sources. | No accuracy guarantee established by reviewed sources. |
| Report output | Streamed Markdown, clipboard copy, and a completed-report Markdown download. | Work broadly supports downloadable documents and PDFs; exact Deep Research export controls require account verification. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Docs export, Canvas sharing, copy. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Visual reports | No dedicated report chart/artifact pipeline in the reviewed flow. | Work broadly supports visual and interactive outputs; not a promise for every research report. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Ultra visual reports include charts and simulations. [Source](https://blog.google/products-and-platforms/products/gemini/visual-reports/) |
| Background use | Can switch conversations while the page stays open. Browser checkpoints restore received state; refresh does not guarantee execution continuation. | Cloud Work can continue after closing the desktop app; verify the selected research surface. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Can leave chat and receive completion notification. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Deployment control | Application and database can run on client infrastructure; external APIs still process research data. | Managed product; reviewed docs also describe local/cloud Work options. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Managed application. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Research limits | Explicit question cap; no complete per-user cost/budget system established. | Account/workspace availability varies. [Source](https://learn.chatgpt.com/docs/web-search) | Daily and concurrent request limits vary. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Proven quality/speed advantage | Not measured. | Not measured in this review. | Not measured in this review. |

Gemini's current help page notes that visual reports are unavailable when Workspace sources are included. Do not promise every source/visual combination. [Google: report restrictions](https://support.google.com/gemini/answer/15719111?hl=en)

## 4. How Gyanesh works

```mermaid
flowchart TD
    A[Authenticated user submits a query] --> B{Selected mode}
    B -->|Chat| C[Supervisor and specialist tools]
    B -->|Deep Research| D{Model planning decision}
    D -->|Conversation or missing details| E[Stream ordinary reply]
    D -->|Researchable request| F[Generate structured plan]
    F --> G[Human edits and reviews plan]
    G -->|Dismiss| X[End without investigation]
    G -->|Approve| H[Investigate questions concurrently]
    Q[New questions from composer or plan controls] --> R[(PostgreSQL steering queue)]
    R --> H
    H --> T[Search and read sources]
    T --> U[Findings or explicit question failures]
    U --> V[Drain additions and atomically close intake]
    V --> W[Stream synthesized report]
    W --> Y[(Save report, activity and sources)]
    Y --> Z[Copy or download Markdown]
```

### API and conversation paths

The authenticated frontend sends `POST /chat/stream` with the message, conversation `thread_id` when present, and `mode`. Responses use server-sent events over the POST response. The backend checks conversation ownership and supplies visible conversation history to the selected path.

Chat uses the supervisor, which can answer directly or delegate to specialist agents. Its direct deep-agent tool is separate from the dedicated Deep Research graph and does not provide that graph's approval pause. The non-streaming `POST /chat` currently uses the supervisor regardless of the supplied mode.

### Planning and approval

`PlanningDecision.result` is a required, non-null union of `ResearchPlan` and `ResearchReply`. The model uses the current request and visible conversation context to decide whether investigation is needed. Greetings, identity questions and requests missing essential research details can receive an ordinary answer or clarification.

For researchable requests, the planner generates a topic, objective and questions. The prompt requests 3-8 questions; the schema accepts 3-20. Invalid structured output is retried up to three total attempts. The earlier nullable plan/reply fields have been replaced by one required result. Empty or malformed decisions trigger format repair; repeated invalid output still produces an explicit error.

`planning_started` and `plan_generation_started` distinguish understanding the request from generating a plan. The service places a **30-second timeout around the initial planning stream and plan-state retrieval**. Setup outside that block and subsequent research are not covered. This is a planning timeout, not a 30-second report promise.

A real plan pauses at a persistent LangGraph approval interrupt. The first stream ends while the user reviews the plan. The interface supports editing, adding and removing questions. `POST /deep-research/approve` resumes the graph with approval or rejection and the reviewed questions.

### Question execution

Approved questions run under an asynchronous semaphore. Each question uses the tool-enabled deep-research agent with a separate thread identifier per attempt. Its explicitly configured tools include Tavily web search, arXiv search, an HTML reader and a PDF reader. Exa news search belongs to the Chat specialist path.

Retryable failures can receive one automatic retry. Permanent failures remain visible. If some questions succeed, synthesis can proceed with an explicit research-gaps notice. If all questions fail, the run raises an error instead of producing a normal complete report.

### Adding questions during research

The main composer remains usable while investigation runs. Submitting from it, or using the plan's add-question controls, sends `POST /deep-research/steer` with the owned conversation ID, execution `run_id` and question. The execution ID comes from `deep_research_started` and differs from the conversation ID.

Each added question is limited to 2,000 characters and shares the 20-question total ceiling. PostgreSQL row locking coordinates admissions and numbering. The workflow claims queued additions while investigation remains active. Closing an empty queue and entering synthesis are coordinated atomically, so an accepted addition is not silently lost at that boundary.

Steering adds work; it does not rewrite an already running question. A manual retry submitted as another question consumes another slot. Once synthesis begins, new work is rejected for that run. The composer can retain a draft, but cannot add it to an already closed intake.

### Report and activity

Synthesis combines the collected findings against the expanded approved plan and streams the report. It does not perform another retrieval pass. Successful reports, activity and sources are saved for later conversation display.

The active report component renders Markdown with raw HTML disabled. Copy exports the answer text. **Download report appears only when the response is a completed research report**, not for greetings, ordinary Chat or a plan awaiting approval. The browser creates a `.md` file and appends available sources when the report does not already have a sources section. PDF and DOCX export are not implemented.

Thinking uses animated dots during active work and stops while awaiting approval, after Stop, or when the connection is interrupted. Activity presentation labels provider-backed calls as Web search, Academic search, Read webpage or Read PDF. These are recorded execution details, not private model reasoning. A source count measures retrieved links; it does not prove that every page was read or every claim supported.

### Cancellation, history and recovery

`POST /deep-research/cancel` requests cancellation for the owned run. The controlled stream watches database phase changes, cancels and awaits its producer and child tasks, then emits acknowledgment. A response may indicate cancellation is still in progress; the frontend polls until confirmation or its wait limit. Cancellation cannot undo provider processing already accepted remotely. Chat Stop only aborts the browser request and does not provide the same backend acknowledgment.

The frontend saves received event checkpoints under an owner-scoped browser-storage key and can restore that view after reload. A restored active run is marked interrupted: local state restoration is not durable live execution or event replay. Completed reports are also available through backend history; unsaved partial output is not guaranteed to survive.

PostgreSQL preserves the outer workflow and pending approval state, but the interface has no dedicated recovery endpoint for a pending plan when its browser checkpoint is lost. Active research still depends on the API process and stream lifecycle.

## 5. Current settings and boundaries

| Item | Current behavior | Practical meaning |
| --- | --- | --- |
| Planning decision | Required research plan or conversational reply; plan prompt requests 3-8 questions, schema accepts 3-20. | A conversational turn does not need a placeholder research plan. |
| Total question count | Maximum 20, including added questions. | Added retries submitted as questions consume capacity. |
| Concurrency | Default 4; environment setting clamped to 1-20. | Per-run concurrency, not a global service capacity limit. |
| Automatic retries | Up to three planning-format attempts; at most two attempts per question for retryable research failures. | Format repair and research retries are different operations; neither guarantees success. |
| Queue intake checks | Approximately every 0.5 seconds while tasks run. | Adds polling and database activity. |
| Planning timeout | 30 seconds for the scoped planning operations. | No whole-report deadline is established by this setting. |
| Web search | Up to 5 results per Tavily call. | Multiple calls and duplicate sources remain possible. |
| HTML reading | Static HTML extraction, capped at 20,000 characters. | No full JavaScript browser workflow demonstrated. |
| PDF reading | Remote PDF text extraction, capped at 40,000 characters. | No implemented OCR pipeline for scanned documents. |
| Workflow persistence | PostgreSQL outer graph checkpoints. | Supports saved workflow state and approval resumption. |
| Agent persistence | In-memory inner agent checkpointer. | Question execution state is not fully durable across restarts. |

The default provider configuration selects NVIDIA through an OpenAI-compatible endpoint; an OpenAI provider branch also exists. These are model integrations, not integrations with the ChatGPT or Gemini Deep Research products. Changing the model can change output quality, tool use, latency and cost, so it requires evaluation. See [config.py](config.py).

## 6. Implementation map by file and function

| File | Responsibility |
| --- | --- |
| [frontend/index.html](frontend/index.html), [main.tsx](frontend/src/main.tsx) | Mount the active React TypeScript application. |
| [App.tsx](frontend/src/App.tsx), [Login.tsx](frontend/src/features/research/Login.tsx) | Validate sessions, render login/registration, gate the workspace, handle sign out and remove obsolete replay parameters. |
| [branding.ts](frontend/src/features/research/branding.ts), [NewResearch.tsx](frontend/src/features/research/NewResearch.tsx) | Shared Gyanesh name and welcome presentation. |
| [Workspace.tsx](frontend/src/features/research/Workspace.tsx), [Composer.tsx](frontend/src/features/research/Composer.tsx) | Assemble the workspace and route composer submissions to new messages or live steering. |
| [useResearch.ts](frontend/src/features/research/useResearch.ts) | Manage requests, browser checkpoints, conversation restoration, approval, steering and cancellation. |
| [transport.ts](frontend/src/features/research/transport.ts), [model.ts](frontend/src/features/research/model.ts) | Decode stream events and derive canonical research state, reports and sources. |
| [ResearchControls.tsx](frontend/src/features/research/ResearchControls.tsx) | Editable plan, approval/dismissal and additional-question controls. |
| [ChatActivity.tsx](frontend/src/features/research/ChatActivity.tsx), [Timeline.tsx](frontend/src/features/research/Timeline.tsx) | Thinking feedback, stages and recorded execution activity. |
| [activityPresentation.ts](frontend/src/features/research/activityPresentation.ts) | User-facing activity labels, including provider-independent Web search wording. |
| [Report.tsx](frontend/src/features/research/Report.tsx), [reportContent.ts](frontend/src/features/research/reportContent.ts) | Markdown display, response copy and completed-report Markdown download. |
| [planner.py](agents/deep_research/planner.py) | ResearchPlan/ResearchReply union, question normalization, identity/conversation instructions and structured-output retries. |
| [workflow.py](agents/deep_research/workflow.py) | Planning, approval interrupt, concurrent investigation, retries, activity and synthesis. |
| [run_queue.py](agents/deep_research/run_queue.py) | Persistent execution phases, locked question admission, queue claims and closing intake. |
| [cancellation.py](agents/deep_research/cancellation.py) | Watch cancellation requests, stop stream work and acknowledge cleanup. |
| [agent.py](agents/deep_research/agent.py) | Configure the shared tool-using deep agent and expose its separate supervisor wrapper. |
| [service/chat.py](api/service/chat.py), [router/chat.py](api/router/chat.py) | Conversation context, authenticated API orchestration, SSE, scoped planning timeout, approval, steering and cancellation. |
| [prompts.py](prompts.py) | Supervisor instructions, including Gyanesh identity for Chat. |
| [nginx/default.conf](nginx/default.conf), [docker-compose.yml](docker-compose.yml) | Static frontend serving, API/SSE routing and container/provider configuration. |
| [architecture.md](architecture.md), [README.md](README.md) | Detailed architecture, setup, endpoint reference and deployment requirements. |

## 7. Developer APIs are a separate comparison

| Integration | Documented role | Relationship to this repository |
| --- | --- | --- |
| OpenAI Responses API with web search | Hosted search, sourced citations, search controls and longer reasoning workflows; background mode for long requests. [Official guide](https://developers.openai.com/api/docs/guides/tools-web-search?api-mode=responses) | Not the current research orchestration. An OpenAI-compatible chat endpoint does not automatically provide these tools. |
| Gemini Deep Research API | Preview agent through the Interactions API; asynchronous background execution, streaming/polling, documents and MCP tools. [Official guide](https://aistudio.google.com/docs/deep-research) | Not integrated in the reviewed code. It would be an alternative backend requiring integration and evaluation. |
| Current custom workflow | The application owns planning, approval, question scheduling, retrieval and synthesis. | Allows workflow customization while leaving implementation and operation with the project team. |

## 8. Work to complete before making client commitments

These are findings and proposed acceptance criteria, not changes made by this document.

| Priority | Area | Current gap | Suggested acceptance criterion |
| --- | --- | --- | --- |
| P0 | Deployment verification | Nginx routing now covers exact and nested Chat/conversation paths; host assets and live container behavior still need deployment validation. | Build the host frontend with the correct API origin, then verify health, authentication, conversation history and SSE in running containers. |
| P0 | Database rollout | Startup now creates and migrates missing activity/sources columns; older running deployments still need the updated backend or manual SQL. | Restart the updated service with ALTER permission and verify that existing messages and new research metadata round-trip correctly. |
| P0 | Restart recovery | Run coordination is persistent, but active tasks run in the API process; claimed work has no demonstrated lease/requeue recovery. | Restart a worker mid-run and resume or fail every question explicitly without losing or duplicating the report. |
| P0 | Evidence quality | Citations are requested from the model; support for individual claims is not checked mechanically. | Evaluate sampled claim/source pairs and display unsupported or missing evidence clearly. |
| P0 | Resource control | No complete per-user budget, global admission control or whole-run budget is established. | Enforce agreed time, usage and spend limits under concurrent load. |
| P0 | Security review | Authentication and ownership checks exist; a full review of URL fetching, tool execution, secrets and isolation is not established. | Test tenant isolation, restrict unsafe network access, and review the actual installed agent tool set. |
| P1 | Research inputs | No implemented client file-upload, OCR or business-connector research flow. | Add the specific client sources, with access controls and provenance. |
| P1 | Delivery formats | Markdown download and copy are implemented; PDF, DOCX and dedicated visual report exports are not. | Add any client-required formats while preserving sources and report structure. |
| P1 | Monitoring | No measured service-level objectives or complete usage accounting established. | Track run outcomes, provider errors, latency percentiles and cost per completed report. |
| P1 | Session recovery | Browser checkpoints restore received state, but do not resume live execution; pending-plan recovery depends on retained client state. | Recover approval and authoritative run status without relying on browser storage, and define restart/resume behavior. |

Hosting the application and database on client infrastructure does not keep all research processing local: selected model and search providers receive relevant inputs. Data handling, retention and contractual requirements must be checked for the actual deployment.

A database queue table is also not a standalone durable worker system. Initial plan questions are scheduled in memory, and claimed additions have no demonstrated automatic recovery after a crash.

## 9. Quality, speed and cost evaluation

Do not compare the application's 30-second planning timeout with a vendor's whole-report completion time. Measure equivalent stages and outcomes.

Use the same prompts, required output, date window, available sources and account tier. Separate public-web tasks from private-file tasks until equivalent inputs are supported. Record model/provider settings and repeat runs to capture variability.

Include market comparisons, academic evidence reviews, conflicting sources, time-sensitive questions and source-poor topics. Use independent reviewers with a written rubric.

| Metric | What to measure | Current comparison result |
| --- | --- | --- |
| Factual accuracy | Correct, incorrect and unsupported material claims. | Not measured across the three systems. |
| Citation support | Whether the cited page supports the adjacent claim. | Not measured. |
| Citation coverage | Share of material externally verifiable claims with usable support. | Not measured. |
| Coverage and freshness | Required questions answered; dates checked; important omissions. | Not measured. |
| Latency | Plan time, first useful finding, total report time; median and p95. | Not measured. |
| Reliability | Completion, partial success and failure under normal and disrupted conditions. | Not measured across the three systems. |
| Cost | Model/search charges, subscriptions, hosting and operating effort, tracked separately. | No comparable per-report figures established. |

For this application, costs include model tokens, search calls, infrastructure and operations. More parallel questions may reduce waiting time while increasing provider pressure and simultaneous spend. Longer reports and repeated searches can increase cost without improving evidence quality.

Existing backend, frontend unit and browser regression checks provide evidence about specific behavior. Browser tests use controlled API responses rather than live research providers. They do not establish real-world research accuracy, provider availability, performance under load or superiority over either vendor.

## 10. Recommended client description

> Gyanesh is an intelligent research companion with ordinary Chat and a configurable Deep Research workflow. Users can review and edit a plan, approve parallel investigation, add questions while research runs, inspect recorded activity and sources, and download completed Markdown reports. Its application and database can be deployed to the client's infrastructure, while research processing uses configured external providers. Quality, reliability and cost commitments will be based on evaluation against agreed acceptance criteria.



See [architecture.md](architecture.md) for technical sequence details and [README.md](README.md) for the automatic message-schema migration, manual repair SQL and deployment steps.

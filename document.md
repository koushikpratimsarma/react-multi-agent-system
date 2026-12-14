# Deep Research: Research Assistant vs ChatGPT vs Gemini

**Review date:** 13 December 2026

**Purpose:** Compare the current repository implementation with documented research capabilities in ChatGPT and Gemini, and identify the work needed for a client delivery.

**Evidence:** Local source review and official vendor documentation. No live, side-by-side research benchmark was performed.

## 1. Executive assessment

Research Assistant implements a substantial research workflow: it generates a structured plan, waits for approval, investigates questions concurrently, accepts additional questions during research, and streams a consolidated report with recorded activity and source links.

Its clearest value is control over the application: branding, orchestration, persistence, tools, and deployment can be adapted to a client's workflow. The reviewed implementation does not establish equivalent research accuracy, completeness, reliability, or performance to ChatGPT or Gemini.

The appropriate positioning is **a customizable research application with an implemented end-to-end workflow**. A production-readiness or quality-parity claim requires operational checks and measured evaluations.

## 2. What is being compared?

| Name | Meaning in this document |
| --- | --- |
| Research Assistant | This repository's React/FastAPI application and LangGraph research workflow. |
| ChatGPT Deep Research | The user-facing research experience documented for ChatGPT Work. "GPT" alone names a model family and is not the full research product. |
| Gemini Deep Research | The user-facing Deep Research feature in Gemini Apps. |
| Developer APIs | Separate services for embedding vendor capabilities into an application. Their controls are not automatically features of the consumer interfaces. |

Official ChatGPT documentation describes multi-source research using Deep research in Work, with relevant files or connected context and a reviewable report. Availability depends on the account and workspace. [OpenAI: web search and Deep research](https://learn.chatgpt.com/docs/web-search)

Gemini documents a research plan that can be edited before starting, followed by report generation. Its availability and quotas depend on the user's plan and account. [Google: Deep Research in Gemini Apps](https://support.google.com/gemini/answer/15719111?hl=en)

Vendor features below are documentation-based, not results of testing these products in a specific client account. "Not established" means the reviewed documentation did not resolve the detail; it does not mean the feature is absent.

## 3. Capability comparison

References in vendor cells link to the official source. Local capabilities are detailed in Sections 4-6.

| Capability | Research Assistant: current code | ChatGPT | Gemini Apps |
| --- | --- | --- | --- |
| Multi-source investigation | Tavily web search, arXiv, HTML and PDF URL readers. | Multi-source research and report review. [Source](https://learn.chatgpt.com/docs/web-search) | Google Search by default. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Plan review | Explicit approval; add or remove questions before starting. | Exact structured approval/edit controls not established by reviewed sources. | Edit plan before starting. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Additional direction | Add questions until synthesis starts; running questions are not rewritten. | Follow-up questions documented; exact mid-run controls not established. [Source](https://learn.chatgpt.com/docs/web-search) | Exact mid-run controls not established by reviewed source. |
| Parallel work | Configurable question concurrency; default four per run. | Internal scheduling not established. | Internal scheduling not established. |
| Uploaded/private information | No file-upload research flow or business-source connectors in the reviewed implementation. | Files and connected context supported. [Source](https://learn.chatgpt.com/docs/web-search) | Files, NotebookLM; connected Gmail/Drive. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Source transparency | Tool activity, queries, findings and deduplicated source links. | Report sources and recorded search activity. [Source](https://learn.chatgpt.com/docs/web-search) | Research report; source selection controls. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Claim verification | Citation instructions; no deterministic claim-to-source validation. | No accuracy guarantee established by reviewed sources. | No accuracy guarantee established by reviewed sources. |
| Report output | Streamed Markdown and clipboard copy. | Work broadly supports downloadable documents and PDFs; exact Deep Research export controls require account verification. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Docs export, Canvas sharing, copy. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Visual reports | No dedicated report chart/artifact pipeline in the reviewed flow. | Work broadly supports visual and interactive outputs; not a promise for every research report. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Ultra visual reports include charts and simulations. [Source](https://blog.google/products-and-platforms/products/gemini/visual-reports/) |
| Background use | Can switch conversations while the page stays open; restart/refresh recovery is not guaranteed. | Cloud Work can continue after closing the desktop app; verify the selected research surface. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Can leave chat and receive completion notification. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Deployment control | Application and database can run on client infrastructure; external APIs still process research data. | Managed product; reviewed docs also describe local/cloud Work options. [Source](https://learn.chatgpt.com/docs/use-chatgpt) | Managed application. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Research limits | Explicit question cap; no complete per-user cost/budget system established. | Account/workspace availability varies. [Source](https://learn.chatgpt.com/docs/web-search) | Daily and concurrent request limits vary. [Source](https://support.google.com/gemini/answer/15719111?hl=en) |
| Proven quality/speed advantage | Not measured. | Not measured in this review. | Not measured in this review. |

Gemini's current help page notes that visual reports are unavailable when Workspace sources are included. Do not promise every source/visual combination. [Google: report restrictions](https://support.google.com/gemini/answer/15719111?hl=en)

## 4. How Research Assistant works

```mermaid
flowchart TD
    A[User selects Deep Research] --> B[Generate structured plan]
    B --> C[User reviews questions]
    C -->|Reject| X[End without research]
    C -->|Approve| D[Research questions concurrently]
    Q[Additional user questions] --> R[(PostgreSQL coordination)]
    R --> D
    D --> T[Search and read sources]
    T --> F[Question findings or explicit failures]
    F --> G[Close question intake]
    G --> H[Stream synthesized report]
    H --> I[(Save report, activity and sources)]
```

### Planning and approval

The planner uses the configured language model to generate a topic, objective, and questions. The prompt asks for 3-8 questions, while the schema accepts 3-20. The workflow pauses at a LangGraph interrupt for approval. The interface lets the user add and remove questions before starting.

The service places a **30-second timeout around the initial planning stream and plan-state retrieval**. Setup work outside that block and subsequent research are not covered. This is a planning timeout, not a 30-second report promise. Planning failures emit error events so the UI can stop the running indicator.

Selecting Deep Research sends the prompt to planning, including casual prompts. There is no hardcoded small-talk bypass in this path. Ordinary Chat follows the separate supervisor path.

### Question execution

Approved questions run under an asynchronous semaphore. Each question uses the research agent and gets a separate thread identifier per attempt. The agent can search, read retrieved material, and return findings.

Transient failures can receive one automatic retry. Permanent failures remain visible. If some questions succeed, synthesis can proceed with an explicit research-gaps notice. If all questions fail, the run raises an error instead of producing a normal complete report.

### Adding questions during research

Additional questions are stored in PostgreSQL. Row locking coordinates admissions and numbering; the workflow claims questions while research remains active. When no tasks or queued additions remain, intake closes and the run moves to synthesis.

This supports adding work during execution. It does not let the user rewrite an already running question or alter the synthesis after intake closes. A manual retry is submitted as another question and uses another slot.

### Report and activity

Synthesis combines the collected findings and streams report text. It does not perform another retrieval pass in the synthesis node. Successful reports, activity and sources are saved for later conversation display.

The activity interface presents recorded actions, tool calls, findings and sources. These are observable execution details, not an explanation of private model reasoning. A source count measures retrieved links; it does not prove that each page was read or that each claim is supported.

## 5. Current settings and boundaries

| Item | Current behavior | Practical meaning |
| --- | --- | --- |
| Generated plan | Prompt requests 3-8 questions; schema accepts 3-20. | Prompt guidance and validation are different limits. |
| Total question count | Maximum 20, including added questions. | Added retries submitted as questions consume capacity. |
| Concurrency | Default 4; environment setting clamped to 1-20. | Per-run concurrency, not a global service capacity limit. |
| Automatic retry | At most two attempts per question for retryable failures. | Does not guarantee eventual success. |
| Queue intake checks | Approximately every 0.5 seconds while tasks run. | Adds polling and database activity. |
| Planning timeout | 30 seconds for the scoped planning operations. | No whole-report deadline is established by this setting. |
| Web search | Up to 5 results per Tavily call. | Multiple calls and duplicate sources remain possible. |
| HTML reading | Static HTML extraction, capped at 20,000 characters. | No full JavaScript browser workflow demonstrated. |
| PDF reading | Remote PDF text extraction, capped at 40,000 characters. | No implemented OCR pipeline for scanned documents. |
| Workflow persistence | PostgreSQL outer graph checkpoints. | Supports saved workflow state and approval resumption. |
| Agent persistence | In-memory inner agent checkpointer. | Question execution state is not fully durable across restarts. |
| Todo middleware | Imported but not attached explicitly; prior inspected runtime exposed no todo tool/state. | The application question workflow is currently the visible task tracker. Recheck if dependencies change. |
| Tool-call limits | Explicit limit middleware is commented out for this research agent. | Concurrency limits alone do not bound research cost. |

The default provider configuration selects NVIDIA through an OpenAI-compatible endpoint; an OpenAI provider branch also exists. These are model integrations, not integrations with the ChatGPT or Gemini Deep Research products. Changing the model can change output quality, tool use, latency and cost, so it requires evaluation. See [config.py](config.py).

## 6. Implementation map by file and function

| File | Main functions/components | Responsibility |
| --- | --- | --- |
| [planner.py](agents/deep_research/planner.py) | ResearchPlan, clean_questions(), generate_research_plan() | Validates structured plans, normalizes numbering, requests a plan from the model. |
| [workflow.py](agents/deep_research/workflow.py) | planning_node(), approval_node(), route_after_approval() | Generates the plan, pauses for a decision, routes approval or rejection. |
| [workflow.py](agents/deep_research/workflow.py) | research_execution_node(), describe_research_error(), emit_tool_events() | Schedules questions, classifies failures, retries eligible errors and forwards activity. |
| [workflow.py](agents/deep_research/workflow.py) | synthesis_node(), create_deep_research_workflow() | Produces the report and constructs the outer graph. |
| [run_queue.py](agents/deep_research/run_queue.py) | start_run(), add_question(), take_questions(), finish_run() | Records run phase, admits additions under a lock, claims pending questions and closes intake. |
| [agent.py](agents/deep_research/agent.py) | deep_research_agent, ask_deep_research_agent(), create_deep_research_agent() | Configures the tool-using agent; also exposes a supervisor wrapper. The factory returns the shared agent. |
| [service/chat.py](api/service/chat.py) | prepare_chat_context(), create_chat_stream(), encode_stream_event() | Prepares conversation context, selects the stream path, bounds planning time and formats SSE events. |
| [router/chat.py](api/router/chat.py) | chat_stream(), approve_deep_research(), steer_deep_research() | Authenticates requests, checks ownership, starts/resumes research and accepts additions. |
| [useChat.js](frontend/src/hooks/useChat.js) | useChat() | Consumes stream events and maintains conversation, plan, progress and report state. |
| [ResearchPlanCard.jsx](frontend/src/components/chat/ResearchPlanCard.jsx) | ResearchPlanCard | Plan approval, question additions/removals, progress and retry controls. |
| [ActivityTrace.jsx](frontend/src/components/agents/ActivityTrace.jsx), [activityModel.js](frontend/src/components/agents/activityModel.js) | ActivityTrace, buildSteps(), getSources(), getRunDuration() | Builds readable activity, source and duration views from recorded events. |

The supervisor's tool wrapper and the dedicated approved-plan workflow are separate entry paths. They should not be assumed to have identical approval behavior.

## 7. Developer APIs are a separate comparison

| Integration | Documented role | Relationship to this repository |
| --- | --- | --- |
| OpenAI Responses API with web search | Hosted search, sourced citations, search controls and longer reasoning workflows; background mode for long requests. [Official guide](https://developers.openai.com/api/docs/guides/tools-web-search?api-mode=responses) | Not the current research orchestration. An OpenAI-compatible chat endpoint does not automatically provide these tools. |
| Gemini Deep Research API | Preview agent through the Interactions API; asynchronous background execution, streaming/polling, documents and MCP tools. [Official guide](https://aistudio.google.com/docs/deep-research) | Not integrated in the reviewed code. It would be an alternative backend requiring integration and evaluation. |
| Current custom workflow | The application owns planning, approval, question scheduling, retrieval and synthesis. | Allows workflow customization while leaving implementation and operation with the project team. |

Google separately describes Deep Research and Deep Research Max for developer workflows with different latency/comprehensiveness goals. That announcement does not prove which configuration powers a given Gemini Apps session or how this application compares. [Google developer announcement](https://blog.google/innovation-and-ai/models-and-research/gemini-models/next-Generation-gemini-deep-research/)

## 8. Work to complete before making client commitments

These are findings and proposed acceptance criteria, not changes made by this document.

| Priority | Area | Current gap | Suggested acceptance criterion |
| --- | --- | --- | --- |
| P0 | Deployment routing | Nginx has slash-specific proxy paths, including /conversations/, while clients can request /conversations. | Verify all deployed API paths return API responses, including slash variants, and exercise SSE end to end. |
| P0 | Restart recovery | Run coordination is persistent, but active tasks run in the API process; claimed work has no demonstrated lease/requeue recovery. | Restart a worker mid-run and resume or fail every question explicitly without losing or duplicating the report. |
| P0 | Evidence quality | Citations are requested from the model; support for individual claims is not checked mechanically. | Evaluate sampled claim/source pairs and display unsupported or missing evidence clearly. |
| P0 | Resource control | No complete per-user budget, global admission control or whole-run budget is established. | Enforce agreed time, usage and spend limits under concurrent load. |
| P0 | Security review | Authentication and ownership checks exist; a full review of URL fetching, tool execution, secrets and isolation is not established. | Test tenant isolation, restrict unsafe network access, and review the actual installed agent tool set. |
| P1 | Research inputs | No implemented client file-upload, OCR or business-connector research flow. | Add the specific client sources, with access controls and provenance. |
| P1 | Delivery formats | Markdown/copy only in the reviewed report UI. | Produce the client's required downloadable report with preserved citations. |
| P1 | Monitoring | No measured service-level objectives or complete usage accounting established. | Track run outcomes, provider errors, latency percentiles and cost per completed report. |
| P1 | Session recovery | Reload/reconnect is not a demonstrated continuation mechanism. | Restore progress after refresh and show a reliable terminal status after disconnection. |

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

Existing service and activity regression checks provide evidence about specific behavior. They do not establish real-world research accuracy, provider availability, performance under load or superiority over either vendor.

## 10. Recommended client description

> Research Assistant provides a configurable research workflow with plan approval, parallel question investigation, live execution activity, source links and streamed reports. Its application and database can be deployed to the client's infrastructure, while research processing uses configured external providers. The system can be adapted to a defined business workflow; quality, reliability and cost commitments will be based on evaluation against agreed acceptance criteria.

This description matches the reviewed implementation without claiming benchmark results or feature parity that has not been established.

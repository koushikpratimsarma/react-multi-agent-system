# Gyanesh - Multi-Agent Research System

A research application with a React frontend, a FastAPI backend, specialized AI agents, and PostgreSQL persistence. Users can ask ordinary questions or select Deep Research to review a plan before the system investigates and writes a report.

## Features

- **Chat:** a supervisor answers directly or delegates to web, news, research, or deep-research agents.
- **Deep Research:** generate a plan, edit its questions, approve or decline it, investigate questions concurrently, and stream a consolidated report.
- **Live steering:** add questions during investigation, before synthesis starts.
- **Evidence:** display retrieved sources, tool activity, intermediate findings, and research failures.
- **Accounts and history:** register, log in, and reopen conversations stored in PostgreSQL.
- **Streaming:** authenticated HTTP POST requests return server-sent events (SSE).
- **Reports:** copy responses or download completed research reports as Markdown.

check [architecture.md](architecture.md) for the complete technical workflow.

## How a request works

1. The user registers or logs in through the React interface.
2. The browser stores the returned JWT and sends it in the Authorization header.
3. A query is posted to `/chat/stream` with `mode="chat"` or `mode="deep_research"`.
4. Chat uses the supervisor and its specialist tools.
5. Deep Research decides whether to reply conversationally or generate a structured plan. Real plans pause at a persistent LangGraph approval interrupt.
6. Approval resumes the workflow; independent questions are investigated concurrently.
7. Additional questions can join the active run until synthesis starts.
8. Findings are synthesized into a final report, streamed to the browser, and saved with activity and sources.

The default question concurrency is four, configurable through `RESEARCH_CONCURRENCY`. Plans accept 3-20 questions; steering shares the 20-question ceiling.

## Requirements

- Python **3.13 or later** and `uv`.
- Node.js and npm; the Docker build uses Node **22**.
- PostgreSQL; Docker Compose uses PostgreSQL **16**.
- A model-provider key: NVIDIA by default, or OpenAI when explicitly selected.
- Tavily and Exa API keys. Both are currently required by configuration validation.
- Docker with Compose if using the container setup.

## Local setup

### 1. Configure the backend

For first-time setup, copy [.env.example](.env.example) to `.env`. Keep existing environment values if the file already exists.

```powershell
Copy-Item .env.example .env
```

Set these values in `.env`:

```dotenv
MODEL_PROVIDER=nvidia
NVIDIA_API_KEY=your_nvidia_key
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
NVIDIA_MODEL=nvidia/nemotron-3.5-lightning-30b-a3b

TAVILY_API_KEY=your_tavily_key
EXA_API_KEY=your_exa_key

POSTGRES_URI=postgresql://postgres:your_password@localhost:5432/agents

JWT_SECRET=replace_with_a_long_random_value
ACCESS_TOKEN_EXPIRE_MINUTES=1440
RESEARCH_CONCURRENCY=4
```

Generate a JWT signing secret with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

To select OpenAI locally, set `MODEL_PROVIDER=openai` and supply `OPENAI_API_KEY`. The current OpenAI configuration uses `gpt-4.1-mini`. NVIDIA is the default when `MODEL_PROVIDER` is omitted.

Create the PostgreSQL database named in your connection string before starting the API. `DATABASE_URL` is a fallback when `POSTGRES_URI` is unset.

### 2. Install dependencies

From the repository root:

```powershell
uv sync
```

From the frontend directory:

```powershell
cd frontend
npm ci
```

### 3. Configure the frontend API address

Create `frontend/.env.local` with:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

This is required when Vite and FastAPI run on separate origins.

### 4. Start the API

From the repository root:

```powershell
uv run uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
```

- Health: `http://127.0.0.1:8000/health`
- API documentation: `http://127.0.0.1:8000/docs`

FastAPI serves the API in this checkout. Starting it alone does not serve the React interface.

### 5. Check the database schema

Startup calls `init_db()` to create application tables, and research requests set up LangGraph checkpoint tables.

### 6. Start the frontend

In a separate terminal:

```powershell
cd frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173`, create an account or sign in, and select Chat or Deep Research.

## Authentication

Registration and login return a JWT. The React interface checks an existing token through `/api/auth/me` before showing authenticated content.

The login screen is rendered by the frontend when no valid session exists. It is not implemented as a FastAPI redirect from `/` to `/login`.

## Docker Compose

The current Compose setup runs:

| Service | Responsibility |
| --- | --- |
| `postgres` | PostgreSQL database and persistent volume |
| `app` | FastAPI on internal port 8000 |
| `nginx` | React static files, API proxy, and SSE delivery |

### Build the frontend on the host first

Nginx mounts `./frontend/dist` from the host. The Dockerfile's separate frontend build stage does not populate that host directory.

Before building, set VITE_API_BASE_URL to an empty value in the frontend environment files (including the .env.local file used for local development), so requests use the Nginx origin. Also clear any shell override for that variable.

Then build the host assets:

```powershell
cd frontend
npm ci
npm run build
cd ..
```

Restart the development server with its local API address again when returning to separate-origin development.

### Configure and start containers

Set these additional values in the root `.env`:

```dotenv
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your_database_password
POSTGRES_DB=agents
NGINX_PORT=8080
```

Also supply Tavily, Exa, JWT, and the selected model-provider key. Compose passes `MODEL_PROVIDER`, NVIDIA settings, `OPENAI_API_KEY`, and `RESEARCH_CONCURRENCY` to the app. NVIDIA is the default; set `MODEL_PROVIDER=openai` to use OpenAI.

```powershell
docker compose up -d --build
docker compose ps
docker compose logs -f app
```
To stop containers:

```powershell
docker compose down
```

## API reference

| Endpoint | Purpose |
| --- | --- |
| `POST /api/auth/register` | Create an account |
| `POST /api/auth/login` | Log in using URL-encoded credentials |
| `GET /api/auth/me` | Validate the token and return the user |
| `POST /chat/stream` | Stream Chat output or generate a research plan |
| `POST /deep-research/approve` | Approve/decline a plan and stream the resumed workflow |
| `POST /deep-research/steer` | Queue another question for an active research run |
| `POST /deep-research/cancel` | Request and confirm cancellation of active research |
| `GET /conversations` | List owned conversations |
| `GET /conversations/{thread_id}` | Load owned conversation history |
| `DELETE /conversations/{thread_id}` | Delete an owned conversation |
| `POST /chat` | Non-streaming supervisor response |
| `GET /health` | Process health |

The health check does not verify database schema or external provider access. The non-streaming `/chat` service currently uses the supervisor regardless of the request's mode; use the streaming research endpoints for human approval.

Example research request:

```http
POST /chat/stream
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "message": "Compare implementation approaches and limitations of self-evolving agents.",
  "thread_id": null,
  "mode": "deep_research"
}
```

Use the returned conversation `thread_id` for approval. Steering also needs the execution `run_id` from `deep_research_started`; it is different from the conversation ID.

## Project layout

```text
api/                    FastAPI routes, request schemas, chat service
auth/                   Registration, password hashing, JWT validation
agents/                 Supervisor and specialist agents
agents/deep_research/   Planning, approval graph, execution, synthesis, steering queue
tools/                  Tavily, Exa, arXiv, HTML and PDF readers
db/                     PostgreSQL schema initialization and queries
frontend/src/           React interface, hooks, components and API helpers
nginx/                  Static hosting and reverse-proxy configuration
tests/                  Additional local regression tests, when included
main.py                 Separate command-line entry point
```

The CLI is separate from the browser workflow and needs validation against current agent signatures before use. It does not provide the web application's human approval and steering interface.


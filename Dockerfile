
# -----------------------------
# Stage 1: Build React frontend
# -----------------------------
FROM node:22-alpine AS frontend-builder

WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./

RUN npm ci

COPY frontend/ ./

# Production API requests use the same origin through Nginx.
ENV VITE_API_BASE_URL=""

RUN npm run build


# -----------------------------
# Stage 2: Python backend
# -----------------------------
FROM python:3.13-slim AS backend

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

COPY pyproject.toml uv.lock ./

RUN uv sync --frozen

COPY . .

EXPOSE 8000

# Run the installed server without syncing dependencies during deployment.
# Render supplies PORT; Docker Compose keeps the existing 8000 default.
CMD ["sh", "-c", "exec /app/.venv/bin/python -m uvicorn api.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --proxy-headers --forwarded-allow-ips=*"]

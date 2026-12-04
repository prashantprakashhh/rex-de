# Single-container image (API + built console) for hosts such as Render.
# Local development keeps using docker-compose.yml (separate backend and nginx frontend).
FROM node:24-alpine AS console
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    REX_STATIC_DIR=/srv/rex-de/static REX_AUDIT_KEY=/var/lib/rex-de/signing.key
WORKDIR /srv/rex-de/backend
COPY backend/requirements.lock ./requirements.lock
RUN python -m pip install --no-cache-dir -r requirements.lock \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/rex-de

COPY backend/app ./app
COPY ontologies ../ontologies
COPY --from=console /ui/dist ../static
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
    CMD python -c "import os; from urllib.request import urlopen; urlopen(f'http://127.0.0.1:{os.getenv(\"PORT\", \"8000\")}/api/health', timeout=2).close()"
# Hosts like Render inject PORT; exec keeps uvicorn as PID 1 so it receives SIGTERM.
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --no-server-header"]

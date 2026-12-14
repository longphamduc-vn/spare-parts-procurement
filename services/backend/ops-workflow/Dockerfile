FROM python:3.12-slim AS builder

# Build context: the repository root (docker-compose.yml), for packages/ems-auth.
WORKDIR /build
COPY packages/ems-auth/ ./ems-auth/
COPY services/backend/ops-workflow/pyproject.toml services/backend/ops-workflow/README.md ./ops-workflow/
COPY services/backend/ops-workflow/src/ ./ops-workflow/src/
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --prefix=/install ./ems-auth "./ops-workflow[edms]"

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    OPSFLOW_DATABASE_URL=sqlite+aiosqlite:////app/data/opsflow.db \
    OPSFLOW_LOG_DIR=/app/data/logs \
    OPSFLOW_WORKFLOWS_DIR=/app/workflows

WORKDIR /app
RUN useradd -m -u 1000 appuser && mkdir -p /app/data/logs && chown -R appuser:appuser /app/data

COPY --from=builder /install /usr/local
COPY services/backend/ops-workflow/workflows/ /app/workflows/
COPY services/backend/ops-workflow/schemas/ /app/schemas/
COPY services/backend/ops-workflow/openapi/ /app/openapi/

USER appuser
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/ready')"

ENTRYPOINT ["opsflow"]
CMD ["api", "--host", "0.0.0.0", "--port", "8000"]

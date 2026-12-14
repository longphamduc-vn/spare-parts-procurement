FROM python:3.12-slim AS builder

# Build context: the repository root (docker-compose.yml), for packages/ems-auth.
WORKDIR /build
COPY packages/ems-auth/ ./ems-auth/
COPY services/backend/procurement-api/pyproject.toml services/backend/procurement-api/README.md ./procurement-api/
COPY services/backend/procurement-api/src/ ./procurement-api/src/
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --prefix=/install ./ems-auth ./procurement-api

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PROCUREMENT_API_DATABASE_URL=sqlite+aiosqlite:////app/data/procurement.db

WORKDIR /app
RUN useradd -m -u 1000 appuser && mkdir -p /app/data /app/logs && chown -R appuser:appuser /app/data /app/logs

COPY --from=builder /install /usr/local

USER appuser
EXPOSE 8100

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8100/ready')"

ENTRYPOINT ["procurement-api"]
# `serve` applies pending migrations before starting.
CMD ["serve", "--host", "0.0.0.0", "--port", "8100"]
 
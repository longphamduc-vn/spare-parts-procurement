FROM python:3.12-slim AS builder

WORKDIR /build
COPY pyproject.toml README.md ./
COPY src/ ./src/
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --prefix=/install .

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    EMS_SIM_HOST=0.0.0.0 \
    EMS_SIM_PORT=9000 \
    EMS_SIM_CATALOG_DIR=/app/catalog \
    EMS_SIM_DATABASE_URL=sqlite+aiosqlite:////app/data/ems_simulation.db

WORKDIR /app
RUN useradd -m -u 1000 appuser && mkdir -p /app/data && chown appuser:appuser /app/data

COPY --from=builder /install /usr/local
COPY catalog/ /app/catalog/

USER appuser
EXPOSE 9000

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:9000/health')"

CMD ["sh", "-c", "ems-sim start --host ${EMS_SIM_HOST} --port ${EMS_SIM_PORT}"]

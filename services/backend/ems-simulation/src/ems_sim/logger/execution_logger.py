"""Execution audit logger for traceability and compatibility testing."""

import json
import logging
import uuid
from collections import deque
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.models.entities import ApiExecutionLog

logger = logging.getLogger(__name__)


@dataclass
class ExecutionEntry:
    """One handled call, as the log keeps it."""

    api_id: str | None
    method: str
    path: str
    status_code: int
    duration_ms: float
    request_time: datetime
    response_time: datetime
    execution_result: str
    error_message: str | None = None
    scenario_id: str | None = None
    fixture_id: str | None = None
    request_payload: dict[str, Any] | None = None
    response_payload: dict[str, Any] | None = None


class ExecutionLogger:
    """Records every request, execution timing, scenario match, and response."""

    def __init__(self, max_memory_records: int = 200) -> None:
        self._memory_logs: deque[dict[str, Any]] = deque(maxlen=max_memory_records)
        # Per API since start: calls, failed calls, last call time and result.
        self.stats: dict[str, dict[str, Any]] = {}

    async def log(self, entry: ExecutionEntry, repo: SimulationRepository | None = None) -> str:
        """Keep ``entry`` in memory and the per-API stats, and in the database when ``repo`` is given."""
        exec_id = str(uuid.uuid4())
        req_str = (
            json.dumps(entry.request_payload, ensure_ascii=False)
            if (settings.record_payloads and entry.request_payload)
            else None
        )
        res_str = (
            json.dumps(entry.response_payload, ensure_ascii=False)
            if (settings.record_payloads and entry.response_payload)
            else None
        )

        record = {
            "id": exec_id,
            "api_id": entry.api_id,
            "method": entry.method,
            "path": entry.path,
            "status_code": entry.status_code,
            "duration_ms": round(entry.duration_ms, 2),
            "request_timestamp": entry.request_time.isoformat(),
            "response_timestamp": entry.response_time.isoformat(),
            "execution_result": entry.execution_result,
            "error_message": entry.error_message,
            "scenario_id": entry.scenario_id,
            "fixture_id": entry.fixture_id,
            "request_payload": req_str,
            "response_payload": res_str,
        }
        self._memory_logs.appendleft(record)
        if entry.api_id:
            st = self.stats.setdefault(entry.api_id, {"calls": 0, "failed": 0, "last_at": None, "last_result": None})
            st["calls"] += 1
            st["failed"] += entry.execution_result != "SUCCESS"
            st["last_at"] = record["request_timestamp"]
            st["last_result"] = entry.execution_result

        # Persist to database if repository provided
        if repo:
            try:
                db_entry = ApiExecutionLog(
                    id=exec_id,
                    api_id=entry.api_id,
                    method=entry.method,
                    path=entry.path,
                    status_code=entry.status_code,
                    duration_ms=entry.duration_ms,
                    request_timestamp=entry.request_time,
                    response_timestamp=entry.response_time,
                    execution_result=entry.execution_result,
                    error_message=entry.error_message,
                    scenario_id=entry.scenario_id,
                    fixture_id=entry.fixture_id,
                    request_payload=req_str,
                    response_payload=res_str,
                )
                await repo.log_execution(db_entry)
            except Exception as e:
                logger.warning(f"Failed to persist execution log to database: {e}")

        return exec_id

    def get_recent_logs(self, limit: int = 50) -> list[dict[str, Any]]:
        return list(self._memory_logs)[:limit]

"""Universal router for Nexacro endpoints supporting XML and JSON."""

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from ems_sim.builder.response_builder import NexacroResponseBuilder
from ems_sim.config import settings
from ems_sim.database.repository import SimulationRepository
from ems_sim.logger.execution_logger import ExecutionEntry
from ems_sim.models.protocol import Dataset, NexacroRequest, NexacroResponse
from ems_sim.parser.request_parser import NexacroParser
from ems_sim.server.faults import fault_for
from ems_sim.validator.request_validator import RequestValidator

logger = logging.getLogger(__name__)

nexacro_router = APIRouter()

XML_MEDIA = "application/xml; charset=utf-8"


@dataclass
class _Call:
    """One incoming call: what every log line and reply of it needs."""

    request: Request
    method: str
    path: str
    raw_body: bytes
    body_text: str
    content_type: str
    respond_xml: bool
    started: float
    request_time: datetime

    @classmethod
    async def read(cls, full_path: str, request: Request) -> "_Call":
        started, request_time = time.perf_counter(), datetime.now(UTC)
        accept = request.headers.get("accept", "").lower()
        content_type = request.headers.get("content-type", "").lower()
        raw_body = await request.body()
        body_text = raw_body.decode("utf-8", errors="replace").strip() if raw_body else ""
        # XML is the Nexacro default unless the client strictly asks for JSON.
        is_explicit_json = "application/json" in accept and "xml" not in accept
        respond_xml = not is_explicit_json or "xml" in content_type or body_text.startswith("<?xml")
        return cls(
            request=request,
            method=request.method.upper(),
            path="/" + full_path.lstrip("/"),
            raw_body=raw_body,
            body_text=body_text,
            content_type=content_type,
            respond_xml=respond_xml,
            started=started,
            request_time=request_time,
        )

    async def log(
        self, api_id: str | None, status_code: int, result: str,
        repo: SimulationRepository | None = None, **fields: Any,
    ) -> None:
        entry = ExecutionEntry(
            api_id=api_id,
            method=self.method,
            path=self.path,
            status_code=status_code,
            duration_ms=(time.perf_counter() - self.started) * 1000,
            request_time=self.request_time,
            response_time=datetime.now(UTC),
            execution_result=result,
            **fields,
        )
        await self.request.app.state.execution_logger.log(entry, repo)

    def reply(
        self, resp: NexacroResponse, status_code: int, wire: dict[str, Any] | None = None
    ) -> Response:
        """The response in the wire format the client asked for."""
        if self.respond_xml:
            return Response(
                content=NexacroResponseBuilder.serialize_xml(resp),
                status_code=status_code,
                media_type=XML_MEDIA,
            )
        return JSONResponse(
            status_code=status_code, content=wire or NexacroResponseBuilder.build_dict(resp)
        )

    def payload_for_log(self) -> dict[str, Any]:
        if self.raw_body and not self.body_text.startswith("<"):
            try:
                return json.loads(self.raw_body)
            except ValueError:
                pass  # neither JSON nor XML: logged as text like an XML body
        return {"xml": self.body_text[:500]}


@nexacro_router.api_route("/{full_path:path}", methods=["GET", "POST", "PUT", "DELETE"])
async def dispatch_nexacro_request(full_path: str, request: Request) -> Response:
    """Universal dispatcher for all registered Nexacro API endpoints."""
    call = await _Call.read(full_path, request)
    builtin = _builtin_response(call.path, request)
    if builtin is not None:
        return builtin

    # 1. Resolve registered endpoint
    api_def = request.app.state.api_registry.resolve(call.method, call.path)
    if not api_def:
        logger.warning(f"Unregistered API endpoint called: {call.method} {call.path}")
        await call.log(
            None, 404, "NOT_FOUND",
            error_message=f"Endpoint '{call.path}' not registered in API catalog",
        )
        message = f"API endpoint {call.path} not registered"
        return call.reply(NexacroResponse.error(message, error_code="-404"), 404)
    if not api_def.enabled:
        return call.reply(
            NexacroResponse.error(f"API {api_def.id} is currently disabled", error_code="-503"), 503
        )

    # 1.5. Fault set by hand on the demo page (/ui)
    fault = fault_for(api_def.id)
    if fault is not None:
        if fault.delay_ms:
            await asyncio.sleep(fault.delay_ms / 1000)
        if fault.mode != "delay":
            return await _fault_reply(call, api_def, fault)

    # 2. Parse and validate the request payload (XML or JSON)
    nexacro_req, rejection = _parse_and_validate(call, api_def)
    if rejection is not None:
        result, log_error, message = rejection
        await call.log(
            api_def.id, 400, result,
            error_message=log_error,
            request_payload=call.payload_for_log(),
        )
        return call.reply(NexacroResponse.error(message, error_code="-400"), 400)

    # 3. Execute via Simulation Engine
    return await _execute(call, api_def, nexacro_req)


def _builtin_response(path: str, request: Request) -> Response | None:
    """Answers of the simulated login and EDMS SSO pages, which are not in the API catalog."""
    if path in ("/login.do", "/login"):
        sim_session_id = "SIM_SESS_EMS_12345"
        login_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<Root xmlns="http://www.nexacroplatform.com/platform/dataset">\n'
            '    <Parameters>\n'
            '        <Parameter id="ErrorCode" type="string">0</Parameter>\n'
            '        <Parameter id="errorCode" type="string">0</Parameter>\n'
            '        <Parameter id="ErrorMsg" type="string">LOGIN SUCCESS</Parameter>\n'
            f'        <Parameter id="SESSION_ID" type="string">{sim_session_id}</Parameter>\n'
            '    </Parameters>\n'
            '</Root>'
        )
        resp = Response(content=login_xml, media_type=XML_MEDIA)
        resp.set_cookie("JSESSIONID", sim_session_id)
        return resp

    # EDMS SSO simulation endpoints (Data.xlsb sheet 4)
    if path == "/edms/main":
        content = (
            "<html><head><title>EDMS Main Content</title></head>"
            "<body><h1>ACME Enterprise Document Management System (EDMS)</h1>"
            "<p>Session status: OK</p></body></html>"
        )
        return Response(content=content, media_type="text/html; charset=utf-8")

    if path == "/sso/exchange":
        token_param = request.query_params.get("token", "SIM_SSO_TOKEN_12345")
        sim_edms_cookie = f"EDMS_SSO_{token_param[:16] if token_param else 'VALID'}"
        resp = Response(
            content=json.dumps(
                {"status": "SUCCESS", "message": "EDMS SSO Cookie Exchanged", "token": token_param}
            ),
            media_type="application/json",
        )
        resp.set_cookie("EDMSSESSIONID", sim_edms_cookie, httponly=True)
        return resp

    if path == "/api/v1/auth/edms/status":
        return JSONResponse({
            "service": "ems-simulation",
            "edms_sso_configured": True,
            "edms_host": "http://edms.example.corp:8080",
            "sso_host": "http://im.example.corp:8088",
            "ws_agent_url": "ws://127.0.0.1:28083/"
        })
    return None


async def _fault_reply(call: _Call, api_def: Any, fault: Any) -> Response:
    """The answer of an API put in a fault mode (empty, down, error) on the demo page."""
    status_code = 503 if fault.mode == "down" else 200
    if fault.mode == "empty":
        schemas = call.request.app.state.dataset_registry
        resp = NexacroResponse.success(
            datasets={
                ds.name: Dataset.empty(s.column_names if (s := schemas.get(ds.schema_id)) else [])
                for ds in api_def.response.datasets
            }
        )
    elif fault.mode == "down":
        resp = NexacroResponse.error("EMS unavailable (simulated)", error_code="-503")
    else:
        resp = NexacroResponse.error(fault.message)
    wire = NexacroResponseBuilder.build_dict(resp)
    await call.log(
        api_def.id, status_code, f"FAULT_{fault.mode.upper()}",
        error_message=None if fault.mode == "empty" else resp.params.get("errorMsg"),
        request_payload={"body": call.body_text[:2000]},
        response_payload=wire,
    )
    return call.reply(resp, status_code, wire)


def _parse_and_validate(
    call: _Call, api_def: Any
) -> tuple[NexacroRequest, tuple[str, str, str] | None]:
    """The parsed request, and (result, logged error, reply message) when it is refused."""
    try:
        nexacro_req = NexacroParser.parse_payload(call.raw_body, content_type=call.content_type)
    except Exception as e:
        logger.warning(f"Failed to parse request payload: {e}")
        if call.body_text:
            msg = f"Malformed request payload: {e}"
            return NexacroRequest(), ("MALFORMED_REQUEST", msg, msg)
        nexacro_req = NexacroRequest()

    # Strict request structure and dataset validation
    if settings.strict_request_validation and not nexacro_req.get_param("_scenario"):
        validation_error = RequestValidator.validate(
            api_def=api_def,
            request=nexacro_req,
            dataset_registry=getattr(call.request.app.state, "dataset_registry", None),
        )
        if validation_error:
            logger.warning(f"Request validation failed on {api_def.id}: {validation_error}")
            message = f"Request validation error: {validation_error}"
            return nexacro_req, ("VALIDATION_FAILED", validation_error, message)
    return nexacro_req, None


async def _execute(call: _Call, api_def: Any, nexacro_req: NexacroRequest) -> Response:
    scenario_id = None
    fixture_id = None
    status_code = 200
    state = call.request.app.state
    async with state.session_factory() as session:
        repo = SimulationRepository(session)
        try:
            nexacro_resp, scenario_id, fixture_id = await state.simulation_engine.execute(
                api_def=api_def,
                request=nexacro_req,
                repo=repo,
            )
            exec_result = "SUCCESS"
            err_msg = None
        except Exception as e:
            logger.error(f"Execution error on {api_def.id}: {e}", exc_info=True)
            nexacro_resp = NexacroResponse.error(f"Simulation engine error: {e}")
            exec_result = "ERROR"
            err_msg = str(e)
            status_code = 500

        wire = NexacroResponseBuilder.build_dict(nexacro_resp)
        await call.log(
            api_def.id, status_code, exec_result,
            repo=repo,
            error_message=err_msg,
            scenario_id=scenario_id,
            fixture_id=fixture_id,
            request_payload=call.payload_for_log(),
            response_payload=wire,
        )
    return call.reply(nexacro_resp, status_code, wire)

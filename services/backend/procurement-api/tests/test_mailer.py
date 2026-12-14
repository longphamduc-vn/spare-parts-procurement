import asyncio
import json

import httpx
import pytest

from procurement_api.errors import AppError
from procurement_api.mailer import OpsflowMail


def run(handler, body):  # noqa: ANN001
    mailer = OpsflowMail("http://engine", "k", transport=httpx.MockTransport(handler))
    return asyncio.run(mailer.send(body))


BODY = {"to": [{"email": "buyer@example.corp", "name": "Buyer"}], "cc": [], "subject": "S", "text": "T"}


def test_forwards_the_mail_to_ops_workflow() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"], seen["key"], seen["body"] = request.url.path, request.headers["X-API-Key"], json.loads(request.content)
        return httpx.Response(200, json={"sent": True, "to": ["buyer@example.corp"], "cc": []})

    assert run(handler, BODY)["sent"] is True
    assert seen == {"path": "/api/v1/mail/send", "key": "k", "body": BODY}


def test_webmail_error_comes_back_with_its_code() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, headers={"content-type": "application/problem+json"},
                              json={"code": "MAIL_NOT_CONFIGURED", "detail": "MAIL_BASE_URL ... must be set"})

    with pytest.raises(AppError) as err:
        run(handler, BODY)
    assert err.value.code == "MAIL_NOT_CONFIGURED" and err.value.status_code == 503


def test_key_without_the_scope() -> None:
    with pytest.raises(AppError) as err:
        run(lambda r: httpx.Response(403), BODY)
    assert err.value.code == "OPSFLOW_FORBIDDEN"

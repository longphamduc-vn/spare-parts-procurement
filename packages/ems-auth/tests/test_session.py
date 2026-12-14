import threading
import time
from dataclasses import replace

import pytest
import requests

from ems_auth.errors import LoginError
from ems_auth.session import EmsSession
from ems_auth.testing import ALICE, AUTH


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class FakeLogin:
    """Counts logins; fails while ``errors`` holds codes."""

    def __init__(self, *errors: str, delay: float = 0.0) -> None:
        self.errors = list(errors)
        self.calls = 0
        self.delay = delay

    def __call__(self) -> tuple[requests.Session, object]:
        self.calls += 1
        if self.delay:
            time.sleep(self.delay)
        if self.errors:
            raise LoginError(self.errors.pop(0), "no", status_code=502, step="sso_token")
        session = requests.Session()
        session.cookies.set("JSESSIONID", f"s{self.calls}", domain="ems.test")
        return session, ALICE


def make(login: FakeLogin, clock: Clock | None = None) -> EmsSession:
    return EmsSession(login, clock=clock or Clock())  # type: ignore[arg-type]


def test_logs_in_once_and_reuses_the_session() -> None:
    login = FakeLogin()
    ems = make(login)
    first = ems.current()
    assert ems.current() is first
    assert login.calls == 1
    assert first.generation == 1
    assert [c.value for c in first.cookies] == ["s1"]
    assert first.user == ALICE


def test_renew_logs_in_again_only_for_the_current_session() -> None:
    login = FakeLogin()
    ems = make(login)
    first = ems.current()
    second = ems.renew(first.generation)
    assert second.generation == 2 and login.calls == 2
    # A caller still holding generation 1 gets the new session, no third login.
    assert ems.renew(first.generation) is second
    assert login.calls == 2


def test_concurrent_callers_share_one_login() -> None:
    login = FakeLogin(delay=0.05)
    ems = make(login)
    results = []
    threads = [threading.Thread(target=lambda: results.append(ems.current())) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert login.calls == 1
    assert len({r.generation for r in results}) == 1


def test_backoff_after_failed_logins() -> None:
    clock = Clock()
    login = FakeLogin("SSO_NOT_LOGGED_IN", "SSO_NOT_LOGGED_IN", "SSO_NOT_LOGGED_IN",
                      "SSO_NOT_LOGGED_IN")
    ems = make(login, clock)

    def fails_with(code: str) -> None:
        with pytest.raises(LoginError) as exc:
            ems.current()
        assert exc.value.code == code

    fails_with("SSO_NOT_LOGGED_IN")
    fails_with("EMS_LOGIN_BACKOFF")  # no call during the 30 s wait
    assert login.calls == 1
    assert ems.status()["retry_in_seconds"] == 30

    for wait in (30, 120, 300, 300):
        clock.now += wait - 1
        fails_with("EMS_LOGIN_BACKOFF")
        clock.now += 1
        if login.errors:
            fails_with("SSO_NOT_LOGGED_IN")
    assert login.calls == 4

    # The next attempt works and clears the failures.
    assert ems.current().generation == 1
    assert ems.status()["failures"] == 0


def test_unexpected_error_also_backs_off() -> None:
    def broken() -> tuple[requests.Session, object]:
        raise RuntimeError("boom")

    ems = EmsSession(broken, clock=Clock())  # type: ignore[arg-type]
    with pytest.raises(LoginError) as exc:
        ems.current()
    assert exc.value.code == "EMS_LOGIN_ERROR"
    with pytest.raises(LoginError) as exc:
        ems.current()
    assert exc.value.code == "EMS_LOGIN_BACKOFF"


def test_status_holds_no_cookie_or_sso_id() -> None:
    ems = make(FakeLogin())
    ems.current()
    status = ems.status()
    assert status["logged_in"] is True and status["logins"] == 1
    text = repr(status)
    assert "s1" not in text and ALICE.sso_id not in text


def test_from_config_checks_the_mode() -> None:
    with pytest.raises(ValueError):
        EmsSession.from_config(AUTH, mode="cookie")
    with pytest.raises(ValueError):
        EmsSession.from_config(AUTH, mode="dev")
    assert EmsSession.from_config(replace(AUTH)).mode == "sso"

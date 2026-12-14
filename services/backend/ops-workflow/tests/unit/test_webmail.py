"""Mail through the company webmail: the form as the write screen sends it, OK / refused / logged out."""

import pytest

from opsflow import webmail
from opsflow.webmail import MailClient, MailError, OutgoingMail, Recipient


class FakeResponse:
    def __init__(self, text: str, status_code: int = 200) -> None:
        self.text = text
        self.status_code = status_code
        self.url = "https://mail.example.corp/w/error?x=1"
        self.history: list = []


class FakeSession:
    def __init__(self, answers: list[str]) -> None:
        self.answers = answers
        self.posts: list[tuple[str, dict]] = []
        self.headers: dict[str, str] = {}

    def post(self, url, data, timeout, headers):  # noqa: ANN001 - requests-like
        self.posts.append((url, data))
        return FakeResponse(self.answers.pop(0))


OK = "<answer><result>OK</result></answer>"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MAIL_BASE_URL", "https://mail.example.corp/")
    monkeypatch.setenv("MAIL_SEND_PATH", "/w/send")
    monkeypatch.setenv("MAIL_LOGIN_PATH", "/w/main")
    return MailClient()


def mail() -> OutgoingMail:
    return OutgoingMail(to=[Recipient("buyer.a@example.corp", "Buyer A")],
                        cc=[Recipient("lec@example.corp")], subject="[Price] 2 code(s)", html="<p>x</p>")


def test_recipients_as_the_write_screen_sends_them() -> None:
    xml = webmail.recipient_list([Recipient("a.b@example.corp", "A B")], [Recipient("c@example.corp")])
    assert xml.startswith('<Recipients><Recipient kind="to" seq="1"><Id><![CDATA[a.b]]></Id>')
    assert "<Email><![CDATA[a.b@example.corp]]></Email>" in xml
    assert '<Recipient kind="cc" seq="2">' in xml
    assert xml.endswith("<Email><![CDATA[c@example.corp]]></Email></Recipient></Recipients>")


def test_sends_once_and_reads_ok(client, monkeypatch) -> None:
    session = FakeSession([OK])
    monkeypatch.setattr(client, "_login", lambda: session)
    client.send(mail())
    url, form = session.posts[0]
    assert url == "https://mail.example.corp/w/send"
    assert form["subject"] == "[Price] 2 code(s)" and form["body"] == "<p>x</p>"
    assert form["to"].startswith("<Recipients>") and len(session.posts) == 1


def test_refused_mail_is_an_error(client, monkeypatch) -> None:
    monkeypatch.setattr(client, "_login", lambda: FakeSession(["<answer><result>FAIL: no recipient</result></answer>"]))
    with pytest.raises(MailError) as err:
        client.send(mail())
    assert err.value.code == "MAIL_REFUSED" and "no recipient" in err.value.message


def test_logs_in_again_after_the_sso_page(client, monkeypatch) -> None:
    sessions = [FakeSession(["<form action='sso-login.form'>"]), FakeSession([OK])]
    monkeypatch.setattr(client, "_login", lambda: sessions.pop(0))
    client.send(mail())
    assert sessions == []


def test_needs_the_settings(monkeypatch) -> None:
    for name in ("MAIL_BASE_URL", "MAIL_SEND_PATH", "MAIL_LOGIN_PATH"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(MailError) as err:
        MailClient().send(mail())
    assert err.value.code == "MAIL_NOT_CONFIGURED"


def test_text_body_becomes_html() -> None:
    html = webmail.text_to_html("Dear A,\n\nQ1 <x>")
    assert "<p>Dear A,</p><p>&nbsp;</p><p>Q1 &lt;x&gt;</p>" in html


def test_a_page_instead_of_a_result_says_which_page(client, monkeypatch) -> None:
    page = "<!DOCTYPE html><html><head><title>Error &amp; notice</title><script>var a=1;</script></head><body><p>Session expired</p></body></html>"
    monkeypatch.setattr(client, "_login", lambda: FakeSession([page]))
    with pytest.raises(MailError) as err:
        client.send(mail())
    assert err.value.message == ("Webmail did not send the mail: page https://mail.example.corp/w/error; "
                                 "title 'Error & notice'; text: Error & notice Session expired")


GATE = """<html><head><title></title></head><body>
<form method="post" action="./mail-gate?ReturnURL=%2fmail%2fmain" id="frm-mail-logon">
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="abc&amp;1" />
<input type='hidden' name='UserId' value='' /><input name="Language" value="en-Us">
<input type="submit" name="btn" value="Go" /></form></body></html>"""


class GateResponse(FakeResponse):
    def __init__(self, text: str, url: str) -> None:
        super().__init__(text)
        self.url = url


def test_reads_the_logon_form_of_the_gate() -> None:
    action, fields = webmail.gate_form(GateResponse(GATE, "https://mail.example.corp/auth/mail-gate?ReturnURL=x"))
    assert action == "https://mail.example.corp/auth/mail-gate?ReturnURL=%2fmail%2fmain"
    assert fields == {"__VIEWSTATE": "abc&1", "UserId": "", "Language": "en-Us"}


def test_passes_the_gate_after_the_sso_login(client) -> None:
    calls = []

    class Session:
        headers: dict = {}

        def get(self, url, timeout):  # noqa: ANN001
            calls.append(("GET", url))
            return GateResponse(GATE, "https://mail.example.corp/auth/mail-gate?ReturnURL=x")

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            calls.append(("POST", url, data["Language"]))
            return GateResponse("<html><title>Mail</title></html>", "https://mail.example.corp/w/main")

    client._pass_gate(Session())
    assert calls[0] == ("GET", "https://mail.example.corp/w/main")
    assert calls[1][0] == "POST" and calls[1][2] == "en-Us" and len(calls) == 2


def test_gate_that_stays_is_an_error(client) -> None:
    class Session:
        headers: dict = {}

        def get(self, url, timeout):  # noqa: ANN001
            return GateResponse(GATE, "https://mail.example.corp/x/mail-gate")

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            return GateResponse(GATE, "https://mail.example.corp/x/mail-gate")

    with pytest.raises(MailError) as err:
        client._pass_gate(Session())
    assert err.value.code == "MAIL_GATE"


def test_send_redirected_to_the_gate_logs_in_again(client, monkeypatch) -> None:
    sessions = [FakeSession(["<form id='frm-mail-logon'></form>"]), FakeSession([OK])]
    monkeypatch.setattr(client, "_login", lambda: sessions.pop(0))
    client.send(mail())
    assert sessions == []


def test_opens_the_write_screen_first_for_its_upload_folder(client, monkeypatch) -> None:
    monkeypatch.setattr(client, "write_path", "/w/write?PopupYN=N")
    write = GateResponse('<input type="hidden" name="ctl00$Content$uploadFolder" value="f-123" />'
                         '<input name="ctl00$Content$uploadPath" value="https://mail.example.corp/up/f-123/">',
                         "https://mail.example.corp/w/write?PopupYN=N")
    seen = {}

    class Session:
        headers: dict = {}

        def get(self, url, timeout):  # noqa: ANN001
            seen["get"] = url
            return write

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            seen["form"], seen["referer"] = data, headers["Referer"]
            return FakeResponse(OK)

    monkeypatch.setattr(client, "_login", lambda: Session())
    client.send(mail())
    assert seen["get"] == "https://mail.example.corp/w/write?PopupYN=N"
    assert seen["form"]["uploadFolder"] == "f-123" and seen["form"]["uploadPath"] == "https://mail.example.corp/up/f-123/"
    assert seen["referer"] == "https://mail.example.corp/w/write?PopupYN=N"


def test_logs_in_through_the_portal_first(client, monkeypatch) -> None:
    from ems_auth import sso

    calls = []

    class Session:
        headers: dict = {}

        def get(self, url, timeout):  # noqa: ANN001
            calls.append(url)
            return GateResponse("<html><title>page</title></html>", url)

    monkeypatch.setattr(client, "portal_url", "http://portal.example.corp:8086/portal/main")
    monkeypatch.setattr(sso.SsoClient, "open_session", lambda self, start: calls.append(("sso", start)) or Session())
    client._login()
    assert calls == [("sso", "http://portal.example.corp:8086/portal/main"),
                     "http://portal.example.corp:8086/portal/main",
                     "https://mail.example.corp/w/main"]


def test_opens_the_webmail_url_the_portal_answers(client, monkeypatch) -> None:
    from ems_auth import sso

    calls = []

    class Session:
        headers: dict = {}

        def get(self, url, timeout, headers=None):  # noqa: ANN001
            calls.append(("GET", url))
            return GateResponse("<html><title>page</title></html>", url)

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            calls.append(("POST", url, data))
            return FakeResponse("https://mail.example.corp/auth/mail-gate?token=t1\r\n")

    monkeypatch.setattr(client, "portal_url", "http://portal.example.corp:8086/portal/main")
    monkeypatch.setattr(client, "portal_mailurl_path", "/portal/mail-url")
    monkeypatch.setattr(client, "user_id", "user01")
    monkeypatch.setattr(sso.SsoClient, "open_session", lambda self, start: Session())
    client._login()
    assert calls[1] == ("POST", "http://portal.example.corp:8086/portal/mail-url", {"userId": "user01"})
    assert calls[2] == ("GET", "https://mail.example.corp/auth/mail-gate?token=t1")
    assert calls[3] == ("GET", "https://mail.example.corp/w/main")


def test_portal_without_a_webmail_url_is_an_error(client, monkeypatch) -> None:
    class Session:
        headers: dict = {}

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            return FakeResponse("<html>error</html>")

    monkeypatch.setattr(client, "portal_mailurl_path", "/portal/mail-url")
    monkeypatch.setattr(client, "user_id", "user01")
    with pytest.raises(MailError) as err:
        client._open_from_portal(Session(), "http://portal.example.corp/portal/main")
    assert err.value.code == "MAIL_PORTAL_MAILURL"


def test_page_alert_reads_the_gate_message():
    from opsflow.webmail import page_alert
    page = "<script>alert('Portal\uc5d0 \ub85c\uadf8\uc778 \ubc14\ub78d\ub2c8\ub2e4. [PDID]');</script>"
    assert page_alert(page) == "Portal\uc5d0 \ub85c\uadf8\uc778 \ubc14\ub78d\ub2c8\ub2e4. [PDID]"
    assert page_alert("<p>no script</p>") == ""


def test_cookie_names_never_show_values():
    import requests

    from opsflow.webmail import cookie_names
    s = requests.Session()
    s.cookies.set("PDID", "secret", domain=".example.corp")
    out = cookie_names(s)
    assert out == "PDID@.example.corp" and "secret" not in out


def test_opens_the_webmail_through_the_mail_sso_page(client, monkeypatch) -> None:
    calls = []

    class Session:
        headers: dict = {}

        def get(self, url, timeout, headers=None):  # noqa: ANN001
            calls.append(url)
            return FakeResponse("<html>inbox</html>")

        def post(self, url, data, timeout, headers):  # noqa: ANN001
            return FakeResponse("https://mail.example.corp/w/main?a=1&b=2")

    monkeypatch.setattr(client, "portal_mailurl_path", "/portal/mail-url")
    monkeypatch.setattr(client, "user_id", "user01")
    monkeypatch.setattr(client, "mail_sso_url", "http://sso.example.corp/sso/mail?url=")
    client._open_from_portal(Session(), "http://portal.example.corp/portal/main")
    assert calls == ["http://sso.example.corp/sso/mail?url="
                     "https://mail.example.corp/w/main?a=1&b=2"]


def test_page_hop_follows_an_auto_submitted_form_and_script_redirects():
    from opsflow.webmail import page_hop

    class Page:
        def __init__(self, text):
            self.text = text
            self.url = "http://sso.example.corp/sso/mail-hop?URL=x"

    form = Page('<form name="f" method="post" action="https://mail.example.corp/gate">'
                '<input type="hidden" name="PDID" value="v1"></form><script>document.f.submit();</script>')
    assert page_hop(form) == ("POST", "https://mail.example.corp/gate", {"PDID": "v1"})
    js = Page("<script>location.replace('https://mail.example.corp/gate?t=1');</script>")
    assert page_hop(js) == ("GET", "https://mail.example.corp/gate?t=1", {})
    meta = Page('<meta http-equiv="refresh" content="0; url=/next">')
    assert page_hop(meta) == ("GET", "http://sso.example.corp/next", {})
    assert page_hop(Page("<p>plain</p>")) is None


def test_the_endpoint_map_gives_the_form_and_the_result_format(client, monkeypatch, tmp_path) -> None:
    from ems_auth import endpoints

    file = tmp_path / "map.yaml"
    file.write_text(
        "mail:\n"
        "  send_form: {Mode: SEND, Rcpt: '{recipients}', Title: '{subject}', Html: '{html}',"
        " Folder: '{upload_folder}', Path: '{upload_path}'}\n"
        "  recipient_list: '<L>{users}</L>'\n"
        "  recipient: '<U k=\"{kind}\">{email}</U>'\n"
        "  recipient_kinds: {to: T, cc: C}\n"
        "  write_upload_folder_field: hidFolder\n"
        "  write_upload_path_field: hidPath\n"
        "  result_pattern: '<r>(.*?)</r>'\n"
        "  ok_prefix: DONE\n",
        encoding="utf-8",
    )
    monkeypatch.setenv(endpoints.ENV, str(file))
    endpoints.reload()
    try:
        form = webmail.mail_form(mail())
        assert form["Mode"] == "SEND" and form["Title"] == "[Price] 2 code(s)" and form["Html"] == "<p>x</p>"
        assert form["Rcpt"] == '<L><U k="T"><![CDATA[buyer.a@example.corp]]></U><U k="C"><![CDATA[lec@example.corp]]></U></L>'
        webmail.set_placeholder(form, "upload_folder", "f-9")
        assert form["Folder"] == "f-9" and form["Path"] == ""
        session = FakeSession(["<r>DONE</r>"])
        monkeypatch.setattr(client, "_login", lambda: session)
        client.send(mail())
    finally:
        monkeypatch.delenv(endpoints.ENV)
        endpoints.reload()

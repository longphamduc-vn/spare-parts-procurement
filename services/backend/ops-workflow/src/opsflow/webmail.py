"""Send a mail through the company webmail, logged in with the service's SSO (as FDM).

The webmail's write screen posts a form to ``MAIL_SEND_PATH`` and answers a result that starts with
``mail.ok_prefix`` (read with ``mail.result_pattern``) when the mail went out. The form, the page
marks and the result format are those of the endpoint map (``EMS_ENDPOINTS_FILE``).
The mail leaves from the mailbox of the person logged in to SSO on the engine's PC.

Settings (no defaults for the hosts): ``MAIL_BASE_URL``, ``MAIL_SEND_PATH``, ``MAIL_LOGIN_PATH``
(a page the webmail serves on GET, where the SSO login returns), ``MAIL_WRITE_PATH`` (optional:
the write screen, opened before each send for its upload folder), ``MAIL_PORTAL_URL`` (optional:
the company portal, opened first after SSO), ``MAIL_PORTAL_MAILURL_PATH`` and ``MAIL_USER_ID``
(optional: the portal call answering the user's webmail URL, opened next, and the mail account id
it is asked for), ``MAIL_TIMEOUT_SECONDS`` (40),
and the SSO variables of ems_session (``EDMS_SSO_HOST``, ``EDMS_WS_AGENT_URL``).
Blocking (requests): call from a worker thread.
"""

from __future__ import annotations

import html as htmllib
import logging
import os
import re
import threading
import uuid
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs, urljoin, urlsplit
from xml.sax.saxutils import escape

import requests

from opsflow.core.errors import OpsflowError

logger = logging.getLogger(__name__)

_TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.S | re.I)
_FORM = re.compile(r"<form\b([^>]*)>(.*?)</form>", re.S | re.I)
_INPUT = re.compile(r"<input\b([^>]*)>", re.I)
_ATTR = re.compile(r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
_TAGS = re.compile(r"<script.*?</script>|<style.*?</style>|<[^>]+>", re.S | re.I)
_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36")
MAX_RECIPIENTS = 50


class MailError(OpsflowError):
    def __init__(self, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(frozen=True)
class Recipient:
    email: str
    name: str = ""


@dataclass
class OutgoingMail:
    to: list[Recipient]
    subject: str
    html: str
    cc: list[Recipient] = field(default_factory=list)


class _LoggedOut(Exception):
    """The webmail answered with the SSO login page: the session is gone."""


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _cdata(value: str) -> str:
    return "<![CDATA[" + value.replace("]]>", "]]]]><![CDATA[>") + "]]>"


def _names() -> dict[str, Any]:
    """The webmail's page marks, form fields and recipient format (``mail`` of the endpoint map)."""
    from ems_auth.endpoints import section

    return section("mail")


def _sso_mark() -> str:
    from ems_auth.sso import sso_login_page_mark

    return sso_login_page_mark()


def recipient_list(to: list[Recipient], cc: list[Recipient]) -> str:
    """The recipients as the write screen sends them (format of the endpoint map)."""
    names = _names()
    kinds = names["recipient_kinds"]
    users = []
    for seq, (r, kind) in enumerate([(r, kinds["to"]) for r in to] + [(r, kinds["cc"]) for r in cc], start=1):
        email = r.email.strip()
        users.append(names["recipient"].format(
            seq=seq, kind=kind, user_id=_cdata(email.split("@", 1)[0]),
            name=_cdata(r.name.strip() or email), email=_cdata(email),
        ))
    return str(names["recipient_list"]).format(users="".join(users))


def mail_form(mail: OutgoingMail) -> dict[str, str]:
    """Form fields of the write screen's send: the endpoint map's template with this mail filled in."""
    values = {"recipients": recipient_list(mail.to, mail.cc), "subject": mail.subject, "html": mail.html,
              "upload_folder": str(uuid.uuid4()), "upload_path": ""}
    return {k: _fill(str(v), values) for k, v in _names()["send_form"].items()}


def _fill(template: str, values: dict[str, str]) -> str:
    """A template value: ``{name}`` placeholders replaced (other text, JSON included, kept as is)."""
    for name, value in values.items():
        template = template.replace("{" + name + "}", value)
    return template


def set_placeholder(form: dict[str, str], placeholder: str, value: str) -> None:
    """Set the form fields whose template value is ``{placeholder}``."""
    for key, template in _names()["send_form"].items():
        if template == "{" + placeholder + "}" and key in form:
            form[key] = value


def text_to_html(text: str) -> str:
    """A plain-text body as the HTML the webmail expects (lines kept)."""
    lines = "".join(f"<p>{escape(line) or '&nbsp;'}</p>" for line in text.splitlines())
    return ('<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">'
            "</head><body style=\"font-family:'Segoe UI',Arial,sans-serif;font-size:10pt\">"
            f"{lines}</body></html>")


def _attrs(tag: str) -> dict[str, str]:
    return {m.group(1).lower(): htmllib.unescape(m.group(2) or m.group(3) or m.group(4) or "")
            for m in _ATTR.finditer(tag)}


def is_gate(resp: Any) -> bool:
    where = (str(getattr(resp, "url", "")) + " " + (resp.text or "")[:200_000]).lower()
    return any(str(mark).lower() in where for mark in _names()["gate_marks"])


_JS_GO = re.compile(
    r"""(?:location\.href\s*=|location\.replace\(|location\.assign\(|(?:window|document|top|self)\.location\s*=)\s*['"]([^'"]+)['"]""",
    re.I)
_META_GO = re.compile(r"""<meta[^>]+http-equiv\s*=\s*['"]?refresh['"]?[^>]*content\s*=\s*['"][^'"]*url\s*=\s*([^'">]+)""",
                      re.I)
_SUBMIT = re.compile(r"\.submit\(\s*\)", re.I)


def page_hop(resp: Any) -> tuple[str, str, dict[str, str]] | None:
    """The next step of a hand-over page that moves on by itself in a browser (a form its script
    submits, a script or meta redirect): (method, url, fields), or None."""
    text = resp.text or ""
    base = str(getattr(resp, "url", ""))
    forms = [(_attrs(m.group(1)), m.group(2)) for m in _FORM.finditer(text)]
    if forms and _SUBMIT.search(text):
        attrs, inner = forms[0]
        fields: dict[str, str] = {}
        for m in _INPUT.finditer(inner):
            a = _attrs(m.group(1))
            if a.get("name") and a.get("type", "text").lower() not in ("submit", "button", "image", "file"):
                fields[a["name"]] = a.get("value", "")
        method = "POST" if attrs.get("method", "get").lower() == "post" else "GET"
        return method, urljoin(base, htmllib.unescape(attrs.get("action") or base)), fields
    for rx in (_JS_GO, _META_GO):
        go = rx.search(text)
        if go:
            return "GET", urljoin(base, htmllib.unescape(go.group(1).strip())), {}
    return None


def page_fields(resp: Any) -> dict[str, str]:
    """Every named input of a page (ASP.NET names with their container prefixes kept)."""
    out: dict[str, str] = {}
    for m in _INPUT.finditer(resp.text or ""):
        a = _attrs(m.group(1))
        if a.get("name"):
            out.setdefault(a["name"], a.get("value", ""))
    return out


def field_ending(fields: dict[str, str], suffix: str) -> str:
    return next((v for k, v in fields.items() if k.endswith(suffix) and v), "")


def gate_form(resp: Any) -> tuple[str, dict[str, str]] | None:
    """Action URL and fields of the logon form of the webmail's logon gate (``mail.gate_form_id`` first)."""
    forms = [(_attrs(m.group(1)), m.group(2)) for m in _FORM.finditer(resp.text or "")]
    if not forms:
        return None
    attrs, inner = next(((a, i) for a, i in forms if a.get("id", "").lower() == str(_names()["gate_form_id"]).lower()), forms[0])
    fields: dict[str, str] = {}
    for m in _INPUT.finditer(inner):
        a = _attrs(m.group(1))
        if a.get("name") and a.get("type", "text").lower() not in ("submit", "button", "image", "file"):
            fields[a["name"]] = a.get("value", "")
    return urljoin(str(resp.url), attrs.get("action") or str(resp.url)), fields


def describe_page(resp: Any) -> str:
    """An HTML answer in one line: where it ended (redirects), its title and the start of its text."""
    text = resp.text or ""
    logger.warning("Webmail answered a page instead of a result (HTTP %s, %s): %s",
                   resp.status_code, getattr(resp, "url", ""), text)
    title = _TITLE.search(text)
    alert = page_alert(text)
    words = " ".join(htmllib.unescape(_TAGS.sub(" ", text)).split())
    path = str(getattr(resp, "url", "")).split("?", 1)[0]
    history = [str(getattr(r, "status_code", "")) for r in getattr(resp, "history", []) or []]
    parts = [f"page {path or '?'}" + (f" after redirect {'/'.join(history)}" if history else ""),
             f"title '{htmllib.unescape(title.group(1).strip())}'" if title else "",
             f"alert '{alert}'" if alert else "",
             f"text: {words[:200]}" if words else ""]
    return "; ".join(p for p in parts if p)


_ALERT = re.compile(r"alert\(\s*'((?:[^'\\]|\\.)*)'\s*\)")


def page_alert(text: str) -> str:
    """The message of a server-written script alert (e.g. the gate's 'log in to the portal')."""
    m = _ALERT.search(text or "")
    if not m:
        return ""
    raw = m.group(1)
    try:
        return raw.encode("latin-1", "backslashreplace").decode("unicode_escape")
    except UnicodeError:
        return raw


def cookie_names(session: Any) -> str:
    """Cookie names with their domains, never their values (to see what a login step left)."""
    jar = getattr(session, "cookies", None) or []
    return ", ".join(sorted(f"{c.name}@{c.domain or '?'}" for c in jar)) or "none"


class MailClient:
    def __init__(self) -> None:
        self.base_url = _env("MAIL_BASE_URL").rstrip("/")
        self.send_path = _env("MAIL_SEND_PATH")
        self.login_path = _env("MAIL_LOGIN_PATH")
        # Optional: the write screen, opened before a send as the browser does (its upload folder).
        self.write_path = _env("MAIL_WRITE_PATH")
        # Optional: the company portal, opened first (the webmail's logon gate reads its session).
        self.portal_url = _env("MAIL_PORTAL_URL")
        # Optional: the portal call that answers the user's webmail URL (as its Mail link does).
        self.portal_mailurl_path = _env("MAIL_PORTAL_MAILURL_PATH")
        self.user_id = _env("MAIL_USER_ID")
        # Optional: the SSO page the portal's Mail link opens with the webmail URL appended as is:
        # it hands the session to the webmail.
        self.mail_sso_url = _env("MAIL_SSO_MAIL_URL")
        self.timeout = float(_env("MAIL_TIMEOUT_SECONDS", "40"))
        self._session: requests.Session | None = None
        self._lock = threading.Lock()

    def _login(self) -> requests.Session:
        try:
            from ems_auth import EmsAuthConfig
            from ems_auth.errors import LoginError
            from ems_auth.sso import SsoClient
        except ImportError as exc:  # pragma: no cover - depends on the venv
            raise MailError("MAIL_SSO_UNAVAILABLE", "Mail login needs the ems-auth package") from exc
        d = EmsAuthConfig()
        config = EmsAuthConfig(
            sso_host=_env("EDMS_SSO_HOST", d.sso_host).rstrip("/"),
            sso_agent_url=_env("EDMS_WS_AGENT_URL", d.sso_agent_url),
            ssoid_source="",
        )
        try:
            # The SSO exchange returns to the portal when one is set, else to the webmail.
            session = SsoClient(config).open_session(self.portal_url or f"{self.base_url}{self.login_path}")
        except LoginError as exc:
            raise MailError(f"MAIL_{exc.code}", f"Mail SSO login failed: {exc.detail}") from exc
        session.headers["User-Agent"] = _UA
        if self.portal_url:
            try:
                portal = session.get(self.portal_url, timeout=self.timeout)
            except requests.RequestException as exc:
                raise MailError("MAIL_PORTAL_UNREACHABLE", f"Portal request failed: {type(exc).__name__}") from exc
            if _sso_mark() in (portal.text or ""):
                raise MailError("MAIL_PORTAL_LOGIN", "The portal still shows the SSO login page after the SSO exchange")
            logger.warning("Mail login: portal opened (HTTP %s, %s); cookies %s", portal.status_code,
                           str(portal.url).split("?", 1)[0], cookie_names(session))
            if self.portal_mailurl_path and self.user_id:
                # The page the portal's link opens is handled as it comes, as the browser's tab does.
                try:
                    self._pass_gate(session, self._open_from_portal(session, str(portal.url)))
                    return session
                except MailError as exc:
                    if exc.code != "MAIL_GATE":
                        raise
                    logger.warning("Mail login: the portal's webmail page did not pass the gate; opening the webmail")
        self._pass_gate(session)
        return session

    def _open_from_portal(self, session: requests.Session, portal_page: str) -> Any:
        """Ask the portal for the user's webmail URL and open it (the portal's Mail link)."""
        api = urljoin(portal_page, self.portal_mailurl_path)
        try:
            resp = session.post(api, data={_names()["portal_user_field"]: self.user_id}, timeout=self.timeout,
                                headers={"Referer": portal_page, "X-Requested-With": "XMLHttpRequest"})
            answer = (resp.text or "").strip().strip('"')
            if resp.status_code >= 400 or not answer or "<html" in answer.lower():
                raise MailError("MAIL_PORTAL_MAILURL",
                                f"The portal gave no webmail URL (HTTP {resp.status_code}): {answer[:120]}")
            target = answer if answer.lower().startswith("http") else urljoin(f"{self.base_url}/", answer)
            keys = sorted(parse_qs(urlsplit(target).query, keep_blank_values=True))
            logger.warning("Mail login: portal gave the webmail URL %s with query keys %s",
                           target.split("?", 1)[0], keys)
            if self.mail_sso_url:
                target = f"{self.mail_sso_url}{target}"
                logger.warning("Mail login: opening the webmail through %s", self.mail_sso_url.split("?", 1)[0])
            mail = session.get(target, timeout=self.timeout, headers={"Referer": portal_page})
            webmail_host = urlsplit(self.base_url).netloc.lower()
            for _ in range(3):
                if urlsplit(str(mail.url)).netloc.lower() == webmail_host:
                    break
                hop = page_hop(mail)
                if hop is None:
                    title = _TITLE.search(mail.text or "")
                    logger.warning("Mail login: %s did not move on to the webmail (HTTP %s, title %s)",
                                   str(mail.url).split("?", 1)[0], mail.status_code,
                                   (title.group(1) if title else "")[:80])
                    break
                method, url, fields = hop
                logger.warning("Mail login: following the page's %s to %s with fields %s",
                               method, url.split("?", 1)[0], sorted(fields))
                headers = {"Referer": str(mail.url)}
                if method == "POST":
                    mail = session.post(url, data=fields, timeout=self.timeout, headers=headers)
                else:
                    mail = session.get(url, timeout=self.timeout, headers=headers)
        except requests.RequestException as exc:
            raise MailError("MAIL_PORTAL_UNREACHABLE", f"Portal request failed: {type(exc).__name__}") from exc
        logger.warning("Mail login: webmail opened from the portal (HTTP %s, %s); cookies %s",
                       mail.status_code, str(mail.url).split("?", 1)[0], cookie_names(session))
        return mail

    def _pass_gate(self, session: requests.Session, resp: Any = None) -> None:
        """Open the webmail (or take the page already opened); on its logon gate submit the
        logon form as the browser's script does. A gate that only alerts (no portal session) stops."""
        try:
            if resp is None:
                resp = session.get(f"{self.base_url}{self.login_path}", timeout=self.timeout)
            for _ in range(3):
                if not is_gate(resp):
                    return
                form = gate_form(resp)
                if form is None or page_alert(resp.text or ""):
                    break
                action, fields = form
                logger.warning("Webmail logon gate: submitting %s with fields %s", action.split("?", 1)[0], sorted(fields))
                resp = session.post(action, data=fields, timeout=self.timeout, headers={"Referer": str(resp.url)})
        except requests.RequestException as exc:
            raise MailError("MAIL_UNREACHABLE", f"Webmail request failed: {type(exc).__name__}") from exc
        logger.warning("Webmail logon gate not passed; cookies %s", cookie_names(session))
        raise MailError("MAIL_GATE", f"Webmail logon gate not passed: {describe_page(resp)}")

    def send(self, mail: OutgoingMail) -> None:
        self._check_sendable(mail)
        form = mail_form(mail)
        # Never sent twice: a retry only follows an SSO login page (nothing was sent then).
        for attempt in (1, 2):
            session = self._current_session()
            try:
                self._send_once(session, form)
                return
            except _LoggedOut:
                self._drop_session(session)
                if attempt == 2:
                    raise MailError("MAIL_LOGGED_OUT",
                                    "Webmail keeps answering with the SSO login page or its logon gate") from None
            except requests.RequestException as exc:
                raise MailError("MAIL_UNREACHABLE", f"Webmail request failed: {type(exc).__name__}") from exc

    def _check_sendable(self, mail: OutgoingMail) -> None:
        if not (self.base_url and self.send_path and self.login_path):
            raise MailError("MAIL_NOT_CONFIGURED",
                            "MAIL_BASE_URL, MAIL_SEND_PATH and MAIL_LOGIN_PATH must be set",
                            status_code=503)
        if not mail.to or len(mail.to) + len(mail.cc) > MAX_RECIPIENTS:
            raise MailError("MAIL_BAD_RECIPIENTS", f"Give 1 to {MAX_RECIPIENTS} recipients",
                            status_code=422)

    def _current_session(self) -> requests.Session:
        with self._lock:
            if self._session is None:
                self._session = self._login()
            return self._session

    def _drop_session(self, session: requests.Session) -> None:
        with self._lock:
            if self._session is session:
                self._session = None

    def _open_write_page(self, s: requests.Session, form: dict[str, str]) -> str:
        """Open the compose page (when configured) for its upload folders; the send's Referer."""
        if not self.write_path:
            return f"{self.base_url}{self.login_path}"
        page = s.get(f"{self.base_url}{self.write_path}", timeout=self.timeout)
        if _sso_mark() in page.text or is_gate(page):
            raise _LoggedOut
        fields = page_fields(page)
        names = _names()
        if folder := field_ending(fields, names["write_upload_folder_field"]):
            set_placeholder(form, "upload_folder", folder)
        if path := field_ending(fields, names["write_upload_path_field"]):
            set_placeholder(form, "upload_path", path)
        return str(page.url)

    def _send_once(self, s: requests.Session, form: dict[str, str]) -> None:
        referer = self._open_write_page(s, form)
        resp = s.post(f"{self.base_url}{self.send_path}", data=form, timeout=self.timeout,
                      headers={"Referer": referer, "X-Requested-With": "XMLHttpRequest"})
        if _sso_mark() in resp.text or is_gate(resp):
            raise _LoggedOut  # redirected before the send: nothing was sent
        if resp.status_code >= 400:
            raise MailError("MAIL_HTTP_ERROR", f"Webmail answered HTTP {resp.status_code}")
        names = _names()
        match = re.search(str(names["result_pattern"]), resp.text, re.S)
        result = match.group(1) if match else ""
        if not result.startswith(str(names["ok_prefix"])):
            raise MailError("MAIL_REFUSED", f"Webmail did not send the mail: {result or describe_page(resp)}")


_client: MailClient | None = None


def get_mail_client() -> MailClient:
    global _client
    if _client is None:
        _client = MailClient()
    return _client


def parse_recipients(rows: list[dict[str, Any]] | None) -> list[Recipient]:
    return [Recipient(email=str(r.get("email", "")).strip(), name=str(r.get("name", "")).strip())
            for r in rows or [] if str(r.get("email", "")).strip()]

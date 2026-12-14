"""Summarize a browser HAR capture without its secrets, to share how a login or a form works.

Usage:  python scripts/har_summary.py capture.har [--host ems,sso,mail] > summary.txt
        (--host: comma-separated texts; a request is kept when its host contains one of them)

Prints one block per request, in order: method, URL path with the query's names only, status,
redirect target (path only), content type, the names of cookies sent / set, and for a POST the
form field names (values hidden; short flag-like values such as Y, N, SEND are kept). For an
HTML answer, the forms it holds (action, field names) and the scripts' submit / location calls.
Cookie values, tokens, query values, mail text and addresses are never printed.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from urllib.parse import parse_qsl, urlsplit

_FORM = re.compile(r"<form\b([^>]*)>(.*?)</form>", re.S | re.I)
_INPUT = re.compile(r"<input\b([^>]*)>", re.I)
_ATTR = re.compile(r"""([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")
_SCRIPTS = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)
_LONG_STRING = re.compile(r"""(["'])[^"'\n]{24,}\1""")
_SCRIPT_CALLS = re.compile(r"[^\n;]*(?:\.submit\(\)|location(?:\.href)?\s*=|location\.replace\()[^\n;]*")
_KEEP = re.compile(r"^(?:[YN]|true|false|[A-Z_]{2,12}|\d{1,3}|utf-8|en-Us|[a-z]{2}-[A-Z]{2})$", re.I)


def _attrs(tag: str) -> dict[str, str]:
    return {m.group(1).lower(): m.group(2) or m.group(3) or m.group(4) or "" for m in _ATTR.finditer(tag)}


def _path(url: str) -> str:
    parts = urlsplit(url)
    names = [k for k, _ in parse_qsl(parts.query, keep_blank_values=True)]
    return parts.path + (f"?{'&'.join(names)}" if names else "")


def _value(v: str) -> str:
    return v if _KEEP.match(v or "") else ("" if not v else f"<{len(v)} chars>")


def summarize(har: dict, host: str) -> list[str]:
    out: list[str] = []
    hosts = [h.strip().lower() for h in host.split(",") if h.strip()]
    entries = [e for e in har.get("log", {}).get("entries", [])
               if not hosts or any(h in urlsplit(e["request"]["url"]).netloc.lower() for h in hosts)]
    for n, e in enumerate(entries, start=1):
        req, resp = e["request"], e["response"]
        mime = resp.get("content", {}).get("mimeType", "")
        if any(x in mime for x in ("image", "font", "css", "javascript")):
            continue
        headers = {h["name"].lower(): h["value"] for h in resp.get("headers", [])}
        lines = [f"#{n} {req['method']} {urlsplit(req['url']).netloc}{_path(req['url'])} -> {resp['status']} {mime}"]
        if headers.get("location"):
            lines.append(f"   redirect to: {_path(headers['location'])}")
        sent = sorted({c["name"] for c in req.get("cookies", [])})
        got = sorted({c["name"] for c in resp.get("cookies", [])})
        if sent:
            lines.append(f"   cookies sent: {', '.join(sent)}")
        if got:
            lines.append(f"   cookies set: {', '.join(got)}")
        for h in req.get("headers", []):
            if h["name"].lower() in ("referer", "origin", "content-type", "x-requested-with"):
                lines.append(f"   {h['name']}: {_path(h['value']) if h['name'].lower() in ('referer', 'origin') else h['value']}")
        post = req.get("postData") or {}
        body = (post.get("text") or "").strip()
        if not post.get("params") and body[:1] in ("{", "["):
            # JSON body: its keys only (values can hold user ids, addresses, text).
            try:
                data = json.loads(body)
                keys = sorted(data) if isinstance(data, dict) else sorted({k for d in data if isinstance(d, dict) for k in d})
            except ValueError:
                keys = []
            lines.append(f"   json body ({len(body)} chars), keys: {', '.join(keys) or '?'}")
            fields = []
        else:
            fields = post.get("params") or [{"name": k, "value": v} for k, v in parse_qsl(body, keep_blank_values=True)]
        if fields:
            lines.append("   form: " + ", ".join(f"{f['name']}={_value(f.get('value', ''))}" for f in fields))
        text = resp.get("content", {}).get("text", "") or ""
        if "html" in mime and text:
            for fm in _FORM.finditer(text):
                a = _attrs(fm.group(1))
                names = [_attrs(i.group(1)).get("name", "") for i in _INPUT.finditer(fm.group(2))]
                lines.append(f"   page form id={a.get('id', '')} method={a.get('method', '')} action={_path(a.get('action', ''))}: "
                             + ", ".join(x for x in names if x))
            code = "\n".join(_SCRIPTS.findall(text))
            calls = {_LONG_STRING.sub(r"\1...\1", c.strip())[:160] for c in _SCRIPT_CALLS.findall(code)}
            for call in sorted(c for c in calls if not c.startswith("//"))[:10]:
                lines.append(f"   script: {call}")
        out.append("\n".join(lines))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("har")
    ap.add_argument("--host", default="", help="comma-separated: only requests whose host contains one of them")
    args = ap.parse_args()
    with open(args.har, encoding="utf-8") as f:
        har = json.load(f)
    print("\n".join(summarize(har, args.host)))
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Count the calls procurement-api and ops-workflow make to outside systems (SSO agent, SSO
server, EMS), from logs/procurement-api-calls.log and logs/opsflow-calls.log (and their rotated
.1 .. .10 files). See docs/ems-access-plan.md, section 5.

    python scripts/external_calls_report.py              # last 7 days
    python scripts/external_calls_report.py --days 1 --by purpose
    python scripts/external_calls_report.py --log-dir D:/other/logs
"""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path

FILES = ("procurement-api-calls.log", "opsflow-calls.log")


def read_lines(log_dir: Path) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for name in FILES:
        for path in sorted(log_dir.glob(f"{name}*")):
            for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
                try:
                    rows.append(json.loads(raw))
                except ValueError:
                    continue
    return rows


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--log-dir", type=Path, default=root / "logs")
    parser.add_argument("--days", type=int, default=7, help="last N days (0 = everything)")
    parser.add_argument("--by", choices=("step", "purpose"), default="step",
                        help="group by step (default) or by purpose")
    args = parser.parse_args()

    rows = read_lines(args.log_dir)
    if args.days > 0:
        since = datetime.now(UTC) - timedelta(days=args.days)
        rows = [r for r in rows if datetime.fromisoformat(str(r["at"])) >= since]
    if not rows:
        print(f"No calls logged in {args.log_dir}.")
        return

    # (day, service, system, step|purpose) -> [calls, failed, http requests, total ms]
    table: dict[tuple[str, str, str, str], list[int]] = defaultdict(lambda: [0, 0, 0, 0])
    for r in rows:
        key = (str(r["at"])[:10], str(r["service"]), str(r["system"]), str(r[args.by]))
        cell = table[key]
        cell[0] += 1
        cell[1] += 0 if r.get("ok") else 1
        cell[2] += int(r.get("http_requests") or 0)
        cell[3] += int(r.get("ms") or 0)

    header = ("day", "service", "system", args.by, "calls", "failed", "http", "avg ms")
    lines = [header] + [
        (*key, str(c), str(f), str(h), str(round(ms / c)))
        for key, (c, f, h, ms) in sorted(table.items())
    ]
    widths = [max(len(row[i]) for row in lines) for i in range(len(header))]
    for i, row in enumerate(lines):
        print("  ".join(v.ljust(w) if j < 4 else v.rjust(w) for j, (v, w) in enumerate(zip(row, widths))))
        if i == 0:
            print("  ".join("-" * w for w in widths))

    logins = sum(1 for r in rows if r["system"] == "ems" and r["step"] in ("common.login.login", "login", "relogin"))
    print(f"\n{len(rows)} calls, {sum(1 for r in rows if not r.get('ok'))} failed; "
          f"EMS logins (common.login.login / login / relogin): {logins}")


if __name__ == "__main__":
    main()

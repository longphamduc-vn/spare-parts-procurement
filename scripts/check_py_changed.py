"""Check only the Python files a change touched, in each backend service, and print only problems.

    python scripts/check_py_changed.py                  files changed since HEAD (plus new files)
    python scripts/check_py_changed.py <files>          just these (other sessions' edits left out)
    python scripts/check_py_changed.py --base HEAD~2    changed since another commit
    python scripts/check_py_changed.py --full           all tests of each touched service
    python scripts/check_py_changed.py --rules          rules only: no tests
    python scripts/check_py_changed.py --staged         ruff and the limits on what is being committed (.githooks/pre-commit)

Per service (its own .venv): ruff, the clean-code limits against the base version (only a new
violation fails), mypy when configured (errors in other files are listed, not failing), the tests
that mention a changed module (all with --full), and for procurement-api whether openapi.yaml is
still what the app renders.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "services" / "backend"
#: Size limits, then errors caught too widely (BLE001) or dropped without a trace (S110, S112).
LIMITS = "C901,PLR0913,PLR0915,BLE001,S110,S112"
#: --rules: ruff, limits, mypy and openapi only; no tests.
RULES_ONLY = False
#: --staged: judge the index, not the working tree (it may hold another session's edits).
STAGED = False
MAX_LINES = 40
results: list[bool] = []


def run(cmd: list[str], cwd: Path, stdin: str | None = None) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(cmd, cwd=cwd, input=stdin, capture_output=True, text=True, encoding="utf-8", env=env)


def git(*args: str) -> str:
    return run(["git", *args], ROOT).stdout


def report(name: str, ok: bool, detail: str = "") -> None:
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if detail.strip():
        lines = detail.strip().splitlines()[:MAX_LINES]
        print("\n".join(f"      {line}" for line in lines))


def changed(base: str, named: list[str]) -> list[Path]:
    if STAGED:
        listed = git("diff", "--cached", "--name-only", "--diff-filter=d").splitlines()
        return sorted(p for p in (ROOT / name for name in listed) if p.suffix == ".py" and BACKEND in p.parents)
    if named:
        paths = [Path(p).resolve() for p in named]
    else:
        listed = git("diff", "--name-only", base).splitlines() + git("ls-files", "--others", "--exclude-standard").splitlines()
        paths = [ROOT / p for p in listed]
    return sorted({p for p in paths if p.suffix == ".py" and p.exists() and BACKEND in p.parents})


def python_of(service: Path) -> str:
    for rel in (".venv/Scripts/python.exe", ".venv/bin/python"):
        if (service / rel).exists():
            return str(service / rel)
    return sys.executable


def text_of(path: Path) -> str:
    return git("show", f":{path.relative_to(ROOT).as_posix()}") if STAGED else path.read_text(encoding="utf-8")


def ruff_errors(py: str, service: Path, files: list[Path]) -> str:
    """Findings of the service's own ruff configuration, empty when clean."""
    rels = [f.relative_to(service).as_posix() for f in files]
    if not STAGED:
        out = run([py, "-m", "ruff", "check", *rels], service)
        return out.stdout + out.stderr if out.returncode else ""
    runs = [run([py, "-m", "ruff", "check", "--stdin-filename", rel, "-"], service, text_of(f)) for f, rel in zip(files, rels, strict=True)]
    return "".join(r.stdout + r.stderr for r in runs if r.returncode)


def limit_counts(py: str, service: Path, text: str, rel: str) -> Counter[str]:
    out = run([py, "-m", "ruff", "check", "--select", LIMITS, "--output-format", "json", "--stdin-filename", rel, "-"], service, text)
    return Counter(m["code"] for m in json.loads(out.stdout or "[]"))


def check_service(service: Path, files: list[Path], base: str, full: bool) -> None:
    py = python_of(service)
    rels = [f.relative_to(service).as_posix() for f in files]
    print(f"\n{service.name}: {' '.join(rels)}")

    lint = ruff_errors(py, service, files)
    report("ruff", not lint, lint)

    grown = []
    for f, rel in zip(files, rels, strict=True):
        now = limit_counts(py, service, text_of(f), rel)
        repo_path = f.relative_to(ROOT).as_posix()
        shown = run(["git", "show", f"{base}:{repo_path}"], ROOT)
        before = limit_counts(py, service, shown.stdout, rel) if shown.returncode == 0 else Counter()
        grown += [f"{rel}  {code}: {n} (was {before[code]})" for code, n in now.items() if n > before[code]]
    report("clean-code limits (no new violation)", not grown, "\n".join(grown))

    if STAGED:
        return
    if "[tool.mypy]" in (service / "pyproject.toml").read_text(encoding="utf-8"):
        out = run([py, "-m", "mypy"], service)
        errors = [line for line in out.stdout.splitlines() if ": error:" in line]
        mine = [e for e in errors if any(e.replace("\\", "/").startswith(r) for r in rels)]
        others = len(errors) - len(mine)
        note = f"\n({others} error(s) in files not checked here)" if others else ""
        report("mypy", not mine, "\n".join(mine) + note)

    tests = None if RULES_ONLY else related_tests(service, files, full)
    if RULES_ONLY:
        pass
    elif tests is None:
        print("      (no test mentions these modules: run with --full to run them all)")
    else:
        out = run([py, "-m", "pytest", "-p", "no:cacheprovider", *tests], service)
        summary = (out.stdout.strip().splitlines() or ["no output"])[-1]
        failed = [line for line in out.stdout.splitlines() if line.startswith(("FAILED", "ERROR", "E "))]
        report(f"pytest ({'all' if full else f'{len(tests)} file(s)'}): {summary}", out.returncode == 0, "\n".join(failed))

    if (service / "scripts" / "export_openapi.py").exists() and any("/api/" in f"/{r}" or "/models/" in f"/{r}" for r in rels):
        probe = "import sys; sys.path.insert(0, 'scripts'); from export_openapi import render, TARGET; sys.exit(render() != TARGET.read_text(encoding='utf-8'))"
        out = run([py, "-c", probe], service)
        report("openapi.yaml up to date", out.returncode == 0, "" if out.returncode == 0 else f"run in {service.name}: {py} scripts/export_openapi.py\n{out.stderr[-500:]}")


def related_tests(service: Path, files: list[Path], full: bool) -> list[str] | None:
    """Changed test files, and the tests that mention a changed module by name."""
    tests_dir = service / "tests"
    if full:
        return []
    picked = {f for f in files if tests_dir in f.parents and f.name.startswith("test_")}
    modules = {f.stem for f in files if tests_dir not in f.parents and f.stem != "__init__"}
    for test in tests_dir.glob("**/test_*.py"):
        text = test.read_text(encoding="utf-8")
        if any(m in text for m in modules):
            picked.add(test)
    return sorted(p.relative_to(service).as_posix() for p in picked) or None


def main() -> int:
    args = sys.argv[1:]
    full = "--full" in args
    global RULES_ONLY, STAGED
    STAGED = "--staged" in args
    RULES_ONLY = "--rules" in args
    base = args[args.index("--base") + 1] if "--base" in args else "HEAD"
    named = [a for i, a in enumerate(args) if not a.startswith("--") and (i == 0 or args[i - 1] != "--base")]
    files = changed(base, named)
    if not files:
        if not STAGED:
            print(f"No changed .py files under services/backend since {base}.")
        return 0
    by_service: dict[Path, list[Path]] = {}
    for f in files:
        service = BACKEND / f.relative_to(BACKEND).parts[0]
        by_service.setdefault(service, []).append(f)
    for service, service_files in by_service.items():
        check_service(service, service_files, base, full)
    failed = results.count(False)
    print(f"\n{failed} step(s) failed." if failed else "\nAll checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

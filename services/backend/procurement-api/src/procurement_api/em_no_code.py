"""What an EM No code says about where the machine stands.

An EM No is 14 characters, e.g. ``HWBMTL21EC0101``:

* 1-2 factory (``HW``), 3 zone (``B``), 4-6 group line (``MTL``), 7 floor (``2``);
* 8 the line on that floor, in hex: the line id is ``#`` + floor + the value on two digits
  (``21`` -> ``#201``, ``2A`` -> ``#210``), as in Settings > Lines;
* 9-14 are not decoded.

The server derives these fields on every save; what a client sends for them is ignored.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass

EM_NO_LENGTH = 14
# 14 characters. Character 8 is checked on its own (EM_NO_LINE_CODE): here any letter or digit.
_PATTERN = re.compile(r"[A-Z]{2}[A-Z0-9][A-Z]{3}[0-9][A-Z0-9][A-Z0-9]{6}")
FORMAT = "EM_NO_FORMAT"
LINE_CODE = "EM_NO_LINE_CODE"
DERIVED_FIELDS = ("factory", "zone", "group_line", "floor", "line")


@dataclass(frozen=True)
class EmNoParts:
    factory: str
    zone: str
    group_line: str
    floor: str
    line: str


class EmNoCodeError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def line_id(floor: str, line_hex: str) -> str:
    """``("2", "A")`` -> ``"#210"``."""
    return f"#{floor}{int(line_hex, 16):02d}"


def decode(em_no: str) -> EmNoParts:
    """The parts of an upper-case EM No; EmNoCodeError when it does not follow the pattern."""
    if not _PATTERN.fullmatch(em_no):
        raise EmNoCodeError(
            FORMAT,
            f"EM No {em_no} must be {EM_NO_LENGTH} characters: 2 letters (factory), 1 letter or digit "
            "(zone), 3 letters (group line), 1 digit (floor), 1 hex digit (line), 6 letters or digits.",
        )
    line_hex = em_no[7]
    if line_hex not in "123456789ABCDEF":
        raise EmNoCodeError(LINE_CODE,
                            f"EM No {em_no}: character 8 ({line_hex}) must be a hex digit from 1 to F.")
    floor = em_no[6]
    return EmNoParts(factory=em_no[:2], zone=em_no[2], group_line=em_no[3:6], floor=floor,
                     line=line_id(floor, line_hex))


def derived(em_no: str) -> dict[str, str]:
    """The derived fields of an EM No; empty values when it cannot be decoded."""
    try:
        return asdict(decode(em_no))
    except EmNoCodeError:
        return dict.fromkeys(DERIVED_FIELDS, "")

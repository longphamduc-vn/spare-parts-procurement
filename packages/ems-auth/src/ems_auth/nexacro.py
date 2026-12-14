"""Minimal Nexacro XML wire format: enough for the EMS login call.

Business EMS calls use ops-workflow's own codec; this module exists only for authentication.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET

NAMESPACE = "http://www.nexacroplatform.com/platform/dataset"

Rows = list[dict[str, str]]


def _tag(tag: str) -> str:
    return tag.split("}", 1)[1] if "}" in tag else tag


def build_request(
    params: dict[str, str], datasets: dict[str, Rows] | None = None, *, typed: bool = True
) -> str:
    """``typed=False`` leaves out ``type="string"`` on parameters, as the EMS app does."""
    root = ET.Element("Root", xmlns=NAMESPACE)
    params_el = ET.SubElement(root, "Parameters")
    for key, value in params.items():
        attrib = {"id": key, "type": "string"} if typed else {"id": key}
        p = ET.SubElement(params_el, "Parameter", attrib)
        p.text = value or None  # empty -> <Parameter id="x" />
    for ds_id, rows in (datasets or {}).items():
        ds = ET.SubElement(root, "Dataset", id=ds_id)
        cols: list[str] = []
        for row in rows:
            cols.extend(c for c in row if c not in cols)
        info = ET.SubElement(ds, "ColumnInfo")
        for col in cols:
            ET.SubElement(info, "Column", id=col, type="STRING", size="256")
        rows_el = ET.SubElement(ds, "Rows")
        for row in rows:
            row_el = ET.SubElement(rows_el, "Row")
            for col in cols:
                c = ET.SubElement(row_el, "Col", id=col)
                c.text = row.get(col, "")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def parse_response(text: str) -> tuple[dict[str, str], dict[str, Rows]]:
    """Parameters and datasets of a Nexacro XML response. Raises ValueError on non-XML."""
    try:
        root = ET.fromstring(text.strip())
    except ET.ParseError as exc:
        raise ValueError(f"not a Nexacro XML response: {exc}") from exc

    params: dict[str, str] = {}
    datasets: dict[str, Rows] = {}
    for child in root:
        name = _tag(child.tag)
        if name == "Parameters":
            for p in child:
                pid = p.attrib.get("id")
                if pid:
                    params[pid] = (p.text or "").strip()
        elif name == "Dataset":
            rows: Rows = []
            for part in child:
                if _tag(part.tag) != "Rows":
                    continue
                for row in part:
                    if _tag(row.tag) != "Row":
                        continue
                    rows.append(
                        {
                            col.attrib["id"]: (col.text or "").strip()
                            for col in row
                            if col.attrib.get("id")
                        }
                    )
            datasets[child.attrib.get("id", "")] = rows
    return params, datasets


def error_of(params: dict[str, str]) -> tuple[str, str] | None:
    """(code, message) when the response reports an error; EMS uses "0" / "1" for success."""
    code = params.get("ErrorCode") or params.get("errorCode") or "0"
    if code in ("0", "1"):
        return None
    return code, params.get("ErrorMsg") or params.get("errorMsg") or "EMS error"

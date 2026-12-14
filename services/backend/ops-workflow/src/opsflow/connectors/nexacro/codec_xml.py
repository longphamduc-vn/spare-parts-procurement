"""Nexacro Platform XML wire format codec (serializer and deserializer)."""

import ast
import json
import xml.etree.ElementTree as ET
from typing import Any


def _strip_tag(tag: str) -> str:
    """Strip XML namespace prefix from element tag name."""
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _parameters_of(elem: ET.Element) -> dict[str, str]:
    """The ``<Parameter id=...>`` values of a ``<Parameters>`` element."""
    out: dict[str, str] = {}
    for param in elem:
        param_id = param.attrib.get("id")
        if param_id:
            out[param_id] = param.text.strip() if param.text else ""
    return out


def _rows_of(dataset: ET.Element) -> list[dict[str, Any]]:
    """The rows of a ``<Dataset>``: each ``<Row>``'s ``<Col id=...>`` values."""
    rows_elem = next((e for e in dataset if _strip_tag(e.tag) == "Rows"), None)
    if rows_elem is None:
        return []
    rows: list[dict[str, Any]] = []
    for row in rows_elem:
        if _strip_tag(row.tag) != "Row":
            continue
        rows.append({
            col_id: col.text.strip() if col.text is not None else ""
            for col in row
            if (col_id := col.attrib.get("id"))
        })
    return rows


def deserialize_xml(xml_content: str) -> tuple[dict[str, str], dict[str, list[dict[str, Any]]]]:
    """Parse Nexacro XML response into parameters and normalized datasets dictionary.

    Returns:
        parameters: dict[str, str] (e.g. {"ErrorCode": "0", "ErrorMsg": "SUCCESS"})
        datasets: dict[str, list[dict[str, Any]]] (e.g. {"dsList": [{"EQP_ID": "EQP001", ...}]})
    """
    parameters: dict[str, str] = {}
    datasets: dict[str, list[dict[str, Any]]] = {}

    if not xml_content or not xml_content.strip():
        return parameters, datasets

    try:
        root = ET.fromstring(xml_content.strip())
    except ET.ParseError as exc:
        raise ValueError(f"Invalid Nexacro XML payload: {exc}") from exc

    for child in root:
        tag_name = _strip_tag(child.tag)
        if tag_name == "Parameters":
            parameters.update(_parameters_of(child))
        elif tag_name == "Dataset":
            datasets[child.attrib.get("id", "dsDefault")] = _rows_of(child)

    return parameters, datasets


def _parse_list_value(val: Any) -> list[Any] | None:
    """Detect and parse list or tuple, including string representations of lists."""
    if isinstance(val, (list, tuple)):
        flat: list[Any] = []
        for x in val:
            if isinstance(x, (list, tuple)):
                sub = _parse_list_value(x)
                if sub:
                    flat.extend(sub)
            else:
                flat.append(x)
        return flat
    if isinstance(val, str) and val.strip().startswith("[") and val.strip().endswith("]"):
        s = val.strip()
        try:
            res = json.loads(s)
            if isinstance(res, list):
                return _parse_list_value(res)
        except json.JSONDecodeError:
            pass  # not JSON: try a Python literal next
        try:
            res = ast.literal_eval(s)
            if isinstance(res, list):
                return _parse_list_value(res)
        except (ValueError, SyntaxError, TypeError, MemoryError, RecursionError):
            pass  # not a list literal either: parsed as plain text below
    return None


def _expand_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Expand any row whose field contains a list into multiple distinct rows."""
    expanded: list[dict[str, Any]] = []
    for r in rows:
        if not isinstance(r, dict):
            continue

        list_col = None
        list_items: list[Any] = []
        for col_name, col_val in r.items():
            parsed = _parse_list_value(col_val)
            if parsed is not None:
                list_col = col_name
                list_items = parsed
                break

        if list_col is not None and list_items:
            for item in list_items:
                row_copy = dict(r)
                row_copy[list_col] = item
                expanded.append(row_copy)
        elif list_col is not None and not list_items:
            row_copy = dict(r)
            row_copy[list_col] = ""
            expanded.append(row_copy)
        else:
            expanded.append(r)

    return expanded


def _columns_and_rows(ds_val: Any) -> tuple[list[str], list[Any]]:
    """Columns and rows of a dataset given as a list of rows or as ``{"columns", "rows"}``."""
    cols: list[str] = []
    if isinstance(ds_val, dict):
        cols = [str(c) for c in (ds_val.get("columns") or [])]
        rows = ds_val.get("rows") or []
    else:
        rows = ds_val or []
    if not cols and rows and isinstance(rows[0], dict):
        cols = list(rows[0].keys())
    return cols, rows


def _add_dataset(root: ET.Element, ds_id: str, ds_val: Any) -> None:
    """A ``<Dataset>`` with its ``ColumnInfo`` and rows (a list in a cell makes one row per item)."""
    cols, rows = _columns_and_rows(ds_val)
    ds_elem = ET.SubElement(root, "Dataset", id=ds_id)
    col_info_elem = ET.SubElement(ds_elem, "ColumnInfo")
    for col_id in cols:
        ET.SubElement(col_info_elem, "Column", id=col_id, type="STRING", size="256")
    rows_elem = ET.SubElement(ds_elem, "Rows")
    for r in _expand_rows(rows):
        row_elem = ET.SubElement(rows_elem, "Row")
        for col_id in cols:
            val = r.get(col_id)
            ET.SubElement(row_elem, "Col", id=col_id).text = "" if val is None else str(val)


def serialize_xml(
    parameters: dict[str, Any] | None = None,
    datasets: dict[str, Any] | None = None,
) -> str:
    """Serialize parameters and datasets into Nexacro XML wire format payload.

    Each dataset value may be either a list of row dicts (legacy form) or a mapping
    ``{"columns": [...], "rows": [...]}`` so empty datasets can still declare ``ColumnInfo``.
    """
    root = ET.Element("Root", xmlns="http://www.nexacroplatform.com/platform/dataset")

    if parameters:
        params_elem = ET.SubElement(root, "Parameters")
        for k, v in parameters.items():
            param_elem = ET.SubElement(params_elem, "Parameter", id=str(k), type="string")
            param_elem.text = "" if v is None else str(v)

    for ds_id, ds_val in (datasets or {}).items():
        _add_dataset(root, str(ds_id), ds_val)

    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")

"""Nexacro Request Parser supporting both XML and JSON wire formats."""

import json
import logging
import xml.etree.ElementTree as ET
from typing import Any

from ems_sim.models.protocol import Dataset, NexacroRequest

logger = logging.getLogger(__name__)


def _strip_tag(tag: str) -> str:
    """Strip XML namespace prefix from element tag name."""
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _text(elem: ET.Element) -> str:
    return elem.text.strip() if elem.text is not None else ""


def _first_child(parent: ET.Element, tag: str) -> ET.Element | None:
    return next((e for e in parent if _strip_tag(e.tag) == tag), None)


def _parse_parameters(elem: ET.Element) -> dict[str, Any]:
    return {p.attrib["id"]: _text(p) for p in elem if p.attrib.get("id")}


def _parse_dataset(elem: ET.Element) -> Dataset:
    """One <Dataset>: its ColumnInfo, then its rows. A column first seen in a row is added
    to the columns; rows read before it keep their shorter length."""
    col_info = _first_child(elem, "ColumnInfo")
    cols: list[str] = [c.attrib["id"] for c in col_info if c.attrib.get("id")] if col_info is not None else []
    rows: list[list[Any]] = []
    rows_elem = _first_child(elem, "Rows")
    for row_elem in rows_elem if rows_elem is not None else []:
        if _strip_tag(row_elem.tag) != "Row":
            continue
        col_map: dict[str, Any] = {}
        for col in row_elem:
            col_id = col.attrib.get("id")
            if col_id:
                col_map[col_id] = _text(col)
                if col_id not in cols:
                    cols.append(col_id)
        rows.append([col_map.get(c, "") for c in cols])
    return Dataset(cols=cols, count=len(rows), rows=rows)


class NexacroParser:
    """Parses incoming HTTP request payloads (XML or JSON) into standardized NexacroRequest objects."""

    @staticmethod
    def parse_xml(xml_content: str | bytes) -> NexacroRequest:
        """Parse Nexacro XML wire format payload."""
        if not xml_content:
            return NexacroRequest()
        text = xml_content.decode("utf-8", errors="replace") if isinstance(xml_content, bytes) else xml_content
        text = text.strip()
        if not text:
            return NexacroRequest()

        try:
            root = ET.fromstring(text)
        except ET.ParseError as exc:
            raise ValueError(f"Invalid Nexacro XML payload: {exc}") from exc

        params: dict[str, Any] = {}
        datasets: dict[str, Dataset] = {}
        for child in root:
            tag_name = _strip_tag(child.tag)
            if tag_name == "Parameters":
                params.update(_parse_parameters(child))
            elif tag_name == "Dataset":
                datasets[child.attrib.get("id", "dsDefault")] = _parse_dataset(child)
        return NexacroRequest(params=params, datasets=datasets)

    @staticmethod
    def parse_dict(payload: dict[str, Any]) -> NexacroRequest:
        """Parse Python dict payload into NexacroRequest."""
        params = payload.get("params", {})
        if not isinstance(params, dict):
            params = {}

        raw_datasets = payload.get("datasets", {})
        parsed_datasets: dict[str, Dataset] = {}

        if isinstance(raw_datasets, dict):
            for ds_name, ds_content in raw_datasets.items():
                if isinstance(ds_content, dict):
                    cols = [str(c) for c in ds_content.get("cols", [])]
                    rows = ds_content.get("rows", [])
                    if not isinstance(rows, list):
                        rows = []
                    # Normalize rows into lists
                    normalized_rows = []
                    for r in rows:
                        if isinstance(r, list):
                            normalized_rows.append(r)
                        elif isinstance(r, dict):
                            normalized_rows.append([r.get(c, "") for c in cols])
                    parsed_datasets[ds_name] = Dataset(
                        cols=cols,
                        count=len(normalized_rows),
                        rows=normalized_rows,
                    )

        return NexacroRequest(params=params, datasets=parsed_datasets)

    @classmethod
    def parse_json(cls, raw_json: str | bytes) -> NexacroRequest:
        """Parse JSON string or bytes into NexacroRequest."""
        if not raw_json:
            return NexacroRequest()
        try:
            data = json.loads(raw_json)
            if isinstance(data, dict):
                return cls.parse_dict(data)
            return NexacroRequest()
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON payload: {exc}") from exc

    @classmethod
    def parse_payload(cls, raw_body: bytes | str, content_type: str = "") -> NexacroRequest:
        """Detect whether payload is XML or JSON and parse accordingly."""
        if not raw_body:
            return NexacroRequest()

        if isinstance(raw_body, bytes):
            text = raw_body.decode("utf-8", errors="replace").strip()
        else:
            text = raw_body.strip()

        # Check content type or payload opening signature
        is_xml = (
            "xml" in content_type.lower() or text.startswith("<?xml") or text.startswith("<Root")
        )

        if is_xml:
            return cls.parse_xml(text)
        return cls.parse_json(text)

"""Build an .xlsx workbook with embedded PNG thumbnails using stdlib zipfile + Pillow (zero extra deps)."""

from __future__ import annotations

import io
import zipfile
from collections.abc import Sequence
from xml.sax.saxutils import escape

from PIL import Image

IMAGE_COL_WIDTH = 22.0
IMAGE_ROW_HEIGHT_PT = 80.0
MAX_EXPORT_ROWS = 500
EMU_PER_PX = 9525
# Visual box inside the Image cell (pixels, leaving ~6px padding around edges).
CELL_PAD_PX = 6
CELL_BOX_W_PX = 148
CELL_BOX_H_PX = 94


def _col_letter(idx: int) -> str:
    """0-based column index to Excel column letters (0 -> A, 25 -> Z, 26 -> AA)."""
    out = ""
    n = idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _webp_to_png(webp_path: str, max_px: tuple[int, int] = (480, 360)) -> tuple[bytes, int, int] | None:
    try:
        with Image.open(webp_path) as img:
            copy = img.convert("RGBA") if "A" in img.getbands() else img.convert("RGB")
            copy.thumbnail(max_px, Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            copy.save(buf, "PNG")
            return buf.getvalue(), copy.width, copy.height
    except OSError:
        return None


def _cell_xml(ref: str, value: str, style: int) -> str:
    return f'<c r="{ref}" t="inlineStr" s="{style}"><is><t xml:space="preserve">{escape(value)}</t></is></c>'


def _sheet_xml(headers: Sequence[str], rows: Sequence[Sequence[str]], has_drawings: bool) -> str:
    cols_xml = "".join(
        f'<col min="{i + 1}" max="{i + 1}" width="{IMAGE_COL_WIDTH if i == 0 else max(14, min(48, len(h) + 6))}" customWidth="1"/>'
        for i, h in enumerate(headers)
    )
    row_parts: list[str] = []
    hdr_cells = "".join(_cell_xml(f"{_col_letter(c)}1", h, 1) for c, h in enumerate(headers))
    row_parts.append(f'<row r="1" ht="24" customHeight="1">{hdr_cells}</row>')
    for r_idx, row in enumerate(rows, start=2):
        cells = "".join(
            _cell_xml(f"{_col_letter(c)}{r_idx}", str(row[c]) if c < len(row) else "", 2)
            for c in range(len(headers))
        )
        row_parts.append(f'<row r="{r_idx}" ht="{IMAGE_ROW_HEIGHT_PT}" customHeight="1">{cells}</row>')
    drawing_tag = '<drawing r:id="rId1"/>' if has_drawings else ""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        '</sheetView></sheetViews>'
        f'<cols>{cols_xml}</cols>'
        f'<sheetData>{"".join(row_parts)}</sheetData>'
        f'{drawing_tag}'
        '</worksheet>'
    )


def _drawing_xml(entries: Sequence[tuple[int, int, int]]) -> str:
    """entries: list of (1-based row number, width_px, height_px)."""
    anchors: list[str] = []
    for i, (row_num, w, h) in enumerate(entries, start=1):
        r0 = row_num - 1
        scale = min(CELL_BOX_W_PX / max(w, 1), CELL_BOX_H_PX / max(h, 1))
        disp_w = max(1, round(w * scale))
        disp_h = max(1, round(h * scale))
        off_x = round((CELL_PAD_PX + (CELL_BOX_W_PX - disp_w) / 2) * EMU_PER_PX)
        off_y = round((CELL_PAD_PX + (CELL_BOX_H_PX - disp_h) / 2) * EMU_PER_PX)
        cx = disp_w * EMU_PER_PX
        cy = disp_h * EMU_PER_PX
        anchors.append(
            '<xdr:oneCellAnchor>'
            f'<xdr:from><xdr:col>0</xdr:col><xdr:colOff>{off_x}</xdr:colOff><xdr:row>{r0}</xdr:row><xdr:rowOff>{off_y}</xdr:rowOff></xdr:from>'
            f'<xdr:ext cx="{cx}" cy="{cy}"/>'
            '<xdr:pic>'
            f'<xdr:nvPicPr><xdr:cNvPr id="{i + 1}" name="Picture {i}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
            f'<xdr:blipFill><a:blip r:embed="rId{i}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
            '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>'
            '</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>'
        )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" '
        'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'{"".join(anchors)}</xdr:wsDr>'
    )


def _drawing_rels_xml(count: int) -> str:
    rels = "".join(
        f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image{i}.png"/>'
        for i in range(1, count + 1)
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f'{rels}</Relationships>'
    )


_STYLES_XML = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    '<fonts count="2">'
    '<font><sz val="10"/><name val="Calibri"/></font>'
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
    '</fonts>'
    '<fills count="3">'
    '<fill><patternFill patternType="none"/></fill>'
    '<fill><patternFill patternType="gray125"/></fill>'
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>'
    '</fills>'
    '<borders count="2">'
    '<border><left/><right/><top/><bottom/><diagonal/></border>'
    '<border>'
    '<left style="thin"><color rgb="FFCBD5E1"/></left>'
    '<right style="thin"><color rgb="FFCBD5E1"/></right>'
    '<top style="thin"><color rgb="FFCBD5E1"/></top>'
    '<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>'
    '<diagonal/></border>'
    '</borders>'
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    '<cellXfs count="3">'
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>'
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>'
    '</cellXfs></styleSheet>'
)


def build_xlsx_with_images(
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    image_paths: Sequence[str | None],
    sheet_name: str = "Q-Codes",
) -> bytes:
    """Return an .xlsx binary with `Image` as column A and embedded PNG thumbnails."""
    all_headers = ["Image", *headers]
    all_rows = [["", *r] for r in rows[:MAX_EXPORT_ROWS]]
    media: list[tuple[int, bytes, int, int]] = []
    for row_idx, path in enumerate(image_paths[:MAX_EXPORT_ROWS], start=2):
        if not path:
            continue
        converted = _webp_to_png(path)
        if converted is not None:
            data, w, h = converted
            media.append((row_idx, data, w, h))

    has_drawings = bool(media)
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Default Extension="png" ContentType="image/png"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        + ('<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' if has_drawings else "")
        + '</Types>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets><sheet name="{escape(sheet_name[:31])}" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )
    sheet_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>'
        '</Relationships>'
    )

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", _STYLES_XML)
        zf.writestr("xl/worksheets/sheet1.xml", _sheet_xml(all_headers, all_rows, has_drawings))
        if has_drawings:
            zf.writestr("xl/worksheets/_rels/sheet1.xml.rels", sheet_rels)
            zf.writestr("xl/drawings/drawing1.xml", _drawing_xml([(r, w, h) for r, _d, w, h in media]))
            zf.writestr("xl/drawings/_rels/drawing1.xml.rels", _drawing_rels_xml(len(media)))
            for i, (_r, data, _w, _h) in enumerate(media, start=1):
                zf.writestr(f"xl/media/image{i}.png", data)
    return out.getvalue()

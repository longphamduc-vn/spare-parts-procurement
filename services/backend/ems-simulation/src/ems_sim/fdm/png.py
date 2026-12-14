"""A small PNG drawing sheet, made without an image library: frame, title block, a part and text."""

from __future__ import annotations

import struct
import zlib

# 5x7 glyphs, one int per row (bit 4 = left column).
_FONT: dict[str, tuple[int, ...]] = {
    "A": (14, 17, 17, 31, 17, 17, 17), "B": (30, 17, 17, 30, 17, 17, 30),
    "C": (14, 17, 16, 16, 16, 17, 14), "D": (30, 17, 17, 17, 17, 17, 30),
    "E": (31, 16, 16, 30, 16, 16, 31), "F": (31, 16, 16, 30, 16, 16, 16),
    "G": (14, 17, 16, 23, 17, 17, 15), "H": (17, 17, 17, 31, 17, 17, 17),
    "I": (14, 4, 4, 4, 4, 4, 14), "J": (7, 2, 2, 2, 2, 18, 12),
    "K": (17, 18, 20, 24, 20, 18, 17), "L": (16, 16, 16, 16, 16, 16, 31),
    "M": (17, 27, 21, 21, 17, 17, 17), "N": (17, 17, 25, 21, 19, 17, 17),
    "O": (14, 17, 17, 17, 17, 17, 14), "P": (30, 17, 17, 30, 16, 16, 16),
    "Q": (14, 17, 17, 17, 21, 18, 13), "R": (30, 17, 17, 30, 20, 18, 17),
    "S": (15, 16, 16, 14, 1, 1, 30), "T": (31, 4, 4, 4, 4, 4, 4),
    "U": (17, 17, 17, 17, 17, 17, 14), "V": (17, 17, 17, 17, 17, 10, 4),
    "W": (17, 17, 17, 21, 21, 21, 10), "X": (17, 17, 10, 4, 10, 17, 17),
    "Y": (17, 17, 10, 4, 4, 4, 4), "Z": (31, 1, 2, 4, 8, 16, 31),
    "0": (14, 17, 19, 21, 25, 17, 14), "1": (4, 12, 4, 4, 4, 4, 14),
    "2": (14, 17, 1, 2, 4, 8, 31), "3": (31, 2, 4, 2, 1, 17, 14),
    "4": (2, 6, 10, 18, 31, 2, 2), "5": (31, 16, 30, 1, 1, 17, 14),
    "6": (6, 8, 16, 30, 17, 17, 14), "7": (31, 1, 2, 4, 8, 8, 8),
    "8": (14, 17, 17, 14, 17, 17, 14), "9": (14, 17, 17, 15, 1, 2, 12),
    "-": (0, 0, 0, 31, 0, 0, 0), ".": (0, 0, 0, 0, 0, 12, 12), ":": (0, 12, 12, 0, 12, 12, 0),
    "/": (1, 1, 2, 4, 8, 16, 16), "_": (0, 0, 0, 0, 0, 0, 31), " ": (0,) * 7,
    "(": (2, 4, 8, 8, 8, 4, 2), ")": (8, 4, 2, 2, 2, 4, 8), "+": (0, 4, 4, 31, 4, 4, 0),
}

WIDTH, HEIGHT = 1190, 842  # A3 landscape proportions


class Sheet:
    def __init__(self, width: int = WIDTH, height: int = HEIGHT) -> None:
        self.w, self.h = width, height
        self.px = bytearray(b"\xff" * (width * height))  # grayscale, white

    def dot(self, x: int, y: int, ink: int = 0) -> None:
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y * self.w + x] = ink

    def hline(self, x0: int, x1: int, y: int, ink: int = 0, t: int = 1) -> None:
        for dy in range(t):
            for x in range(min(x0, x1), max(x0, x1) + 1):
                self.dot(x, y + dy, ink)

    def vline(self, x: int, y0: int, y1: int, ink: int = 0, t: int = 1) -> None:
        for dx in range(t):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                self.dot(x + dx, y, ink)

    def rect(self, x: int, y: int, w: int, h: int, ink: int = 0, t: int = 1) -> None:
        self.hline(x, x + w, y, ink, t)
        self.hline(x, x + w, y + h - t + 1, ink, t)
        self.vline(x, y, y + h, ink, t)
        self.vline(x + w - t + 1, y, y + h, ink, t)

    def circle(self, cx: int, cy: int, r: int, ink: int = 0) -> None:
        x, y, err = r, 0, 1 - r
        while x >= y:
            for a, b in ((x, y), (y, x), (-y, x), (-x, y), (-x, -y), (-y, -x), (y, -x), (x, -y)):
                self.dot(cx + a, cy + b, ink)
            y += 1
            if err < 0:
                err += 2 * y + 1
            else:
                x -= 1
                err += 2 * (y - x) + 1

    def dashed(self, x0: int, x1: int, y: int, ink: int = 110) -> None:
        for x in range(x0, x1, 12):
            self.hline(x, min(x + 6, x1), y, ink)

    def vdashed(self, x: int, y0: int, y1: int, ink: int = 110) -> None:
        for y in range(y0, y1, 12):
            self.vline(x, y, min(y + 6, y1), ink)

    def line(self, x0: int, y0: int, x1: int, y1: int, ink: int = 0) -> None:
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.dot(x0, y0, ink)
            if x0 == x1 and y0 == y1:
                return
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def hdim(self, x0: int, x1: int, y: int, label: str, ink: int = 60) -> None:
        """A horizontal dimension: extension ticks, a line with arrowheads, the value above it."""
        self.hline(x0, x1, y, ink)
        for x, d in ((x0, 1), (x1, -1)):
            self.vline(x, y - 8, y + 8, ink)
            self.line(x, y, x + 9 * d, y - 3, ink)
            self.line(x, y, x + 9 * d, y + 3, ink)
        self.text((x0 + x1) // 2 - len(label) * 6, y - 18, label, scale=2, ink=ink)

    def vdim(self, x: int, y0: int, y1: int, label: str, ink: int = 60) -> None:
        """A vertical dimension, its value to the left."""
        self.vline(x, y0, y1, ink)
        for y, d in ((y0, 1), (y1, -1)):
            self.hline(x - 8, x + 8, y, ink)
            self.line(x, y, x - 3, y + 9 * d, ink)
            self.line(x, y, x + 3, y + 9 * d, ink)
        self.text(x - 12 - len(label) * 12, (y0 + y1) // 2 - 7, label, scale=2, ink=ink)

    def text(self, x: int, y: int, s: str, scale: int = 2, ink: int = 0) -> None:
        for i, ch in enumerate(s.upper()):
            glyph = _FONT.get(ch, _FONT[" "])
            for row, bits in enumerate(glyph):
                for col in range(5):
                    if bits >> (4 - col) & 1:
                        for sy in range(scale):
                            for sx in range(scale):
                                self.dot(x + (i * 6 + col) * scale + sx, y + row * scale + sy, ink)

    def png(self) -> bytes:
        raw = b"".join(b"\x00" + bytes(self.px[y * self.w:(y + 1) * self.w]) for y in range(self.h))

        def chunk(kind: bytes, data: bytes) -> bytes:
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        header = struct.pack(">IIBBBBB", self.w, self.h, 8, 0, 0, 0, 0)  # 8-bit grayscale
        return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def drawing_png(qcode: str, drawing_no: str, title: str, sheet: int, variant: int, sheets: int = 1) -> bytes:
    """An A3 drawing sheet of a part, laid out like a real one: thin frame with zone marks, front,
    side and top views with centre lines and dimensions, and a title block. The part's size and
    holes vary with ``variant``."""
    s = Sheet()
    m = 28  # frame margin
    s.rect(m, m, s.w - 2 * m, s.h - 2 * m, t=2)
    # zone marks: 1-8 along the top and bottom, A-F along the sides
    for i in range(8):
        x = m + (s.w - 2 * m) * i // 8
        if i:
            s.vline(x, m - 10, m, ink=80)
            s.vline(x, s.h - m, s.h - m + 10, ink=80)
        cx = x + (s.w - 2 * m) // 16 - 3
        s.text(cx, 10, str(i + 1), scale=1, ink=80)
        s.text(cx, s.h - m + 12, str(i + 1), scale=1, ink=80)
    for i, letter in enumerate("ABCDEF"):
        y = m + (s.h - 2 * m) * i // 6
        if i:
            s.hline(m - 10, m, y, ink=80)
            s.hline(s.w - m, s.w - m + 10, y, ink=80)
        cy = y + (s.h - 2 * m) // 12 - 3
        s.text(11, cy, letter, scale=1, ink=80)
        s.text(s.w - m + 12, cy, letter, scale=1, ink=80)

    # part: a plate with holes; front view, side view (right) and top view (below)
    pw, ph = 420 + variant % 5 * 50, 220 + variant % 3 * 50
    depth = 60 + variant % 4 * 16
    holes = 2 + variant % 3
    radius = 20 + variant % 4 * 4
    px, py = 190, 130
    s.rect(px, py, pw, ph, t=2)
    pitch = (pw - 80) // max(1, holes - 1)
    for i in range(holes):
        hx = px + 40 + i * pitch
        s.circle(hx, py + ph // 2, radius)
        s.circle(hx, py + ph // 2, radius - 4, ink=120)
        s.vdashed(hx, py + ph // 2 - radius - 12, py + ph // 2 + radius + 12)
    s.dashed(px - 25, px + pw + 25, py + ph // 2)
    s.hdim(px, px + pw, py - 30, str(pw // 2))
    s.vdim(px - 40, py, py + ph, str(ph // 2))
    if holes > 1:
        s.hdim(px + 40, px + 40 + pitch, py + ph + 35, str(pitch // 2))

    sx = px + pw + 90
    s.rect(sx, py, depth, ph, t=2)
    # hidden edges of the holes
    s.hline(sx, sx + depth, py + ph // 2 - radius, ink=120)
    s.hline(sx, sx + depth, py + ph // 2 + radius, ink=120)
    s.dashed(sx - 15, sx + depth + 15, py + ph // 2)
    s.hdim(sx, sx + depth, py - 30, str(depth // 2))

    ty = py + ph + 90
    s.rect(px, ty, pw, depth, t=2)
    for i in range(holes):
        hx = px + 40 + i * pitch
        s.vline(hx - radius, ty, ty + depth, ink=120)
        s.vline(hx + radius, ty, ty + depth, ink=120)

    s.text(px, ty - 26, "FRONT VIEW", scale=1, ink=90)
    s.text(sx, py + ph + 14, "SIDE VIEW", scale=1, ink=90)
    s.text(px, ty + depth + 10, "TOP VIEW", scale=1, ink=90)

    # title block, bottom right
    bw, bh = 470, 150
    bx, by = s.w - m - bw, s.h - m - bh
    s.rect(bx, by, bw, bh, t=2)
    s.hline(bx, bx + bw, by + 50, t=2)
    s.hline(bx, bx + bw, by + 85)
    s.hline(bx, bx + bw, by + 118)
    s.vline(bx + 235, by + 50, by + 85)
    for cx in (bx + 150, bx + 310):
        s.vline(cx, by + 85, by + 118)
    s.text(bx + 10, by + 6, "TITLE", scale=1, ink=110)
    s.text(bx + 10, by + 20, title[:24], scale=3)
    s.text(bx + 10, by + 55, "Q-CODE", scale=1, ink=110)
    s.text(bx + 10, by + 66, qcode, scale=2)
    s.text(bx + 245, by + 55, "DWG NO", scale=1, ink=110)
    s.text(bx + 245, by + 66, drawing_no, scale=2)
    s.text(bx + 10, by + 89, "SCALE", scale=1, ink=110)
    s.text(bx + 10, by + 100, "1:1", scale=2)
    s.text(bx + 160, by + 89, "SHEET", scale=1, ink=110)
    s.text(bx + 160, by + 100, f"{sheet} / {max(sheet, sheets)}", scale=2)
    s.text(bx + 320, by + 89, "REV", scale=1, ink=110)
    s.text(bx + 320, by + 100, chr(ord("A") + variant % 3), scale=2)
    s.text(bx + 10, by + 128, "SIMULATED FDM DRAWING - NOT FOR PRODUCTION", scale=1, ink=110)
    s.text(bx + 10, by + 139, "UNIT: MM   FIRST ANGLE PROJECTION", scale=1, ink=110)
    return s.png()

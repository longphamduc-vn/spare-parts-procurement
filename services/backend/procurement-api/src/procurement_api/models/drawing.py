"""Drawing images of a Qcode: scraped once from FDM (Windchill), or uploaded by a user.

A user may hide an FDM image (``hidden``: replaced by an upload, or wrong) and add pictures of
their own (``source = "upload"``).

The files are WebP in the drawings folder (``PROCUREMENT_API_DRAWINGS_DIR``), named by the SHA-256
of the full-size WebP: ``<sha[:2]>/<sha>.webp`` and ``<sha[:2]>/<sha>_t.webp`` (thumbnail).
Two Qcodes sharing a drawing share the files. Only the description lives in the database.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from procurement_api.db import Base, TimestampMixin


class DrawingImage(TimestampMixin, Base):
    __tablename__ = "drawing_image"
    __table_args__ = (UniqueConstraint("qcode", "drawing_oid"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    qcode: Mapped[str] = mapped_column(String(50), index=True, nullable=False)
    drawing_no: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    drawing_oid: Mapped[str] = mapped_column(String(100), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    thumb_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    #: "fdm" (scraped) or "upload" (a user's picture; ``drawing_oid`` is "upload:<sha256>").
    source: Mapped[str] = mapped_column(String(10), default="fdm", server_default="fdm", nullable=False)
    #: Not shown: an FDM image a user hid (it stays, so it can be shown again).
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    #: Display order in the thumbnail strip (and which image is shown first as the thumbnail).
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(100), default="", server_default="", nullable=False)


class DrawingMiss(Base):
    """Negative cache: Q-codes where FDM returned no usable drawings."""

    __tablename__ = "drawing_miss"

    qcode: Mapped[str] = mapped_column(String(50), primary_key=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

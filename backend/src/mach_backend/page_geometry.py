"""Chuẩn hóa khổ giấy và lề dùng chung cho Word/PDF."""

import math
import re

SIZES = {
    "A4": (210.0, 297.0),
    "A5": (148.0, 210.0),
    "Letter": (215.9, 279.4),
    "Legal": (215.9, 355.6),
}


def page_geometry(layout):
    width, height = SIZES.get(layout.get("paperSize"), SIZES["A4"])
    if layout.get("orientation") == "landscape":
        width, height = height, width

    def number(value, fallback):
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
        ):
            return fallback
        return max(5.0, min(50.0, float(value)))

    old = layout.get("pageMargin")
    legacy = number(old / (920 / 210), 18.0) if type(old) in (int, float) else 18.0
    margins = [
        number(layout.get("margin" + side), legacy) for side in ("Top", "Right", "Bottom", "Left")
    ]
    color = layout.get("pageColor", "#ffffff")
    if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = "#ffffff"
    return width, height, margins, color

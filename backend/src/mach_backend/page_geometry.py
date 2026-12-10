"""Chuẩn hóa khổ giấy và lề dùng chung cho Word/PDF."""

import math
import re
from collections.abc import Mapping

SIZES = {
    "A4": (210.0, 297.0),
    "A5": (148.0, 210.0),
    "Letter": (215.9, 279.4),
    "Legal": (215.9, 355.6),
}

PRESET_DEFAULT_MARGINS = {
    "bgd_thpt_2025": {"Top": 18.0, "Right": 15.0, "Bottom": 18.0, "Left": 22.0},
    "school_periodic": {"Top": 18.0, "Right": 15.0, "Bottom": 18.0, "Left": 22.0},
    "primary_tt27": {"Top": 18.0, "Right": 15.0, "Bottom": 18.0, "Left": 20.0},
}


def page_geometry(layout):
    layout = layout if isinstance(layout, Mapping) else {}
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
    legacy = (
        number(old / (920 / 210), 18.0)
        if isinstance(old, (int, float)) and not isinstance(old, bool) and math.isfinite(old)
        else None
    )
    header_cfg = layout.get("headerConfig")
    raw_preset = layout.get("examPreset") or (
        header_cfg.get("examPreset") if isinstance(header_cfg, Mapping) else None
    )
    preset_key = str(raw_preset or "").strip().lower()
    # Mặc định theo chuẩn Nghị định 30/2020/NĐ-CP khổ A4:
    # trên 20mm, phải 18mm, dưới 20mm, trái 28mm; hoặc theo lề từng preset trường học.
    nd30_defaults = {"Top": 20.0, "Right": 18.0, "Bottom": 20.0, "Left": 28.0}
    defaults = PRESET_DEFAULT_MARGINS.get(preset_key, nd30_defaults)
    margins = [
        number(layout.get("margin" + side), legacy if legacy is not None else defaults[side])
        for side in ("Top", "Right", "Bottom", "Left")
    ]
    color = layout.get("pageColor", "#ffffff")
    if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = "#ffffff"
    return width, height, margins, color

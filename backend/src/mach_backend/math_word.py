"""MathML từ KaTeX → phương trình Word sửa được; không giữ annotation LaTeX trong bản xuất."""

import re
import unicodedata
from xml.etree import ElementTree as ET

from mach_backend.ai_contract import AIError

_XML_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
ET.register_namespace("m", M[1:-1])


def element(name, children=(), value=None):
    node = ET.Element(M + name)
    if value is not None:
        node.set(M + "val", str(value))
    node.extend(children)
    return node


def omml(source):
    if not isinstance(source, str) or len(source) > 1_000_000 or "<!" in source:
        raise AIError("invalid_math", "Dữ liệu công thức chưa hợp lệ để xuất Word.")
    source = unicodedata.normalize("NFC", _XML_CTRL_RE.sub("", source))
    try:
        root = ET.fromstring(source)
    except (ET.ParseError, RecursionError):
        raise AIError("invalid_math", "Chưa đọc được công thức MathML.") from None

    def run(text, variant=None, script=None):
        t = element("t")
        t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        t.text = text
        properties = ([element("scr", value=script)] if script else []) + (
            [element("sty", value=variant)] if variant else []
        )
        props = [element("rPr", properties)] if properties else []
        return element("r", [*props, t])

    def _is_empty_script_placeholder(node):
        if node.tag not in {M + "sSub", M + "sSup", M + "sSubSup"}:
            return False
        base = node.find(M + "e")
        return base is not None and not len(base)

    def _can_attach_prescript_target(node):
        if node.tag == M + "r":
            txt = "".join(t.text or "" for t in node.findall(M + "t")).strip()
            if not txt:
                return False
            return any(ch.isalnum() for ch in txt)
        return node.tag in {M + "sSub", M + "sSup", M + "sSubSup", M + "d", M + "f", M + "rad"}

    def _node_run_text(node):
        if node.tag != M + "r":
            return None
        return "".join(t.text or "" for t in node.findall(M + "t"))

    def _merge_sub_sup(prev, part):
        """Gộp cặp sSub + sSup (hoặc ngược lại) liền kề có script mới chưa có đế thành sSubSup."""
        if prev.tag == M + "sSub" and part.tag == M + "sSup":
            sub_source, sup_source = prev, part
        elif prev.tag == M + "sSup" and part.tag == M + "sSub":
            sup_source, sub_source = prev, part
        else:
            return None
        e_el = prev.find(M + "e")
        sub_el = sub_source.find(M + "sub")
        sup_el = sup_source.find(M + "sup")
        return element(
            "sSubSup",
            [
                element("e", list(e_el) if e_el is not None else []),
                element("sub", list(sub_el) if sub_el is not None else []),
                element("sup", list(sup_el) if sup_el is not None else []),
            ],
        )

    def _group_trailing_bracket(result):
        """Gom nhóm ngoặc (...) hoặc [...] ở cuối chuỗi thành một phần tử <m:d>."""
        if not result:
            return False
        close_ch = _node_run_text(result[-1])
        if close_ch not in {")", "]"}:
            return False
        open_ch = "(" if close_ch == ")" else "["
        depth = 1
        open_idx = None
        for idx in range(len(result) - 2, -1, -1):
            txt = _node_run_text(result[idx])
            if txt == close_ch:
                depth += 1
            elif txt == open_ch:
                depth -= 1
                if depth == 0:
                    open_idx = idx
                    break
        if open_idx is None:
            return False
        inner = result[open_idx + 1 : -1]
        del result[open_idx:]
        result.append(
            element(
                "d",
                [
                    element(
                        "dPr",
                        [element("begChr", value=open_ch), element("endChr", value=close_ch)],
                    ),
                    element("e", inner),
                ],
            )
        )
        return True

    def _convert_sequence(nodes):
        result = []
        for child in nodes:
            parts = convert(child)
            for part in parts:
                if _is_empty_script_placeholder(part) and result:
                    merged = _merge_sub_sup(result[-1], part)
                    if merged is not None:
                        result[-1] = merged
                        continue
                    if _group_trailing_bracket(result) or result[-1].tag == M + "d":
                        base = part.find(M + "e")
                        if base is not None:
                            base.append(result.pop())
                            result.append(part)
                            continue
                    text = result[-1].find(M + "t")
                    if (
                        result[-1].tag == M + "r"
                        and text is not None
                        and (text.text or "").isalpha()
                    ):
                        base = part.find(M + "e")
                        if base is not None:
                            base.append(result.pop())
                            result.append(part)
                            continue
                if (
                    result
                    and _is_empty_script_placeholder(result[-1])
                    and _can_attach_prescript_target(part)
                ):
                    pending = result.pop()
                    sub_el = pending.find(M + "sub")
                    sup_el = pending.find(M + "sup")
                    pre_children = [
                        element("sub", list(sub_el) if sub_el is not None else []),
                        element("sup", list(sup_el) if sup_el is not None else []),
                        element("e", [part]),
                    ]
                    result.append(element("sPre", pre_children))
                    continue
                result.append(part)
        return result

    def all_children(node):
        return _convert_sequence(list(node))

    def accented_text(node):
        tag = node.tag.rsplit("}", 1)[-1]
        if tag == "mtext":
            return "".join(node.itertext())
        children = list(node)
        if tag == "mover" and node.get("accent") == "true" and len(children) == 2:
            base = accented_text(children[0])
            accent = {
                "ˋ": "\u0300",
                "ˊ": "\u0301",
                "˘": "\u0306",
                "ˆ": "\u0302",
                "~": "\u0303",
            }.get("".join(children[1].itertext()))
            if base is not None and accent:
                return unicodedata.normalize("NFC", base.replace("ı", "i") + accent)
        return None

    def convert(node):
        tag = node.tag.rsplit("}", 1)[-1]
        children = [child for child in node if "".join(child.itertext()) != "\u2061"]
        if tag in {"annotation", "annotation-xml", "none"}:
            return []
        if tag in {"mi", "mn", "mo", "mtext"}:
            value = node.get("mathvariant", "")
            variant = {"normal": "p", "bold": "b", "bold-italic": "bi"}.get(value)
            script = next(
                (
                    x
                    for x in ("double-struck", "sans-serif", "monospace", "fraktur", "script")
                    if x in value
                ),
                None,
            )
            if script:
                variant = (
                    "bi"
                    if "bold" in value and "italic" in value
                    else ("b" if "bold" in value else "i" if "italic" in value else "p")
                )
            text = "".join(node.itertext())
            if tag == "mtext" or text in {
                "sin",
                "cos",
                "tan",
                "cot",
                "log",
                "ln",
                "lim",
                "max",
                "min",
                "det",
            }:
                variant = variant or "p"
            return [run(text, variant, script)]
        if tag == "mspace":
            return [run(" ")]
        if tag in {"msup", "msub", "msubsup"}:
            if len(children) != (3 if tag == "msubsup" else 2):
                raise AIError("invalid_math", "Chỉ số/số mũ chưa hợp lệ.")
            base_parts = convert(children[0])
            sub_parts = convert(children[1]) if tag != "msup" else []
            sup_parts = convert(children[-1]) if tag != "msub" else []
            if not sub_parts and not sup_parts:
                return base_parts
            parts = [element("e", base_parts)]
            if tag != "msup":
                parts.append(element("sub", sub_parts))
            if tag != "msub":
                parts.append(element("sup", sup_parts))
            return [element({"msup": "sSup", "msub": "sSub", "msubsup": "sSubSup"}[tag], parts)]
        if tag == "mmultiscripts":
            if not children:
                return []
            result_nodes = convert(children[0])
            rest = children[1:]
            split_idx = next(
                (i for i, item in enumerate(rest) if item.tag.rsplit("}", 1)[-1] == "mprescripts"),
                None,
            )
            post_nodes = rest if split_idx is None else rest[:split_idx]
            pre_nodes = [] if split_idx is None else rest[split_idx + 1 :]

            def _pair_script_nodes(items):
                pairs = []
                for idx in range(0, len(items), 2):
                    sub_node = items[idx]
                    sup_node = items[idx + 1] if idx + 1 < len(items) else None
                    pairs.append(
                        (convert(sub_node), convert(sup_node) if sup_node is not None else [])
                    )
                return pairs

            for pre_sub, pre_sup in _pair_script_nodes(pre_nodes):
                if pre_sub or pre_sup:
                    result_nodes = [
                        element(
                            "sPre",
                            [
                                element("sub", pre_sub),
                                element("sup", pre_sup),
                                element("e", result_nodes),
                            ],
                        )
                    ]
            for post_sub, post_sup in _pair_script_nodes(post_nodes):
                if post_sub and post_sup:
                    result_nodes = [
                        element(
                            "sSubSup",
                            [
                                element("e", result_nodes),
                                element("sub", post_sub),
                                element("sup", post_sup),
                            ],
                        )
                    ]
                elif post_sub:
                    result_nodes = [
                        element("sSub", [element("e", result_nodes), element("sub", post_sub)])
                    ]
                elif post_sup:
                    result_nodes = [
                        element("sSup", [element("e", result_nodes), element("sup", post_sup)])
                    ]
            return result_nodes
        if tag in {"msqrt", "mroot"}:
            if tag == "mroot" and len(children) != 2:
                raise AIError("invalid_math", "Căn bậc n trong công thức chưa đủ thành phần.")
            return [
                element(
                    "rad",
                    [
                        element(
                            "radPr", [element("degHide", value="1" if tag == "msqrt" else "0")]
                        ),
                        element("deg", convert(children[1]) if tag == "mroot" else []),
                        element(
                            "e", convert(children[0]) if tag == "mroot" else all_children(node)
                        ),
                    ],
                )
            ]
        if tag == "mfrac":
            if len(children) != 2:
                raise AIError("invalid_math", "Phân số trong công thức chưa đủ tử và mẫu.")
            props = (
                [element("fPr", [element("type", value="noBar")])]
                if node.get("linethickness") in {"0", "0px"}
                else []
            )
            return [
                element(
                    "f",
                    [
                        *props,
                        element("num", convert(children[0])),
                        element("den", convert(children[1])),
                    ],
                )
            ]
        if tag == "mtable":
            rows = [
                element("mr", [element("e", all_children(cell)) for cell in row])
                for row in children
            ]
            return [element("m", rows)]
        if tag in {"mover", "munder", "munderover"}:
            if (text := accented_text(node)) is not None:
                return [run(text, "p")]
            expected_children = 3 if tag == "munderover" else 2
            if len(children) != expected_children:
                raise AIError("invalid_math", "Thành phần trên/dưới trong công thức chưa hợp lệ.")
            symbol = "".join(children[1].itertext())
            if tag in {"mover", "munder"} and symbol in {"⏞", "⏟"}:
                top = tag == "mover"
                return [
                    element(
                        "groupChr",
                        [
                            element(
                                "groupChrPr",
                                [
                                    element("chr", value=symbol),
                                    element("pos", value="top" if top else "bot"),
                                    element("vertJc", value="bot" if top else "top"),
                                ],
                            ),
                            element("e", convert(children[0])),
                        ],
                    )
                ]
            accent_symbol = "".join(children[1].itertext())
            if tag == "mover" and accent_symbol == "‾":
                return [
                    element(
                        "bar",
                        [
                            element("barPr", [element("pos", value="top")]),
                            element("e", convert(children[0])),
                        ],
                    )
                ]
            if tag == "mover" and accent_symbol in {
                "→",
                "¯",
                "ˉ",
                "^",
                "ˆ",
                "~",
                "˜",
                "˙",
                "¨",
                "⏞",
            }:
                norm_chr = {"ˉ": "¯", "˜": "~"}.get(accent_symbol, accent_symbol)
                return [
                    element(
                        "acc",
                        [
                            element("accPr", [element("chr", value=norm_chr)]),
                            element("e", convert(children[0])),
                        ],
                    )
                ]
            base = convert(children[0])
            if tag in {"munder", "munderover"}:
                base = [
                    element("limLow", [element("e", base), element("lim", convert(children[1]))])
                ]
            if tag in {"mover", "munderover"}:
                base = [
                    element("limUpp", [element("e", base), element("lim", convert(children[-1]))])
                ]
            return base
        if tag == "menclose":
            notations = set((node.get("notation") or "box").split())
            pr_items = []
            has_full_box = bool(notations & {"box", "roundedbox", "circle"})
            has_strike = bool(
                notations
                & {"updiagonalstrike", "downdiagonalstrike", "horizontalstrike", "verticalstrike"}
            )
            has_partial_edge = bool(
                notations & {"top", "bottom", "left", "right", "actuarial", "madruwb"}
            )
            if not has_full_box and (has_strike or has_partial_edge):
                keep_top = bool(notations & {"top", "actuarial"})
                keep_bot = bool(notations & {"bottom", "madruwb"})
                keep_left = "left" in notations
                keep_right = bool(notations & {"right", "actuarial", "madruwb"})
                if not keep_top:
                    pr_items.append(element("hideTop", value="1"))
                if not keep_bot:
                    pr_items.append(element("hideBot", value="1"))
                if not keep_left:
                    pr_items.append(element("hideLeft", value="1"))
                if not keep_right:
                    pr_items.append(element("hideRight", value="1"))
            if "horizontalstrike" in notations:
                pr_items.append(element("strikeH", value="1"))
            if "verticalstrike" in notations:
                pr_items.append(element("strikeV", value="1"))
            if "updiagonalstrike" in notations:
                pr_items.append(element("strikeBLTR", value="1"))
            if "downdiagonalstrike" in notations:
                pr_items.append(element("strikeTLBR", value="1"))
            box_children = [element("borderBoxPr", pr_items)] if pr_items else []
            box_children.append(element("e", all_children(node)))
            return [element("borderBox", box_children)]
        if tag == "mphantom":
            # mhchem dùng phantom chỉ để căn chỉ số; không xuất chữ X giữ chỗ.
            return []
        if tag in {"math", "semantics", "mrow", "mstyle", "mpadded"}:
            if (
                tag == "mrow"
                and len(children) >= 2
                and (children[0].get("fence") == "true" or children[-1].get("fence") == "true")
            ):
                left_fenced = children[0].get("fence") == "true"
                right_fenced = children[-1].get("fence") == "true"
                start_idx = 1 if left_fenced else 0
                end_idx = -1 if right_fenced else len(children)
                inside = children[start_idx:end_idx]
                beg_chr = "".join(children[0].itertext()) if left_fenced else ""
                end_chr = "".join(children[-1].itertext()) if right_fenced else ""
                return [
                    element(
                        "d",
                        [
                            element(
                                "dPr",
                                [
                                    element("begChr", value=beg_chr),
                                    element("endChr", value=end_chr),
                                ],
                            ),
                            element("e", _convert_sequence(inside)),
                        ],
                    )
                ]
            return all_children(node)
        raise AIError("unsupported_math", "Word chưa chuyển được ký hiệu MathML: " + tag)

    return element("oMath", convert(root))

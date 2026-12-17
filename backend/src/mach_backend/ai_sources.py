"""Tham chiếu nguồn dùng chung cho các thao tác AI."""

import math
import re
import unicodedata
from collections import Counter
from collections.abc import Mapping, Sequence
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import Field, TypeAdapter, ValidationError

from mach_backend.ai_contract import (
    AIError,
    ContractModel,
    Locator,
    Revision,
    SourceFragment,
    SourceId,
    validate_locator,
)
from mach_backend.curriculum_sources import (
    CITABLE_LICENSE_STATUSES,
    read_usable_curriculum_source,
)
from mach_backend.hybrid_retrieval import (
    extract_vi_content_tokens,
    normalize_vi_search,
    strip_vi_light_collocations,
)
from mach_backend.lesson_catalog import lesson_catalog
from mach_backend.local_documents import parse_page_range

type WireUUID = Annotated[UUID, Field(strict=False)]
source_id_adapter = TypeAdapter(SourceId)
type SourceKey = tuple[SourceId, Locator]


class SelectedSource(ContractModel):
    sourceId: SourceId
    sourceVersion: Revision
    locator: Locator

    @property
    def key(self) -> SourceKey:
        return self.sourceId, self.locator


class SourceSelection(ContractModel):
    consent: bool = False
    sources: Annotated[list[SelectedSource], Field(max_length=12)] = Field(default_factory=list)
    requireEvidence: bool = False


def selected_source_keys(request: SourceSelection) -> tuple[SourceKey, ...]:
    if not request.consent:
        raise AIError("consent_required", "Xác nhận dùng AI trước khi gửi.")
    keys = tuple(source.key for source in request.sources)
    if len(set(keys)) != len(keys):
        raise AIError("invalid_locator", "Vị trí nguồn bị chọn trùng.")
    for _, locator in keys:
        validate_locator(locator)
    if request.requireEvidence and not keys:
        raise AIError("missing_source", "Chọn nguồn trước khi yêu cầu kết quả có căn cứ.")
    return keys


def read_selected_sources(
    owner_id: str, request: SourceSelection, sources: tuple[SourceFragment, ...]
) -> tuple[SourceFragment, ...]:
    selected = []
    for choice in request.sources:
        matches = [
            source
            for source in sources
            if source.ownerId == owner_id and (source.sourceId, source.locator) == choice.key
        ]
        if len(matches) != 1:
            raise AIError("source_not_found", "Không tìm thấy đoạn nguồn đã chọn.")
        if matches[0].sourceVersion != choice.sourceVersion:
            raise AIError("stale_snapshot", "Nguồn đã đổi. Hãy tải lại.")
        selected.append(matches[0])
    return tuple(selected)


def has_citable_sources(sources: Sequence[SourceFragment]) -> bool:
    """Trả về True khi danh sách có ít nhất một trang tài liệu thật được phép trích dẫn."""
    return any(source.sourceKind == "document_page" for source in sources)


def workspace_document_pages(doc: Mapping[str, Any]) -> list[dict[str, Any]]:
    pages = doc.get("pages")
    if not isinstance(pages, list) or not pages:
        return [
            {"number": doc.get("page") or doc.get("pageNumber") or 1, "text": doc.get("text", "")}
        ]
    if not doc.get("fullBookIndexed"):
        return pages
    # Bàn soạn lưu từng chunk của sách thành một mục pages, cùng số trang PDF.
    grouped: dict[int, dict[str, Any]] = {}
    for chunk in pages:
        if not isinstance(chunk, dict) or type(number := chunk.get("number")) is not int:
            continue
        if number not in grouped:
            grouped[number] = dict(chunk)
            continue
        page = grouped[number]
        page["text"] = "\n\n".join(filter(None, (page.get("text"), chunk.get("text"))))
        for flag in ("needsOCR", "needsReview", "uncertain"):
            if chunk.get(flag):
                page[flag] = True
    return list(grouped.values())


_TOKEN_RE = re.compile(r"[0-9a-z]+")
_MIN_BM25_SCORE = 1e-6
_MIN_TRIGRAM_HIGH = 0.45


def is_teacher_owned_source(doc: dict[str, Any]) -> bool:
    """Trả về True nếu tài liệu do giáo viên tự tải/soạn, loại bỏ mẫu/SGK/cộng đồng."""
    if not isinstance(doc, dict):
        return False
    return not (
        doc.get("catalog") is True
        or doc.get("sample") is True
        or doc.get("sourceOrigin") in {"lesson_catalog", "community"}
        or bool(doc.get("communityToken"))
    )


def classify_question_grounding(
    question: Mapping[str, Any],
    exam: Mapping[str, Any] | None = None,
) -> Literal["grounded_quote", "catalog_outcome", "generated"]:
    """Phân loại mức độ bám nguồn câu hỏi: grounded_quote / catalog_outcome / generated."""
    if not isinstance(question, Mapping):
        return "generated"

    docs_by_id: dict[str, Mapping[str, Any]] = {}
    if isinstance(exam, Mapping) and isinstance(exam.get("docs"), Sequence):
        for doc in exam["docs"]:
            if not isinstance(doc, Mapping):
                continue
            for field in ("id", "sourceId"):
                raw_id = doc.get(field)
                if raw_id is not None and str(raw_id).strip():
                    docs_by_id[str(raw_id).strip()] = doc

    def _is_catalog_entry(entry: Any) -> bool:
        return isinstance(entry, Mapping) and (
            entry.get("catalog") is True
            or entry.get("sample") is True
            or entry.get("sourceOrigin") == "lesson_catalog"
        )

    raw_src = question.get("source")
    src_obj: Mapping[str, Any] = raw_src if isinstance(raw_src, Mapping) else {}
    raw_evidence = question.get("evidence")
    ev_list = (
        [ev for ev in raw_evidence if isinstance(ev, Mapping)]
        if isinstance(raw_evidence, Sequence) and not isinstance(raw_evidence, (str, bytes))
        else []
    )

    ref_doc_ids: list[str] = []
    for candidate in (
        src_obj.get("docId"),
        src_obj.get("sourceId"),
        src_obj.get("id"),
        question.get("sourceId"),
        question.get("docId"),
    ):
        val = str(candidate or "").strip()
        if val and val not in ref_doc_ids:
            ref_doc_ids.append(val)
    for ev in ev_list:
        for candidate in (ev.get("sourceId"), ev.get("docId")):
            val = str(candidate or "").strip()
            if val and val not in ref_doc_ids:
                ref_doc_ids.append(val)

    if (
        _is_catalog_entry(question)
        or _is_catalog_entry(src_obj)
        or any(_is_catalog_entry(ev) for ev in ev_list)
    ):
        return "catalog_outcome"

    catalog_ids = {
        str(col.get("id") or "").strip()
        for col in lesson_catalog()
        if isinstance(col, Mapping) and col.get("id")
    }
    for ref_id in ref_doc_ids:
        ref_doc = docs_by_id.get(ref_id)
        if ref_doc is not None:
            if _is_catalog_entry(ref_doc):
                return "catalog_outcome"
        elif ref_id in catalog_ids:
            return "catalog_outcome"

    if str(question.get("outcome") or src_obj.get("outcome") or "").strip():
        return "catalog_outcome"

    has_ev_quote = any(
        isinstance(ev.get("quote"), str) and bool(ev["quote"].strip()) for ev in ev_list
    )
    has_src_quote = isinstance(src_obj.get("quote"), str) and bool(src_obj["quote"].strip())
    has_q_quote_str = isinstance(question.get("quote"), str) and bool(question["quote"].strip())
    has_q_quote_flag = question.get("quote") is True and bool(ref_doc_ids or ev_list)
    if has_ev_quote or has_src_quote or has_q_quote_str or has_q_quote_flag:
        return "grounded_quote"
    return "generated"


def _normalize_search_text(value: str) -> str:
    return normalize_vi_search(value)


def _fragment_text(fragment: Any) -> str:
    if isinstance(fragment, SourceFragment):
        return fragment.text
    if isinstance(fragment, dict):
        parts: list[str] = []
        for key in (
            "name",
            "title",
            "topic",
            "text",
            "excerpt",
            "content",
            "passage",
            "sourceText",
        ):
            val = fragment.get(key)
            if isinstance(val, str) and val.strip():
                parts.append(val)
        return "\n".join(parts)
    if isinstance(fragment, str):
        return fragment
    text = getattr(fragment, "text", None)
    return str(text) if isinstance(text, str) else ""


def _char_trigrams(normalized_text: str) -> Counter[str]:
    compact = re.sub(r"\s+", " ", normalized_text).strip()
    if not compact:
        return Counter()
    if len(compact) < 3:
        return Counter({compact: 1})
    return Counter(compact[i : i + 3] for i in range(len(compact) - 2))


def _cosine_sim(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    dot = sum(val * b.get(key, 0) for key, val in a.items())
    if dot <= 0:
        return 0.0
    norm_a = math.sqrt(sum(v * v for v in a.values()))
    norm_b = math.sqrt(sum(v * v for v in b.values()))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def rank_source_fragments(
    query: str,
    fragments: Sequence[Any],
    top_k: int = 8,
) -> list[Any]:
    """Xếp hạng lai thuần Python: 0.6 BM25 không dấu + 0.4 cosine char-trigram."""
    items = list(fragments)
    limit = max(0, int(top_k))
    if not items or limit == 0:
        return []
    q_norm = _normalize_search_text(query).strip()
    if not q_norm:
        return items[:limit]

    q_tokens = extract_vi_content_tokens(
        _TOKEN_RE.findall(_normalize_search_text(strip_vi_light_collocations(query)))
    )
    if not q_tokens:
        return []
    q_trigrams = _char_trigrams(q_norm)

    raw_frags = [_fragment_text(frag) for frag in items]
    doc_norms = [_normalize_search_text(txt) for txt in raw_frags]
    doc_tokens = [
        _TOKEN_RE.findall(_normalize_search_text(strip_vi_light_collocations(txt)))
        for txt in raw_frags
    ]
    doc_trigrams = [_char_trigrams(txt) for txt in doc_norms]

    n_docs = len(items)
    avgdl = sum(len(toks) for toks in doc_tokens) / max(1, n_docs)
    df: Counter[str] = Counter()
    for toks in doc_tokens:
        for tok in set(toks):
            df[tok] += 1

    k1 = 1.5
    b = 0.75
    bm25_scores: list[float] = []
    for toks in doc_tokens:
        if not q_tokens or not toks:
            bm25_scores.append(0.0)
            continue
        tf = Counter(toks)
        dl = len(toks)
        score = 0.0
        for tok in q_tokens:
            freq = tf.get(tok, 0)
            if freq <= 0:
                continue
            n_df = df.get(tok, 0)
            idf = math.log((n_docs - n_df + 0.5) / (n_df + 0.5) + 1.0)
            denom = freq + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))
            score += idf * (freq * (k1 + 1.0)) / denom
        bm25_scores.append(score)

    max_bm25 = max(bm25_scores) if bm25_scores else 0.0
    tri_scores = [_cosine_sim(q_trigrams, doc_trigrams[idx]) for idx in range(n_docs)]
    eligible = [
        idx
        for idx in range(n_docs)
        if (
            bm25_scores[idx] >= _MIN_BM25_SCORE
            or q_norm in doc_norms[idx]
            or tri_scores[idx] >= _MIN_TRIGRAM_HIGH
        )
    ]
    if not eligible:
        return []

    def _hybrid_key(idx: int) -> tuple[float, int]:
        bm25_norm = (bm25_scores[idx] / max_bm25) if max_bm25 > 0.0 else 0.0
        combined = 0.6 * bm25_norm + 0.4 * tri_scores[idx]
        return (-combined, idx)

    eligible.sort(key=_hybrid_key)
    return [items[idx] for idx in eligible[:limit]]


def workspace_page_sources(
    exam,
    owner_id: str,
    keys: tuple[SourceKey, ...],
    db,
    *,
    teacher_files_only: bool = False,
    reject_non_teacher: bool = False,
):
    """Resolve selected pages from the current exam snapshot."""
    chosen = {
        (str(source_id), locator.index) for source_id, locator in keys if locator.kind == "page"
    }
    if not chosen:
        return ()
    catalog = {collection["id"]: collection for collection in lesson_catalog()}
    sources = []
    skipped_non_teacher = False
    for doc in exam.get("docs", []):
        doc_id = doc.get("id")
        if not any(source_id == doc_id for source_id, _ in chosen):
            continue
        if teacher_files_only and not is_teacher_owned_source(doc):
            skipped_non_teacher = True
            if reject_non_teacher:
                raise AIError(
                    "strict_source_policy",
                    "Đề đang bật chế độ chỉ bám tài liệu giáo viên tải lên.",
                    http_status=400,
                )
            continue
        license_status = (
            str(doc.get("licenseStatus") or doc.get("license_status") or "allowed")
            .strip()
            .casefold()
        )
        if (
            license_status in {"restricted", "pending_review"}
            or license_status not in CITABLE_LICENSE_STATUSES
        ):
            raise AIError(
                "source_license_restricted",
                "Nguồn chưa có quyền dùng cho AI hoặc đang bị hạn chế.",
                http_status=403,
            )
        candidate_source_ids = [
            doc.get("id"),
            doc.get("curriculumSourceId"),
            doc.get("originSourceId"),
            doc.get("curriculumId"),
        ]
        if db is not None:
            for cand_id in candidate_source_ids:
                if not cand_id:
                    continue
                try:
                    row = db.execute(
                        "SELECT license_status FROM curriculum_sources WHERE id = ?",
                        (str(cand_id),),
                    ).fetchone()
                    if row is not None:
                        ref_status = (
                            str(row[0] if not isinstance(row, dict) else row["license_status"])
                            .strip()
                            .casefold()
                        )
                        if ref_status not in CITABLE_LICENSE_STATUSES:
                            raise AIError(
                                "source_license_restricted",
                                "Nguồn chưa có quyền dùng cho AI hoặc đang bị hạn chế.",
                                http_status=403,
                            )
                except Exception as exc:
                    if isinstance(exc, AIError):
                        raise
        collection = catalog.get(doc_id)
        saved_pages = doc.get("pages") or []
        doc_version = doc.get("version", 1)
        edited_copy = (
            doc.get("catalog") is True
            and type(doc_version) is int
            and doc_version > 1
            and any(page.get("method") == "manual" for page in saved_pages)
        )
        if doc.get("personalLesson") is True:
            record = read_usable_curriculum_source(db, owner_id, doc_id)
            version = record.updated_at
            if doc_version != version:
                raise AIError("stale_snapshot", "Học liệu cá nhân đã đổi. Hãy chọn lại bài.")
            pages = [{"number": 1, "text": record.content_excerpt}]
        elif edited_copy or collection is None:
            if not edited_copy and doc.get("catalog") is True:
                raise AIError("source_not_found", "Học liệu đã chọn không còn trong thư viện.")
            pages = workspace_document_pages(doc)
            version = doc.get("version", 1)
        else:
            if doc.get("version", 1) != collection["version"]:
                raise AIError("stale_snapshot", "Học liệu đã đổi. Hãy chọn lại bài trong thư viện.")
            pages = [
                {
                    "number": lesson["number"],
                    "text": (
                        f"Bài {lesson['number']}. {lesson['title']}\n{lesson['text']}\n"
                        f"Mục tiêu: {lesson['outcome']}"
                    ),
                }
                for lesson in collection["lessons"]
            ]
            version = collection["version"]
        selected_pages: set[int] | None = None
        chapter_titles = doc.get("selectedChapters")
        if chapter_titles:
            if not isinstance(chapter_titles, list) or not all(
                isinstance(t, str) for t in chapter_titles
            ):
                raise AIError("invalid_source", "Phạm vi chương không hợp lệ.")
            chapter_map = {ch.get("title"): ch for ch in doc.get("chapters", [])}
            selected_pages = set()
            for title in chapter_titles:
                chapter = chapter_map.get(title, {})
                start, end = chapter.get("pageStart"), chapter.get("pageEnd")
                if type(start) is not int or type(end) is not int or not 1 <= start <= end <= 2000:
                    raise AIError("invalid_source", "Chưa xác định đúng trang của chương đã chọn.")
                selected_pages.update(range(start, end + 1))
            readable = {
                p.get("number")
                for p in pages
                if isinstance(text := p.get("text"), str)
                and text.strip()
                and not p.get("needsOCR")
                and not p.get("needsReview")
            }
            missing_pages = sorted(selected_pages - readable)
            if missing_pages:
                missing_label = ", ".join(str(n) for n in missing_pages[:20])
                if len(missing_pages) > 20:
                    missing_label += f" và {len(missing_pages) - 20} trang khác"
                raise AIError(
                    "invalid_source",
                    f"Chưa đọc đủ các chương đã chọn: còn {len(missing_pages)} trang "
                    f"({missing_label}). Đọc hoặc đối chiếu các trang còn thiếu "
                    "trước khi sinh đề; các chương khác không cần đọc.",
                )
        if is_teacher_owned_source(doc):
            raw_selected = doc.get("selectedPages")
            if isinstance(raw_selected, (list, tuple, set)) and raw_selected:
                parsed_selected = {
                    int(n)
                    for n in raw_selected
                    if isinstance(n, int) and not isinstance(n, bool) and int(n) >= 1
                }
                if parsed_selected:
                    selected_pages = (
                        parsed_selected
                        if selected_pages is None
                        else selected_pages & parsed_selected
                    )
            elif isinstance(raw_selected, str) and raw_selected.strip():
                parsed_selected = set(parse_page_range(raw_selected))
                if parsed_selected:
                    selected_pages = (
                        parsed_selected
                        if selected_pages is None
                        else selected_pages & parsed_selected
                    )
            raw_pages_map = exam.get("assistantSourcePages")
            if isinstance(raw_pages_map, Mapping) and doc_id in raw_pages_map:
                raw_asp = raw_pages_map.get(doc_id)
                if raw_asp is not None and not isinstance(raw_asp, bool):
                    parsed_asp = set(parse_page_range(raw_asp))
                    if parsed_asp:
                        selected_pages = (
                            parsed_asp if selected_pages is None else (selected_pages & parsed_asp)
                        )
        if selected_pages is not None and any(
            source_id == doc_id and idx not in selected_pages for source_id, idx in chosen
        ):
            raise AIError(
                "invalid_source",
                "Trang nguồn nằm ngoài phạm vi trang giáo viên đã chọn.",
                http_status=400,
            )
        for page in pages:
            number = page.get("number")
            if type(number) is not int or (doc_id, number) not in chosen:
                continue
            text = page.get("text")
            if page.get("needsOCR") or page.get("needsReview") or page.get("uncertain"):
                raise AIError(
                    "invalid_source",
                    f"Trang {number} của tài liệu {doc.get('name', doc_id)} chưa được "
                    "đọc hoặc đối chiếu đầy đủ. Mở nguồn, đọc lại tài liệu hoặc sửa "
                    "và lưu bản đối chiếu trước khi dùng AI.",
                )
            if not isinstance(text, str) or not text.strip():
                raise AIError("invalid_source", "Trang nguồn không có văn bản hợp lệ.")
            text = unicodedata.normalize("NFC", text)
            if len(text) > 12000:
                raise AIError(
                    "source_limit",
                    f"Trang {number} vượt 12.000 ký tự. Chọn đoạn liên quan hoặc tách "
                    "nội dung thành các trang nhỏ hơn; chưa gửi trang này cho AI.",
                )
            try:
                sources.append(
                    SourceFragment(
                        ownerId=owner_id,
                        sourceId=source_id_adapter.validate_python(doc_id),
                        sourceVersion=version,
                        locator=Locator(kind="page", index=number),
                        text=text,
                        sourceKind=(
                            "document_page"
                            if edited_copy and page.get("method") == "manual"
                            else "curriculum_catalog"
                            if (
                                collection is not None
                                or doc.get("catalog") is True
                                or doc.get("sourceOrigin") == "lesson_catalog"
                            )
                            else "document_page"
                        ),
                    )
                )
            except (ValidationError, ValueError):
                raise AIError("invalid_source", "Trang nguồn đang lưu không hợp lệ.") from None
    if teacher_files_only and skipped_non_teacher and not sources:
        raise AIError(
            "strict_source_policy",
            "Đề đang bật chế độ chỉ bám tài liệu giáo viên tải lên.",
            http_status=400,
        )
    if sum(len(source.text) for source in sources) > 12000:
        raise AIError("source_limit", "Chọn các trang có tổng cộng tối đa 12.000 ký tự.")
    return tuple(sources)

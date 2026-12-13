import asyncio
import json
from copy import deepcopy

from mach_backend.studio_artifacts import (
    STUDIO_FACT_CHAR_BUDGET,
    STUDIO_MAX_FACTS,
    _generate_via_ai,
    _select_studio_facts,
)


def fact(source, page, text):
    return {
        "sourceId": source,
        "sourceVersion": 1,
        "page": page,
        "text": text,
        "pageText": text,
        "heading": "Nội dung",
    }


def test_balances_sources_and_late_pages_and_prioritizes_requested_topic():
    facts = [fact("book", i, f"Kiến thức trang {i} cần đọc để soạn bài.") for i in range(1, 134)]
    facts += [fact("other", 99, "Đạo hàm hàm số và quy tắc tính đạo hàm.")]
    original = deepcopy(facts)
    chosen = _select_studio_facts(facts, "Đạo hàm hàm số")
    assert any(f["sourceId"] == "other" for f in chosen[:2])
    assert any(f["page"] == 133 for f in chosen)
    assert len(chosen) <= STUDIO_MAX_FACTS
    assert (
        len(
            json.dumps(
                [{k: v for k, v in f.items() if k != "pageText"} for f in chosen],
                ensure_ascii=False,
            )
        )
        <= STUDIO_FACT_CHAR_BUDGET
    )
    assert facts == original


def test_model_gets_late_source_and_grounding_uses_same_selection():
    facts = [fact("a", i, f"Nội dung đầu trang {i} về hình học và số học.") for i in range(1, 110)]
    facts += [fact("b", 100, "Đạo hàm của hàm hằng bằng không tại mọi điểm.")]
    sources = [{"sourceId": "a"}, {"sourceId": "b"}]

    async def agent(_purpose, body):
        request = json.loads(body["messages"][1]["content"])
        assert all("pageText" not in f for f in request["facts"])
        assert request["sourceCoverage"]["limited"] is True
        selected = next(f for f in request["facts"] if f["sourceId"] == "b")
        return {
            "content": json.dumps(
                {
                    "items": [
                        {
                            "front": "Đạo hàm hàm hằng?",
                            "back": "Bằng không.",
                            "sourceId": "b",
                            "page": 100,
                            "quote": selected["text"],
                        }
                    ]
                }
            )
        }

    result = asyncio.run(
        _generate_via_ai(
            agent, kind="flashcards", title="Đạo hàm", sources_meta=sources, facts=facts, count=1
        )
    )
    assert result["items"][0]["sourceVersion"] == 1
    assert sources[1]["includedFactCount"] >= 1


def test_unread_payload_is_bounded_and_does_not_truncate_formulas():
    import pytest

    from mach_backend.ai_contract import AIError

    long_text = "Công thức $x^2+y^2$ " * 3000
    with pytest.raises(AIError) as error:
        _select_studio_facts([fact("large", 1, long_text)], "Toán")
    assert error.value.code == "source_limit"
    small = fact("small", 2, "Công thức $x^2+y^2=1$ giữ nguyên khi chọn nguồn.")
    assert _select_studio_facts([fact("large", 1, long_text), small], "Toán") == [small]


def test_quotation_from_unsent_page_is_rejected():
    import pytest

    from mach_backend.ai_contract import AIError

    facts = [fact("a", i, f"Kiến thức trang {i} liên quan đến bài học.") for i in range(1, 200)]

    async def agent(_purpose, body):
        sent = json.loads(body["messages"][1]["content"])["facts"]
        pages = {f["page"] for f in sent}
        unseen = next(f for f in facts if f["page"] not in pages)
        return {
            "content": json.dumps(
                {
                    "items": [
                        {
                            "front": "Hỏi?",
                            "back": "Đáp.",
                            "sourceId": "a",
                            "page": unseen["page"],
                            "quote": unseen["text"],
                        }
                    ]
                }
            )
        }

    with pytest.raises(AIError) as error:
        asyncio.run(
            _generate_via_ai(
                agent,
                kind="flashcards",
                title="Đề cương",
                sources_meta=[{"sourceId": "a"}],
                facts=facts,
                count=1,
            )
        )
    assert error.value.code == "source_quote_unverified"


def test_quote_hidden_elsewhere_on_selected_page_is_not_accepted():
    import pytest

    from mach_backend.ai_contract import AIError
    from mach_backend.studio_artifacts import _ground_generated_items

    selected = fact("a", 1, "Đây là câu đã gửi cho AI làm căn cứ.")
    selected["pageText"] += " Câu khác chưa gửi cho AI ở cùng trang."
    payload = {
        "items": [
            {
                "front": "Hỏi?",
                "back": "Đáp.",
                "sourceId": "a",
                "page": 1,
                "quote": "Câu khác chưa gửi cho AI ở cùng trang.",
            }
        ]
    }
    with pytest.raises(AIError) as error:
        _ground_generated_items("flashcards", payload, [selected])
    assert error.value.code == "source_quote_unverified"

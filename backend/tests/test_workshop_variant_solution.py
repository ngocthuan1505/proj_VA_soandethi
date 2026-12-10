from copy import deepcopy

from mach_backend.local_documents import exam_variant, preview_exam_variant


def test_variant_102_keeps_teacher_comparison_on_same_option_and_preserves_source():
    q = {
        "id": "one",
        "v": 3,
        "type": "mcq",
        "stem": "Tính tổng.",
        "options": ["5", "6", "7", "8"],
        "answer": 0,
        "independentCheck": {
            "answer": 0,
            "solution": "Chọn A.",
            "matched": True,
            "optionVerdicts": [
                {"option": "A", "verdict": "correct"},
                "incorrect",
                "incorrect",
                "incorrect",
            ],
        },
    }
    exam = {
        "title": "Toán",
        "variantCode": "108",
        "examCode": "108",
        "questions": [q, {**q, "id": "two"}],
        "history": [{"revision": 2}],
    }
    source = deepcopy(exam)
    cfg = {"questionIds": ["one", "two"], "offset": 1, "shuffleOptions": True}
    variant = exam_variant(exam, cfg)
    current = next(item for item in variant["questions"] if item["id"] == "one")
    check = current["independentCheck"]
    assert current["options"][current["answer"]] == "5"
    assert current["answer"] == check["answer"] == 2
    assert check["optionVerdicts"][2] == {"option": "C", "verdict": "correct"}
    assert "A→C" in current["variantOptionNote"]
    assert variant["variantCode"] == variant["examCode"] == "102"
    assert (
        preview_exam_variant({"exam": exam, "variant": cfg})["questionMappings"][1]["questionId"]
        == "one"
    )
    assert exam == source

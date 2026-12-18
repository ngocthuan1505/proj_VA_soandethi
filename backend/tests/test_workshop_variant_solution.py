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


def test_variant_comparison_matches_javascript_for_legacy_answer_shapes():
    import json
    import subprocess
    from pathlib import Path

    from mach_backend.local_documents import remap_variant_comparison

    checks = [
        {"answer": 0, "answerIndex": 0, "correctAnswer": "A"},
        {"answer": "a)", "answerIndex": "0", "correctAnswer": ["A", "C"]},
        {"answer": [0, 2], "correctAnswer": "A và C"},
        {
            "answer": 1,
            "optionVerdicts": [{"option": "c)", "label": "C", "verdict": "correct"}, "wrong"],
        },
        {"answer": 2, "optionVerdicts": {"a)": "right", "2": "wrong", "note": "Giữ nguyên"}},
        {"answer": 0.0, "answerIndex": 2.0, "correctAnswer": [0.0, 2.0]},
        {"answer": [True, False, True, False], "correctAnswer": [False, True, False, True]},
    ]
    root = Path(__file__).resolve().parents[2]
    script = """
import {shuffleQuestionOptions} from './assets/ui/exam-shuffle.js';
const checks=JSON.parse(process.argv[1]);
console.log(JSON.stringify(checks.map((check,i)=>{
 const q={type:i===checks.length-1?'truefalse':'mcq',stem:'Tính tổng.',
 options:['Một','Hai','Ba','Bốn'],truthValues:[true,false,true,false],
 answer:0,independentCheck:check};
 const result=shuffleQuestionOptions(q,()=>0);
 return {order:result.question.options.map(x=>q.options.indexOf(x)),
 check:result.question.independentCheck};
})));
"""
    expected = json.loads(
        subprocess.check_output(
            ["node", "--input-type=module", "-e", script, json.dumps(checks)],
            cwd=root,
            encoding="utf-8",
        )
    )
    assert expected[0]["check"] == {"answer": 3, "answerIndex": 3, "correctAnswer": "D"}
    assert expected[2]["check"]["correctAnswer"] == "B, D"
    original = deepcopy(checks)
    for index, (check, reference) in enumerate(zip(checks, expected, strict=True)):
        question = {
            "type": "truefalse" if index == len(checks) - 1 else "mcq",
            "independentCheck": check,
        }
        remap_variant_comparison(question, reference["order"], list("ABCD"))
        assert question["independentCheck"] == reference["check"]
    assert checks == original

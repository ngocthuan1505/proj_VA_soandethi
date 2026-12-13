"""Kiểm thử Wave 6 cho chia sẻ, nhân bản, Word/OMML, HTML, Moodle XML và OMR."""

from __future__ import annotations

import base64
import io
import json
from uuid import uuid4
from xml.etree import ElementTree as ET

import pytest
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.ai_contract import AIError, normalize_question_type
from mach_backend.ai_questions import evaluate_independent_check, saved_answer
from mach_backend.export_assets import normalize_latex_for_katex, render_assets
from mach_backend.local_documents import (
    describe_variant_option_mapping,
    exam_html,
    rich,
    shuffle_variant_question,
)
from mach_backend.math_word import M, omml
from mach_backend.moodle_export import _text_to_moodle_html, export_exam_moodle_xml
from mach_backend.omr_sheet import (
    _extract_short_chars,
    _extract_truefalse_values,
    classify_omr_questions,
    render_omr_sheet_html,
)
from mach_backend.share_snapshot import rich_copy, snapshot
from mach_backend.team_workspace import create_team_app
from mach_backend.tnmaker_export import _mcq_keys_for_exam, export_tnmaker_pack
from mach_backend.word_export import (
    WordWriter,
    build_choice_track_plan,
    build_passages_catalog,
    math_parts,
    math_tokens,
    resolve_question_passage,
)

ORIGIN = {"Origin": "http://testserver"}
PASSWORD = "mat-khau-chi-dung-test"


def _png_data_uri(color: tuple[int, int, int] = (20, 90, 160)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (24, 16), color).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _base_exam() -> dict:
    return {
        "id": str(uuid4()),
        "revision": 2,
        "title": "ĐỀ KIỂM TRA WAVE 6",
        "department": "Sở GD&ĐT Thử nghiệm",
        "school": "THPT Thử nghiệm",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "quote": {"text": "", "chosen": None, "versions": []},
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "stem": "Giá trị của 1 + 1 bằng bao nhiêu?",
                "points": 1.0,
                "options": ["1", "2", "3", "4"],
                "answer": 1,
                "answerKnown": True,
            }
        ],
    }


@pytest.mark.parametrize(
    ("raw_type", "expected"),
    [
        (None, "mcq"),
        ("", "mcq"),
        ("multiple_choice", "mcq"),
        ("true_false", "truefalse"),
        ("short_answer", "short"),
        ("essay", "essay"),
        ("custom_unknown", "custom_unknown"),
    ],
)
def test_normalize_question_type_aliases(raw_type, expected):
    assert normalize_question_type(raw_type) == expected


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ({"type": "short_answer", "answer": 42}, "42"),
        ({"type": "short", "answer": 3.5}, "3.5"),
        ({"type": "short", "answer": 0, "answerKnown": True}, "0"),
        ({"type": "short", "answerText": 0}, "0"),
    ],
)
def test_saved_answer_accepts_numeric_short_values(question, expected):
    assert saved_answer(question) == expected


def test_saved_answer_legacy_short_zero_still_raises():
    with pytest.raises(AIError):
        saved_answer({"type": "short", "answer": 0})


def test_saved_answer_incomplete_truefalse_and_ind_check_alias():
    assert saved_answer({"type": "true_false", "truthValues": [True, None, False, None]}) is None
    verdict = evaluate_independent_check(
        q_type="true_false",
        saved_ans=(True, False, True, False),
        checked_ans=(True, False, True, False),
        solution="Kiểm tra 4 mệnh đề khớp hoàn toàn.",
    )
    assert verdict.verdict == "matched"


def test_tnmaker_export_handles_type_aliases(tmp_path):
    exam = _base_exam()
    exam["questions"][0]["type"] = "multiple_choice"
    exam["questions"].append(
        {"id": str(uuid4()), "type": "short_answer", "stem": "Ngắn", "answerText": "5"}
    )
    keys = _mcq_keys_for_exam(exam)
    assert keys == [(1, "B")]
    pack = export_tnmaker_pack({"exam": exam, "codes": ["101"]}, tmp_path)
    assert pack["filename"].endswith(".zip")


def test_share_snapshot_preserves_image_node_and_code_mark():
    img_uri = _png_data_uri()
    copied = rich_copy(
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "x = 1", "marks": [{"type": "code"}]},
                        {
                            "type": "image",
                            "attrs": {"src": img_uri, "alt": "Hình", "width": "60%"},
                        },
                    ],
                }
            ],
        }
    )
    nodes = copied["content"][0]["content"]
    assert nodes[0]["marks"] == [{"type": "code"}]
    assert nodes[1]["type"] == "image"
    assert nodes[1]["attrs"]["src"].startswith("data:image/png;base64,")
    assert nodes[1]["attrs"]["width"] == "60%"

    with pytest.raises(AIError):
        rich_copy(
            {
                "type": "doc",
                "content": [
                    {"type": "image", "attrs": {"src": "https://evil.example/a.png"}},
                ],
            }
        )


def test_share_snapshot_preserves_table_image_and_doc_cells():
    img_uri = _png_data_uri((180, 40, 20))
    exam = _base_exam()
    exam["questions"][0]["tables"] = [
        {
            "caption": "Bảng hỗn hợp",
            "headers": ["Cột 1", "Cột 2"],
            "rows": [
                [
                    {"src": img_uri, "caption": "Ảnh ô"},
                    {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {"type": "text", "text": "Ô rich", "marks": [{"type": "bold"}]}
                                ],
                            }
                        ],
                    },
                ]
            ],
        }
    ]
    snap = snapshot(exam, False)
    row0 = snap["questions"][0]["tables"][0]["rows"][0]
    assert row0[0]["data"].startswith("data:image/png;base64,")
    assert row0[1]["type"] == "doc"


def test_share_snapshot_preserves_metadata_and_quote_chosen():
    exam = _base_exam()
    exam["dataTitle"] = "Bảng dân số"
    exam["dataChartTitle"] = "Biểu đồ dân số"
    exam["dataHeaders"] = ["Năm", "Triệu người"]
    exam["data"] = [{"id": "d1", "label": "2024", "value": 100}]
    exam["questions"][0]["rule"] = "max"
    exam["quote"] = {"text": "Ngữ liệu hay", "chosen": "Nguồn A", "versions": ["Bản nháp"]}

    snap = snapshot(exam, False)
    assert snap["department"] == "Sở GD&ĐT Thử nghiệm"
    assert snap["dataTitle"] == "Bảng dân số"
    assert snap["dataChartTitle"] == "Biểu đồ dân số"
    assert snap["dataHeaders"] == ["Năm", "Triệu người"]
    assert snap["quote"]["chosen"] == "Nguồn A"


def test_share_snapshot_drops_quote_chosen_when_text_empty():
    exam = _base_exam()
    exam["quote"] = {"text": "   ", "chosen": "Không được giữ"}
    snap = snapshot(exam, False)
    assert snap["quote"]["chosen"] is None


def test_share_snapshot_preserves_scoring_lock_pointsq4_and_passage_fields():
    doc = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Ngữ liệu"}]}],
    }
    exam = _base_exam()
    exam["questions"] = [
        {
            "id": str(uuid4()),
            "type": "true_false",
            "stem": "Câu đúng sai",
            "scoringMode": "cv7991_graduated",
            "lockPosition": True,
            "pointsQ4": 4,
            "passageId": "p-inline",
            "passageText": "Ngữ liệu",
            "passageRichDoc": doc,
            "passageAudio": {"fileId": "aud-p", "title": "Nghe"},
            "options": ["a) Ý 1", "b) Ý 2", "c) Ý 3", "d) Ý 4"],
            "truthValues": [True, False, True, False],
        }
    ]
    snap = snapshot(exam, True)
    q0 = snap["questions"][0]
    assert q0["scoringMode"] == "cv7991_graduated"
    assert q0["lockPosition"] is True
    assert q0["pointsQ4"] == 4
    assert q0["passageRichDoc"]["type"] == "doc"
    assert q0["passageAudio"]["fileId"] == "aud-p"
    assert snap["passages"][0]["id"] == "p-inline"
    assert snap["passages"][0]["richDoc"]["type"] == "doc"


def test_share_snapshot_stamps_choice_group_from_matrix_before_clearing():
    exam = _base_exam()
    exam["matrix"] = [
        {
            "topic": "Hàm số",
            "choiceGroup": "Khoa học tự nhiên",
            "type": "mcq",
            "targets": [1, 0, 0, 0],
        }
    ]
    exam["questions"][0]["topic"] = "Hàm số"
    exam["questions"][0]["level"] = 0
    snap = snapshot(exam, False)
    assert snap["matrix"] == []
    assert snap["questions"][0]["choiceGroup"] == "Khoa học tự nhiên"


def test_share_snapshot_teacher_non_mcq_answers_and_incomplete_tf():
    exam = _base_exam()
    exam["questions"] = [
        {
            "id": str(uuid4()),
            "type": "true_false",
            "stem": "TF dở dang",
            "options": ["a", "b", "c", "d"],
            "truthValues": [True, None, False, None],
            "answer": 0,
        },
        {
            "id": str(uuid4()),
            "type": "true_false",
            "stem": "TF đủ",
            "options": ["a", "b", "c", "d"],
            "truthValues": [True, False, True, False],
        },
        {"id": str(uuid4()), "type": "short_answer", "stem": "Số nguyên", "answer": 42},
        {"id": str(uuid4()), "type": "short_answer", "stem": "Legacy rỗng", "answer": 0},
    ]
    snap = snapshot(exam, True)
    tf_inc, tf_ok, short_ok, short_empty = snap["questions"]
    assert tf_inc["answer"] is None and tf_inc["answerKnown"] is False
    assert tf_inc["truthValues"] == [None, None, None, None]
    assert tf_ok["answer"] is None and tf_ok["truthValues"] == [True, False, True, False]
    assert short_ok["answer"] is None and short_ok["answerText"] == "42"
    assert short_empty["answer"] is None and short_empty["answerText"] == ""


def test_share_snapshot_student_mode_strips_answers_and_truth_values():
    exam = _base_exam()
    exam["questions"].append(
        {
            "id": str(uuid4()),
            "type": "truefalse",
            "stem": "TF",
            "options": ["a", "b", "c", "d"],
            "truthValues": [True, False, True, False],
        }
    )
    snap = snapshot(exam, False)
    for q in snap["questions"]:
        assert q["answer"] is None
        assert "truthValues" not in q
        assert "answerText" not in q


def test_workspace_shares_read_and_clone_flags_and_id_remapping(tmp_path, monkeypatch):
    from mach_backend import workspace_shares

    monkeypatch.setattr(
        workspace_shares,
        "export_file",
        lambda body, directory, base: (
            (directory / "view.html").write_text("<body>OK</body>", encoding="utf-8"),
            {"filename": "view.html"},
        )[1],
    )
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    member = accounts.create("gv2@example.test", PASSWORD, "GV 2", accounts.invite())

    audio_wav = (
        b"RIFF$\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00"
        b"\x44\xac\x00\x00\x88X\x01\x00\x02\x00\x10\x00data\x00\x00\x00\x00"
    )
    audio_b64 = "data:audio/wav;base64," + base64.b64encode(audio_wav).decode()
    exam = _base_exam()
    exam["audio"] = {"fileId": "aud-top", "title": "Nhạc nền"}
    exam["passages"] = [
        {"id": "exam-listening", "audio": {"fileId": "aud-listen", "title": "Nghe chung"}},
        {"id": "pass-1", "title": "Bài đọc", "text": "Văn bản", "audio": {"fileId": "aud-p1"}},
    ]
    exam["questions"] = [
        {
            "id": str(uuid4()),
            "type": "mcq",
            "stem": "Câu 1",
            "passageId": "pass-1",
            "audio": {"fileId": "aud-q1"},
            "passageAudio": {"fileId": "aud-p1"},
            "options": ["A", "B", "C", "D"],
            "answer": 0,
            "answerKnown": True,
        },
        {
            "id": str(uuid4()),
            "type": "mcq",
            "stem": "Câu 2",
            "passageId": "exam-listening",
            "options": ["A", "B", "C", "D"],
            "answer": 1,
            "answerKnown": True,
        },
    ]

    with TestClient(app, headers=ORIGIN) as author, TestClient(app, headers=ORIGIN) as cloner:
        author.post("/api/account/login", json={"email": "dev_test", "password": PASSWORD})
        cloner.post("/api/account/login", json={"email": member["email"], "password": PASSWORD})
        for fid in ("aud-top", "aud-listen", "aud-p1", "aud-q1"):
            author.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": f"file:{fid}", "value": audio_b64},
            ).raise_for_status()
        author.put(
            "/api/kv",
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam["id"]}},
        ).raise_for_status()

        res_no = author.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": exam["revision"],
                "community": True,
                "consentPublic": True,
                "allowCopy": True,
                "answers": False,
            },
        )
        tok_no = res_no.json()["token"]
        read_no = cloner.get(f"/api/share/read/{tok_no}").json()
        assert read_no["answers"] is False and read_no["answersIncluded"] is False

        clone_no = cloner.post(f"/api/community-exams/{tok_no}/clone", json={}).json()
        assert clone_no["answers"] is False and clone_no["answersIncluded"] is False
        cloned = clone_no["clonedExam"]
        pass_ids = {p["id"] for p in cloned["passages"]}
        assert "exam-listening" in pass_ids and "pass-1" not in pass_ids
        new_p1 = cloned["questions"][0]["passageId"]
        assert new_p1 in pass_ids and new_p1 != "pass-1"
        assert cloned["questions"][1]["passageId"] == "exam-listening"
        assert cloned["audio"]["fileId"].startswith("aud-")
        assert cloned["audio"]["fileId"] != "aud-top"
        assert cloned["audio"]["fileId"] in clone_no["files"]
        assert cloned["questions"][0]["passageAudio"]["fileId"] in clone_no["files"]
        assert all(
            fid.startswith("aud-") and fid not in {"aud-top", "aud-listen", "aud-p1", "aud-q1"}
            for fid in clone_no["files"]
        )

        res_yes = author.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": exam["revision"],
                "team": True,
                "allowCopy": True,
                "answers": True,
            },
        )
        tok_yes = res_yes.json()["token"]
        read_yes = cloner.get(f"/api/share/read/{tok_yes}").json()
        assert read_yes["answers"] is True and read_yes["answersIncluded"] is True
        clone_yes = cloner.post(f"/api/community-exams/{tok_yes}/clone", json={}).json()
        assert clone_yes["answers"] is True and clone_yes["answersIncluded"] is True


def test_word_passage_keeps_richdoc_when_passage_text_matches():
    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Đoạn ngữ liệu", "marks": [{"type": "bold"}]}],
            }
        ],
    }
    exam = {
        "passages": [{"id": "p1", "title": "Đọc hiểu", "text": "Đoạn ngữ liệu", "richDoc": doc}],
        "questions": [{"passageId": "p1", "passageText": "Đoạn ngữ liệu", "stem": "Q1"}],
    }
    catalog = build_passages_catalog(exam)
    resolved = resolve_question_passage(exam["questions"][0], catalog, set())
    assert resolved is not None
    assert resolved["richDoc"] == doc


def test_word_passage_collects_inline_catalog_and_checks_passage_richdoc():
    doc = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Inline doc"}]}],
    }
    exam = {
        "questions": [
            {
                "passageId": "p-inline",
                "passageTitle": "Tiêu đề inline",
                "passageRichDoc": doc,
                "passageAudio": {"fileId": "aud-in"},
                "stem": "Q1",
            },
            {"passageId": "p-inline", "stem": "Q2"},
        ]
    }
    catalog = build_passages_catalog(exam)
    assert "p-inline" in catalog
    seen: set[str] = set()
    p1 = resolve_question_passage(exam["questions"][0], catalog, seen)
    assert p1 is not None and p1["richDoc"] == doc and p1["audio"] == {"fileId": "aud-in"}
    assert resolve_question_passage(exam["questions"][1], catalog, seen) is None


def test_word_passage_preserves_audio_and_skips_empty_exam_listening():
    exam = {
        "passages": [
            {"id": "exam-listening", "audio": {"fileId": "aud-listen"}},
            {
                "id": "p-audio",
                "title": "Bài nghe",
                "text": "Nghe đoạn văn",
                "audio": {"fileId": "a1"},
            },
        ],
        "questions": [
            {"passageId": "exam-listening", "stem": "Q1"},
            {"passageId": "p-audio", "stem": "Q2"},
        ],
    }
    catalog = build_passages_catalog(exam)
    seen: set[str] = set()
    assert resolve_question_passage(exam["questions"][0], catalog, seen) is None
    p2 = resolve_question_passage(exam["questions"][1], catalog, seen)
    assert p2 is not None and p2["audio"] == {"fileId": "a1"}


def test_html_audio_fallback_exam_listening_and_deduplicates_top_file_id():
    exam = {
        "title": "Đề nghe",
        "passages": [
            {"id": "exam-listening", "audio": {"fileId": "aud-top", "title": "Audio chung"}},
            {
                "id": "p-read",
                "title": "Bài nghe riêng",
                "text": "Nghe đoạn sau",
                "audio": [{"fileId": "aud-top"}, {"fileId": "aud-sub", "title": "Audio riêng"}],
            },
        ],
        "questions": [
            {
                "type": "mcq",
                "passageId": "p-read",
                "stem": "Câu 1",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            }
        ],
    }
    html_out = exam_html(
        exam,
        False,
        "http://localhost",
        rendered_math={},
        audio_urls={
            "aud-top": "/api/share/audio/t/aud-top",
            "aud-sub": "/api/share/audio/t/aud-sub",
        },
    )
    assert html_out.count("/api/share/audio/t/aud-top") == 1
    assert html_out.count("/api/share/audio/t/aud-sub") == 1
    assert 'data-audio-scope="exam"' in html_out
    assert 'data-audio-scope="passage"' in html_out


def test_html_and_word_choice_group_matrix_and_common_continuation(monkeypatch):
    exam = {
        "title": "Đề phân luồng",
        "matrix": [
            {
                "topic": "Chủ đề B",
                "choiceGroup": "Khoa học tự nhiên",
                "type": "mcq",
                "targets": [1, 0, 0, 0],
            },
            {
                "topic": "Chủ đề C",
                "choiceGroup": "Khoa học xã hội",
                "type": "mcq",
                "targets": [1, 0, 0, 0],
            },
        ],
        "questions": [
            {
                "type": "mcq",
                "topic": "Chung 1",
                "level": 0,
                "stem": "Q1",
                "points": 1.0,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "type": "mcq",
                "topic": "Chủ đề B",
                "level": 0,
                "stem": "Q2",
                "points": 1.0,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "type": "mcq",
                "topic": "Chủ đề C",
                "level": 0,
                "stem": "Q3",
                "points": 1.0,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "type": "mcq",
                "topic": "Chung 2",
                "level": 0,
                "stem": "Q4",
                "points": 1.0,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
        ],
    }
    plan = build_choice_track_plan(exam["questions"], matrix=exam["matrix"])
    assert plan is not None
    assert plan["question_groups"] == ["", "Khoa học tự nhiên", "Khoa học xã hội", ""]

    html_out = exam_html(exam, False, "http://localhost", rendered_math={})
    assert "PHẦN CHUNG" in html_out and "PHẦN CHUNG (tiếp)" in html_out

    monkeypatch.setattr(
        "mach_backend.word_export.render_assets", lambda m, f, c: {"math": {}, "figures": []}
    )
    docx_bytes = WordWriter(exam, False, "").write()
    texts = [p.text for p in Document(io.BytesIO(docx_bytes)).paragraphs]
    assert any(t.startswith("PHẦN CHUNG") and "(tiếp)" not in t for t in texts)
    assert "PHẦN CHUNG (tiếp)" in texts


def test_code_mark_renders_tag_in_html_and_consolas_in_word(monkeypatch):
    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "print(1)", "marks": [{"type": "code"}]}],
            }
        ],
    }
    assert rich(doc) == "<p><code>print(1)</code></p>"
    exam = {
        "title": "Tin học",
        "questions": [
            {
                "type": "mcq",
                "stem": "print(1)",
                "richDoc": doc,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            }
        ],
    }
    monkeypatch.setattr(
        "mach_backend.word_export.render_assets", lambda m, f, c: {"math": {}, "figures": []}
    )
    docx_bytes = WordWriter(exam, False, "").write()
    fonts = [
        r.font.name
        for p in Document(io.BytesIO(docx_bytes)).paragraphs
        for r in p.runs
        if "print(1)" in r.text
    ]
    assert "Consolas" in fonts


def test_word_math_tokens_multiline_envs_and_ce_extraction():
    multiline_cases = (
        "Cho $f(x) = \n\\begin{cases}\nx^2 & x \\ge 0 \\\\\n-x & x < 0\n\\end{cases}$."
    )
    parts = list(math_parts(multiline_cases))
    assert any(is_math and "\\begin{cases}" in val for is_math, val in parts)

    bare_text = "Hệ \\begin{rcases} a=1 \\\\ b=2 \\end{rcases} và \\ce{^{14}_{6}C + H2O}."
    toks = [(is_m, disp, val) for is_m, disp, val in math_tokens(bare_text) if is_m]
    assert (True, True, "\\begin{rcases} a=1 \\\\ b=2 \\end{rcases}") in toks
    assert (True, False, "\\ce{^{14}_{6}C + H2O}") in toks


def test_word_math_parts_currency_multiline_safety():
    currency = "Mua áo giá $100\nMua quần giá $200 trong cửa hàng."
    assert all(not is_math for is_math, _val in math_parts(currency))


def test_export_assets_katex_env_normalization_and_mapping(monkeypatch):
    align_expr = r"\begin{align*} a &= 1 \\ b &= 2 \end{align*}"
    gather_expr = r"\begin{gather*} x = 1 \\ y = 2 \end{gather*}"
    eq_expr = r"\begin{equation*} E = mc^2 \end{equation*}"

    assert (
        normalize_latex_for_katex(align_expr) == r"\begin{aligned} a &= 1 \\ b &= 2 \end{aligned}"
    )
    assert (
        normalize_latex_for_katex(gather_expr) == r"\begin{gathered} x = 1 \\ y = 2 \end{gathered}"
    )
    assert normalize_latex_for_katex(eq_expr) == "E = mc^2"

    seen_payloads = []

    def fake_run(cmd, **kwargs):
        del kwargs
        payload = {
            "math": {
                r"\begin{aligned} a &= 1 \\ b &= 2 \end{aligned}": "<math><mi>0</mi></math>",
                r"\begin{gathered} x = 1 \\ y = 2 \end{gathered}": "<math><mi>1</mi></math>",
                "E = mc^2": "<math><mi>2</mi></math>",
            },
            "figures": [],
        }
        seen_payloads.append(cmd)
        # export-render ghi JSON vào #result trong DOM trả về từ Chrome --dump-dom
        return type(
            "_Proc",
            (),
            {
                "returncode": 0,
                "stderr": "",
                "stdout": f'<pre id="result">{json.dumps(payload)}</pre>',
            },
        )()

    monkeypatch.setattr("mach_backend.export_assets.subprocess.run", fake_run)
    res = render_assets([align_expr, gather_expr, eq_expr], [], "chrome.exe")
    assert len(seen_payloads) == 1
    assert set(res["math"]) == {align_expr, gather_expr, eq_expr}


def test_html_katex_fallback_script_includes_env_normalization():
    html_out = exam_html(_base_exam(), False, "http://localhost", rendered_math=None)
    assert "aligned" in html_out and "gathered" in html_out and "equation" in html_out


def test_math_word_omml_rcases_right_fence():
    rcases_mml = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML">'
        "<mrow><mtable><mtr><mtd><mi>x</mi></mtd></mtr><mtr><mtd><mi>y</mi></mtd></mtr></mtable>"
        '<mo fence="true">}</mo></mrow></math>'
    )
    out = omml(rcases_mml)
    d_nodes = out.findall(f".//{M}d")
    assert len(d_nodes) == 1
    assert d_nodes[0].find(f"{M}dPr/{M}begChr").get(f"{M}val") == ""
    assert d_nodes[0].find(f"{M}dPr/{M}endChr").get(f"{M}val") == "}"
    assert "}" not in [t.text for t in out.findall(f".//{M}t")]


def test_math_word_omml_left_dot_right_brace_fence():
    left_dot_mml = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML">'
        '<mrow><mi>x</mi><mo>+</mo><mn>1</mn><mo fence="true">}</mo></mrow></math>'
    )
    out = omml(left_dot_mml)
    d_node = out.find(f"{M}d")
    assert d_node is not None
    assert d_node.find(f"{M}dPr/{M}begChr").get(f"{M}val") == ""
    assert d_node.find(f"{M}dPr/{M}endChr").get(f"{M}val") == "}"


def test_math_word_omml_merges_so4_into_ssubsup():
    so4_mml = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>'
        '<mrow><mi mathvariant="normal">S</mi><mi mathvariant="normal">O</mi></mrow>'
        "<msub><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mn>4</mn></msub>"
        "<msup><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mrow><mn>2</mn><mo>−</mo></mrow></msup>"
        "</mrow></math>"
    )
    out = omml(so4_mml)
    subsup = out.find(f".//{M}sSubSup")
    assert subsup is not None
    assert "".join(subsup.find(f"{M}e").itertext()) == "O"
    assert "".join(subsup.find(f"{M}sub").itertext()) == "4"
    assert "".join(subsup.find(f"{M}sup").itertext()) == "2−"


def test_math_word_omml_groups_cu_no3_2_and_ag_nh3_2_brackets():
    cu_mml = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>'
        '<mi mathvariant="normal">C</mi><mi mathvariant="normal">u</mi>'
        '<mo stretchy="false">(</mo><mi mathvariant="normal">N</mi><mi mathvariant="normal">O</mi>'
        "<msub><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mn>3</mn></msub>"
        '<mo stretchy="false">)</mo>'
        "<msub><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mn>2</mn></msub>"
        "</mrow></math>"
    )
    out_cu = omml(cu_mml)
    outer_sub = out_cu.find(f"{M}sSub")
    assert outer_sub is not None
    assert outer_sub.find(f"{M}e/{M}d/{M}dPr/{M}begChr").get(f"{M}val") == "("
    assert outer_sub.find(f"{M}e/{M}d/{M}dPr/{M}endChr").get(f"{M}val") == ")"

    ag_mml = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>'
        '<mo stretchy="false">[</mo><mi mathvariant="normal">A</mi><mi mathvariant="normal">g</mi>'
        '<mo stretchy="false">(</mo><mi mathvariant="normal">N</mi><mi mathvariant="normal">H</mi>'
        "<msub><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mn>3</mn></msub>"
        '<mo stretchy="false">)</mo>'
        "<msub><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mn>2</mn></msub>"
        '<mo stretchy="false">]</mo>'
        "<msup><mpadded><mphantom><mi>X</mi></mphantom></mpadded><mo>+</mo></msup>"
        "</mrow></math>"
    )
    out_ag = omml(ag_mml)
    outer_sup = out_ag.find(f"{M}sSup")
    assert outer_sup is not None
    assert outer_sup.find(f"{M}e/{M}d/{M}dPr/{M}begChr").get(f"{M}val") == "["
    nested_chr = outer_sup.find(f"{M}e/{M}d/{M}e/{M}sSub/{M}e/{M}d/{M}dPr/{M}begChr")
    assert nested_chr is not None and nested_chr.get(f"{M}val") == "("


def test_moodle_text_to_html_keeps_blank_lines_inside_display_math():
    out = _text_to_moodle_html("Đầu.\n\n$$\nx = 1\n\ny = 2\n$$\n\nCuối.")
    assert out == "<p>Đầu.</p><p>$$x = 1\n\ny = 2$$</p><p>Cuối.</p>"


def test_moodle_export_renders_tables_and_uses_table_together():
    img_uri = _png_data_uri()
    exam = {
        "title": "Moodle bảng",
        "data": [{"id": "d1", "label": "Mẫu", "value": 9.5}],
        "questions": [
            {
                "type": "mcq",
                "rule": "max",
                "stem": "Quan sát hai bảng:",
                "tables": [
                    {
                        "caption": "Bảng đính kèm",
                        "headers": ["Ảnh", "Chữ"],
                        "rows": [
                            [
                                {"data": img_uri, "alt": "Hình 1"},
                                {
                                    "type": "doc",
                                    "content": [
                                        {
                                            "type": "paragraph",
                                            "content": [{"type": "text", "text": "Ô doc"}],
                                        }
                                    ],
                                },
                            ]
                        ],
                    }
                ],
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            }
        ],
    }
    root = ET.fromstring(export_exam_moodle_xml(exam))
    q_html = root.findall("question")[1].findtext("questiontext/text") or ""
    assert "Bảng 1. Bảng số liệu" in q_html
    assert "Bảng đính kèm" in q_html and "Ô doc" in q_html and "<img " in q_html


def test_moodle_export_renders_formulas_images_and_passage_lead():
    img_uri = _png_data_uri((10, 120, 80))
    exam = {
        "title": "Moodle media",
        "passages": [{"id": "p1", "title": "Đọc", "lead": "Lời dẫn", "text": "Đoạn văn"}],
        "questions": [
            {
                "type": "mcq",
                "passageId": "p1",
                "stem": "Phản ứng \\ce{H2O}:",
                "formulas": [{"id": "f1", "latex": r"\int_0^1 x\,dx = \frac{1}{2}"}],
                "images": [{"data": img_uri, "caption": "Đồ thị"}],
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            }
        ],
    }
    root = ET.fromstring(export_exam_moodle_xml(exam))
    q_html = root.findall("question")[1].findtext("questiontext/text") or ""
    assert "Lời dẫn" in q_html and "Đoạn văn" in q_html
    assert r"\(\ce{H2O}\)" in q_html
    assert r"$$\int_0^1 x\,dx = \frac{1}{2}$$" in q_html
    assert "Đồ thị" in q_html and "<img " in q_html


def test_moodle_export_renders_option_docs_without_duplicate_prefixes():
    exam = {
        "title": "Moodle options",
        "questions": [
            {
                "type": "multiple_choice",
                "stem": "Chọn phương án:",
                "options": ["A. Phương án một", "B. Phương án hai", "C. Ba", "D. Bốn"],
                "optionDocs": [
                    {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {
                                        "type": "text",
                                        "text": "A. Phương án một",
                                        "marks": [{"type": "bold"}],
                                    }
                                ],
                            }
                        ],
                    },
                    None,
                    None,
                    None,
                ],
                "answer": 0,
            },
            {
                "type": "true_false",
                "stem": "Chọn Đúng/Sai:",
                "options": ["a) Ý một", "b) Ý hai", "c) Ý ba", "d) Ý bốn"],
                "truthValues": [True, False, True, False],
            },
        ],
    }
    root = ET.fromstring(export_exam_moodle_xml(exam))
    mcq = next(q for q in root.findall("question") if q.get("type") == "multichoice")
    first_ans = mcq.find("answer/text").text or ""
    assert "<strong>Phương án một</strong>" in first_ans
    assert "A. A." not in first_ans

    tf = next(q for q in root.findall("question") if q.get("type") == "matching")
    first_sub = tf.find("subquestion/text").text or ""
    assert "<strong>a)</strong> Ý một" in first_sub
    assert "a) a)" not in first_sub


def test_moodle_export_choice_group_subcategories_and_tags():
    exam = {
        "title": "Moodle phân luồng",
        "questions": [
            {
                "type": "mcq",
                "choiceGroup": "Giải tích",
                "stem": "Q1",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            {"type": "mcq", "stem": "Q2", "options": ["1", "2", "3", "4"], "answer": 1},
        ],
    }
    root = ET.fromstring(export_exam_moodle_xml(exam))
    cats = [
        q.findtext("category/text") or ""
        for q in root.findall("question")
        if q.get("type") == "category"
    ]
    assert any(c.endswith("/Giải tích") for c in cats)
    assert any(c.endswith("/Phần chung") for c in cats)
    mcq0 = next(q for q in root.findall("question") if q.get("type") == "multichoice")
    assert "Giải tích" in [t.text for t in mcq0.findall("tags/tag/text")]


def test_moodle_export_short_answer_unicode_frac_and_percent():
    exam = {
        "title": "Moodle ngắn",
        "questions": [
            {
                "type": "short_answer",
                "stem": "Điền số:",
                "answerText": "\u22120{,}25; $-\\frac{3}{4}$; $\\dfrac{1}{2}$; $75\\%$",
            }
        ],
    }
    root = ET.fromstring(export_exam_moodle_xml(exam))
    ans = [a.text for a in root.findall("question")[1].findall("answer/text")]
    assert "-0,25" in ans and "-0.25" in ans
    assert "-3/4" in ans and "1/2" in ans and "75%" in ans


@pytest.mark.parametrize(
    ("raw_text", "expected"),
    [
        ("12,500; 999", ["1", "2", ",", "5"]),
        ("$\u2212\\frac{3}{4}$", ["-", "3", "/", "4"]),
        ("$1{,}5$", ["1", ",", "5"]),
        ("500/1000", ["1", "/", "2"]),
    ],
)
def test_omr_extract_short_chars_normalization_and_reduction(raw_text, expected):
    assert _extract_short_chars({"answerText": raw_text}) == expected


def test_omr_short_rejects_overlong_and_non_numeric_without_truncating():
    assert _extract_short_chars({"answerText": "-1234567"}) == []
    assert _extract_short_chars({"answerText": "chuoi khong hop le"}) == []


def test_omr_extract_truefalse_values_tuple_strings_and_partial_none():
    assert _extract_truefalse_values({"truthValues": ("true", "sai", None, "1")}) == [
        True,
        False,
        None,
        True,
    ]


def test_omr_sheet_choice_group_labels_zero_leak_and_grid_padding():
    exam = {
        "title": "OMR Wave 6",
        "matrix": [
            {
                "topic": "Nhánh A",
                "choiceGroup": "Tin học ứng dụng",
                "type": "short",
                "targets": [1, 0, 0, 0],
            }
        ],
        "questions": [
            {
                "type": "multiple_choice",
                "choiceGroup": "Khoa học máy tính",
                "level": 0,
                "stem": "Q1",
                "options": ["A", "B", "C", "D"],
                "answer": 2,
            },
            {
                "type": "true_false",
                "level": 0,
                "stem": "Q2",
                "options": ["a", "b", "c", "d"],
                "truthValues": ("true", "false", None, "Đ"),
            },
            {
                "type": "short_answer",
                "topic": "Nhánh A",
                "level": 0,
                "stem": "Q3",
                "answerText": "-1234567",
            },
        ],
    }
    mcq, tf, short, counts = classify_omr_questions(exam)
    assert counts == {"mcq": 1, "truefalse": 1, "short": 1, "essay": 0, "total": 3}

    student_html, _ = render_omr_sheet_html(exam, teacher=False, variant_code="204")
    assert 'data-filled="true"' not in student_html
    assert "H1: Khoa học máy tính" in student_html
    assert "H2: Tin học ứng dụng" in student_html
    assert student_html.split('class="short-table"')[1].count('<td class="write-cell">') == 6

    teacher_html, _ = render_omr_sheet_html(exam, teacher=True, variant_code="204")
    assert 'data-filled="true"' in teacher_html
    assert teacher_html.split('class="short-table"')[1].count('<td class="write-cell">') == 6


def test_local_documents_variant_aliases_and_shuffle():
    orig_q = {
        "type": "multiple_choice",
        "stem": "Chọn số chẵn:",
        "options": ["1", "2", "3", "4"],
        "answer": 1,
    }
    var_q = shuffle_variant_question(orig_q, 1)
    assert var_q["options"] != orig_q["options"]
    mapping = describe_variant_option_mapping(orig_q, var_q)
    assert mapping["optionsShuffled"] is True

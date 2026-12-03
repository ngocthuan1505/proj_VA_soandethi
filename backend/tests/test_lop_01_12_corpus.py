"""Kiểm thử hồi quy LOP01–LOP12: 12 hồ sơ lớp GDPT 2018 & đường ống học liệu/xuất đề Python."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
SCRIPT_PATH = ROOT / "scripts" / "kiem-hoc-lieu-lop-1-12.py"
QA_DIR = ROOT / "docs" / "qa"


def _load_lop_module() -> Any:
    mod_name = "kiem_hoc_lieu_lop_1_12"
    existing = sys.modules.get(mod_name)
    if existing is not None:
        return existing
    spec = importlib.util.spec_from_file_location(mod_name, SCRIPT_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = module
    spec.loader.exec_module(module)
    return module


def test_lop_01_to_12_dossiers_exist_and_keep_honest_governance():
    """Đủ 12 hồ sơ `docs/qa/lop-01/README.md`..`lop-12/README.md` với mẫu số và nhãn chờ GV thật."""
    mod = _load_lop_module()
    curriculum = mod.build_gdpt2018_curriculum()
    assert sorted(curriculum.keys()) == list(range(1, 13))

    for grade in range(1, 13):
        readme = QA_DIR / f"lop-{grade:02d}" / "README.md"
        assert readme.is_file(), f"Thiếu hồ sơ lớp {grade}: {readme}"
        text = readme.read_text(encoding="utf-8")
        assert f"Lớp {grade}" in text
        assert "Thông tư 32/2018/TT-BGDĐT" in text
        if grade >= 10:
            assert "Thông tư 13/2022/TT-BGDĐT" in text
        assert "[Kiểm tự động / QA đóng vai]" in text
        assert "Chờ giáo viên thật thẩm định" in text
        assert "Thiếu nguồn trong kho — không tự dựng" in text
        # Mọi môn trong khung lớp đều xuất hiện trong hồ sơ
        for subj in curriculum[grade]:
            assert subj.name in text, f"Thiếu môn '{subj.name}' trong {readme}"


def test_lop_01_to_12_real_python_pipeline_and_zero_student_leak():
    """Chạy thật pipeline 12 lớp (curriculum_sources, analyze_exam, rubrics, DOCX/PDF 0 rò HS)."""
    mod = _load_lop_module()
    report = mod.run_grade_1_to_12_audit(pdf_mode="representative")
    totals = report["totals"]

    assert totals["grades"] == 12
    assert totals["failures"] == 0
    assert totals["studentLeaks"] == 0
    assert totals["groundedSubjects"] == 64
    assert totals["docxChecked"] == 64
    assert totals["schoolCorpusFixturesChecked"] == 10
    if report["chromeAvailable"]:
        assert totals["pdfChecked"] == 12

    for grade_rep in report["grades"]:
        grade = grade_rep["grade"]
        assert grade_rep["totalSubjects"] == (
            grade_rep["groundedCount"]
            + grade_rep["missingSourceCount"]
            + grade_rep["outOfScopeCount"]
        )
        assert grade_rep["groundedCount"] >= 2, f"Lớp {grade} phải có ít nhất 2 môn có nguồn"
        assert grade_rep["outOfScopeCount"] >= 3, f"Lớp {grade} phải đánh rõ môn thực hành/HĐTN"
        for subj in grade_rep["subjects"]:
            assert subj["humanReviewStatus"] == "Chờ giáo viên thật thẩm định"
            if subj["applicability"] == "ap_dung_co_nguon":
                pipe = subj["pipeline"]
                assert pipe is not None and pipe["passed"] is True
                assert pipe["quarterStepOk"] is True
                assert float(pipe["totalPoints"]) == 10.0
                assert pipe["duplicatePairs"] == 0
                assert pipe["missingPremise"] == 0
                assert pipe["ambiguousAnswers"] == 0
                assert pipe["essayRubricOk"] is True
                assert pipe["studentHtmlLeaks"] == 0
                assert pipe["studentDocxLeaks"] == 0
                assert pipe["studentPdfLeaks"] == 0
                assert pipe["studentDocxBytes"] > 1000
                if pipe["studentPdfChecked"]:
                    assert pipe["studentPdfPages"] >= 1
                    assert pipe["studentPdfBytes"] > 1000
            else:
                assert subj["pipeline"] is None

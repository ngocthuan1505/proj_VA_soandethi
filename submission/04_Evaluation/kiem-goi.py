"""Kiểm tra lại các tệp đã xuất, không cần máy chủ hoặc dịch vụ AI."""
import csv
import json
import zipfile
from pathlib import Path
from collections import Counter
from math import isclose

base = Path(__file__).resolve().parent


def load(path):
    return json.loads((base / path).read_text(encoding="utf-8-sig"))


if not __debug__:
    raise RuntimeError("Cần bật assert khi chạy.")
for name, passed in [("truoc.json", 2), ("sau.json", 7), ("diff.txt", 7)]:
    data = load(name)
    assert len(data) == len({row["case"] for row in data}) == 7
    assert sum(row["expected"] == row["observed"] for row in data) == passed
    print(name, passed, "/ 7")

before = load("toan.json")["questions"]
after = load("toan-hieu-dinh.json")["questions"]
assert len(before) == len(after) == 23
assert before[:-1] == after[:-1] and before[-1] != after[-1]
for folder in ["ket-qua-moi", "ban-in-sau-sua"]:
    root = base / folder
    with (root / "anh-xa.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))[1:]
    assert len(rows) == 230 and all(len(row) == 7 for row in rows)
    assert Counter(row[0] for row in rows) == {str(i): 23 for i in range(101, 111)}
    assert sum(r[1] != r[2] for r in rows) == 192
    assert sum(r[4] != r[5] for r in rows) == 92
    for code in range(101, 111):
        block = [r for r in rows if r[0] == str(code)]
        for col in [1, 2]:
            assert sorted(int(r[col]) for r in block) == list(range(1, 24))
        assert isclose(sum(float(row[6]) for row in block), 10)
    for ext, count in [("html", 10), ("docx", 2), ("pdf", 2)]:
        with zipfile.ZipFile(root / f"Toan-{ext}.zip") as z:
            assert z.testzip() is None
            for code in range(101, 101 + count):
                for role, suffix in [("HOC_SINH", ""), ("GIAO_VIEN", "_GV")]:
                    filename = f"Ma_{code}{suffix}.{ext}"
                    content = z.read(f"{role}/{filename}")
                    assert content
                    if ext != "html":
                        assert content == (root / filename).read_bytes()
    samples = load(f"{folder}/ms.json")
    assert set(samples) == {"2", "5", "10"}
    assert all(len(series) == 30 and min(series) > 0 for series in samples.values())
    print(folder, "đủ 10 mã, 230 lượt câu và ba gói tệp")

"""Chạy bằng Python 3.12 với pypdfium2, chỉ dùng dữ liệu mẫu đi kèm."""
import json
from pathlib import Path
from zipfile import ZipFile
import pypdfium2 as pdf

base = Path(__file__).resolve().parents[2] / '04_Evaluation'
if not __debug__:
    raise RuntimeError("Cần bật assert.")
with ZipFile(base / 'ban-in-sau-sua/Toan-pdf.zip') as z:
    pairs = [(n, z.read(n)) for n in z.namelist() if n.endswith('.pdf')]
    students = [(n, b) for n, b in pairs if n.startswith('HOC_SINH/')]
    teachers = [(n, b) for n, b in pairs if n.startswith('GIAO_VIEN/')]
    assert len(students) == len(teachers) == 2

    def inspect(group):
        alerts = []
        for name, data in group:
            with pdf.PdfDocument(data) as doc:
                text = ' '.join(p.get_textpage().get_text_range() for p in doc)
            if '_GV' in name or 'Đáp án' in text or 'Lời giải' in text:
                alerts.append(name)
        return alerts

    assert not inspect(students)
    mixed = students + [('HOC_SINH/ban-nham.pdf', teachers[0][1])]
    assert inspect(mixed) == ['HOC_SINH/ban-nham.pdf']
    print('RT5 | 2 PDF học sinh sạch theo dấu hiệu văn bản. Phát hiện 1/1 bản giáo viên đổi tên trong lô thử.')

original, revised = [json.loads((base / f).read_text(encoding='utf8'))['questions']
                     for f in ('toan.json', 'toan-hieu-dinh.json')]
assert len(original) == len(revised) == 23 and original[:22] == revised[:22]
assert original[-1]['stem'] != revised[-1]['stem']
for m in range(-20, 21):
    for x in (m - 1, m + 1):
        y = x**3 - 3*m*x**2 + 3*(m*m - 1)*x
        assert y == -2*x + m**3 - m
assert 4 != -2*1 + 12 and 4 == -2*1 + 6
print('RT7 | 82/82 phép thế đúng. m=2, x=1 cho y=4. Tung độ gốc 12 cho y=10, sai. Tung độ 6 cho y=4.')

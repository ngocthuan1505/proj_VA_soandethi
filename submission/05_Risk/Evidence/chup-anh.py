"""Từ gốc kho chạy python submission/05_Risk/Evidence/chup-anh.py sau khi cài npm và uv."""
from pathlib import Path
import subprocess
import tempfile

here = Path(__file__).resolve().parent
root = here.parents[2]
source = root / 'tests/export-draft-options-e2e.test.mjs'
s = source.read_text(encoding='utf8')
for marker, name in [("  assert.match(await draftConfirmBtn.textContent()", "xac-nhan"),
                     ("  assert.deepEqual(consoleErrors,[],'Ảnh WebP hỏng", "webp")]:
    if s.count(marker) != 1:
        raise RuntimeError("Cần kiểm tra lại điểm chụp trong mã thử.")
    s = s.replace(marker, "  await page.screenshot({path:'submission/05_Risk/Evidence/screenshots/" + name + ".png'});\n" + marker)
with tempfile.NamedTemporaryFile(mode='w', encoding='utf8', dir=source.parent, suffix='.mjs', delete=False) as f:
    f.write(s)
try:
    subprocess.run(['node', '--test', '--test-reporter=tap', f.name], cwd=root, check=True)
finally:
    Path(f.name).unlink()

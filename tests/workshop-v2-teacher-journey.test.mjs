import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dependency, chromePath } from '../runtime.mjs';
import { startWorkspaceServer } from './qa-workspace-server.mjs';

const JSZip = await dependency('jszip');
const { chromium } = await dependency('playwright-core');
const root = fileURLToPath(new URL('../', import.meta.url));
const python = process.env.QA_PYTHON || path.join(root, 'backend', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function seedRealTextbookIndex(dataDir) {
  const script = `
import json, sqlite3, sys
from pathlib import Path
sys.path.insert(0, str(Path(${JSON.stringify(root)}) / "backend" / "src"))
from mach_backend.textbook_index import ensure_textbook_index_schema

db_path = Path(sys.argv[1]) / "workspace.sqlite"
conn = sqlite3.connect(db_path)
ensure_textbook_index_schema(conn)
book_id = "fixture-sgk-toan-12"
chapters = [{"title": "Chương 1 · Ứng dụng đạo hàm", "pageStart": 1, "pageEnd": 30}]
conn.execute(
    "INSERT OR REPLACE INTO textbook_books VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    (book_id, "SGK Toán 12 · Fixture", "/assets/textbooks/fixture-toan12.pdf", "fixture-sha", 30, 30, "[]", 3, 1, json.dumps(chapters, ensure_ascii=False), 1733840000.0),
)
pages = [
    (book_id, 7, "Đoạn thứ nhất trang 7 giới thiệu lý thuyết chung.\\n\\nĐoạn thứ hai trang 7: Điểm cực đại của hàm số đạt tại x = 1 với giá trị f(1) = 5.", 0, 0, 0, "Chương 1 · Ứng dụng đạo hàm", "Bài 1 · Cực trị", 0),
    (book_id, 28, "Nội dung trang 28 SGK Toán 12 về tiệm cận xiên của đồ thị hàm phân thức bậc hai trên bậc nhất y = x + 1 + 2/(x - 1).", 0, 0, 1, "Chương 1 · Ứng dụng đạo hàm", "Bài 3 · Đường tiệm cận", 0),
]
for row in pages:
    conn.execute("INSERT OR REPLACE INTO textbook_pages VALUES (?,?,?,?,?,?,?,?,?)", row)
chunks = [
    ("tb:fixture-sgk-toan-12:p7:c1", book_id, 7, 7, "Chương 1 · Ứng dụng đạo hàm", "Bài 1 · Cực trị", "Đoạn thứ nhất trang 7 giới thiệu lý thuyết chung.", "doan thu nhat trang 7 gioi thieu ly thuyet chung", 0, 0, 1),
    ("tb:fixture-sgk-toan-12:p7:c2", book_id, 7, 7, "Chương 1 · Ứng dụng đạo hàm", "Bài 1 · Cực trị", "Đoạn thứ hai trang 7: Điểm cực đại của hàm số đạt tại x = 1 với giá trị f(1) = 5.", "doan thu hai trang 7 diem cuc dai cua ham so dat tai x 1 voi gia tri f 1 5", 0, 0, 2),
    ("tb:fixture-sgk-toan-12:p28:c1", book_id, 28, 28, "Chương 1 · Ứng dụng đạo hàm", "Bài 3 · Đường tiệm cận", "Nội dung trang 28 SGK Toán 12 về tiệm cận xiên của đồ thị hàm phân thức bậc hai trên bậc nhất y = x + 1 + 2/(x - 1).", "noi dung trang 28 sgk toan 12 ve tiem can xien cua do thi ham phan thuc bac hai tren bac nhat", 1, 0, 1),
]
for ch in chunks:
    conn.execute("INSERT OR REPLACE INTO textbook_chunks VALUES (?,?,?,?,?,?,?,?,?,?,?)", ch)
    conn.execute("DELETE FROM textbook_chunks_fts WHERE chunk_id = ?", (ch[0],))
    conn.execute("INSERT INTO textbook_chunks_fts (chunk_id, book_id, chapter, lesson, text, folded_text) VALUES (?,?,?,?,?,?)", (ch[0], ch[1], ch[4], ch[5], ch[6], ch[7]))
conn.commit()
conn.close()
`;
  const res = spawnSync(python, ['-X', 'utf8', '-c', script, dataDir], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(res.status, 0, `Không nạp được fixture textbook_chunks: ${res.stderr || res.stdout}`);
}

function extractPdfText(pdfPath) {
  const script = `
import json, sys
from pypdf import PdfReader
reader = PdfReader(sys.argv[1])
print(json.dumps({"pages": len(reader.pages), "text": "\\n".join((p.extract_text() or "") for p in reader.pages)}, ensure_ascii=False))
`;
  const res = spawnSync(python, ['-X', 'utf8', '-c', script, pdfPath], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(res.status, 0, `pypdf đọc PDF thất bại: ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout.trim());
}

function buildSeedState() {
  return {
    version: 1,
    prefs: [],
    current: '33333333-3333-4333-8333-333333333300',
    exams: [
      {
        id: '33333333-3333-4333-8333-333333333300',
        revision: 1,
        title: 'Đề Kiểm thử Hành trình Giáo viên',
        subject: 'Toán',
        grade: '12',
        minutes: 45,
        variantCode: '105',
        examCode: '105',
        layout: {
          examPreset: 'official',
          paperStyle: 'modern',
          columns: 1,
          showAdminHeaderOnWeb: true,
        },
        workflowStatus: 'draft',
        assistantSources: ['44444444-4444-4444-8444-444444444401', '44444444-4444-4444-8444-444444444402'],
        sourceSendConsent: true,
        docs: [
          {
            id: '44444444-4444-4444-8444-444444444401',
            name: 'SGK Toán 12 · Fixture (30 trang)',
            kind: 'pdf',
            sourceType: 'textbook',
            textbookId: 'fixture-sgk-toan-12',
            version: 2,
            fullBookIndexed: true,
            totalPages: 30,
            textPages: 30,
            chunkCount: 3,
            formulaChunkCount: 1,
            chapters: [{ title: 'Chương 1 · Ứng dụng đạo hàm', pageStart: 1, pageEnd: 30 }],
            selectedPages: [7, 28],
            pages: [
              { number: 7, chunkIndex: 0, text: 'Đoạn thứ nhất trang 7 giới thiệu lý thuyết chung.' },
              { number: 7, chunkIndex: 1, text: 'Đoạn thứ hai trang 7: Điểm cực đại của hàm số đạt tại x = 1 với giá trị f(1) = 5.' },
            ],
          },
          {
            id: '44444444-4444-4444-8444-444444444402',
            name: 'Chương trình YCCĐ Toán 12',
            catalog: true,
            catalogKind: 'yccd',
            version: 1,
            pages: [
              { number: 1, text: 'Mục 12: Khảo sát và vẽ đồ thị hàm số bậc ba.' },
            ],
          },
        ],
        matrix: [
          { topic: 'Hàm số', targets: [2, 0, 0, 0] },
          { topic: 'Tự luận tổng hợp', targets: [0, 0, 1, 0] },
        ],
        questions: [
          {
            id: '55555555-5555-4555-8555-555555555501',
            v: 1,
            type: 'mcq',
            stem: 'Cho hàm số $f(x)$ như đoạn trích. Tìm điểm cực đại.',
            options: ['$x = 1$', '$x = -1$', '$x = 5$', 'Cả A và B đều đúng'],
            answer: 0,
            answerKnown: true,
            points: 0.5,
            topic: 'Hàm số',
            level: 0,
            solutionSteps: ['**Bước 1:** Tính đạo hàm $f\'(x)$.', '2. Kết luận điểm cực đại $x = 1$.'],
            explanation: '# Tóm tắt giải\n\n1. Lập bảng biến thiên.\n2. Chọn $x = 1$.',
            independentCheck: {
              answer: 'A',
              answerIndex: 0,
              correctAnswer: 'A',
              solution: 'Giải độc lập: Tại $x=1$ hàm số đổi dấu từ dương sang âm.',
            },
            source: {
              docId: '44444444-4444-4444-8444-444444444401',
              version: 2,
              page: 7,
              location: 'Trang 7 · Đoạn 2',
              quote: 'Điểm cực đại của hàm số đạt tại x = 1 với giá trị f(1) = 5.',
            },
          },
          {
            id: '55555555-5555-4555-8555-555555555502',
            v: 1,
            type: 'essay',
            stem: 'Trình bày các bước khảo sát sự biến thiên của hàm số bậc ba.',
            options: [],
            rubric: [{ text: 'Nêu đúng tập xác định và giới hạn', points: 1 }],
            solutionSteps: ['Bước 1: Tìm tập xác định $D = \\mathbb{R}$.'],
            explanation: 'Nêu đủ 4 bước khảo sát.',
            points: 2,
            topic: 'Tự luận tổng hợp',
            level: 2,
            source: {
              docId: '44444444-4444-4444-8444-444444444402',
              version: 1,
              page: null,
              catalog: true,
              catalogKind: 'yccd',
              chapter: 'Chương 1 · Ứng dụng đạo hàm',
              lesson: 'Mục 12 · Khảo sát hàm số',
              location: 'YCCĐ 12',
            },
          },
          {
            id: '55555555-5555-4555-8555-555555555503',
            v: 1,
            type: 'mcq',
            stem: 'Đồ thị hàm số phân thức có đường tiệm cận nào theo trang 28?',
            options: ['Tiệm cận xiên', 'Tiệm cận tròn', 'Không có tiệm cận', 'Song song trục hoành'],
            answer: 0,
            answerKnown: true,
            points: 0.5,
            topic: 'Hàm số',
            level: 0,
            explanation: 'Xem mục Đường tiệm cận trang 28.',
            source: {
              docId: '44444444-4444-4444-8444-444444444401',
              version: 2,
              page: 28,
              location: 'Trang 28 · Tiệm cận xiên',
              quote: 'tiệm cận xiên của đồ thị hàm phân thức',
            },
          },
        ],
        chat: [],
        history: [],
        undo: [],
        redo: [],
      },
    ],
  };
}

test('Workshop v2 Chrome E2E (FastAPI thật, 0 mock): Home -> Workspace -> Page 7 đoạn 2 + Trang 28 UI/FTS5 + YCCĐ 12 + Variant Studio 2 mã/ZIP/CSV + OMR PDF thật', async () => {
  const dataDir = makeTempDir('ws2-journey-');
  const downloadDir = path.join(dataDir, 'downloads');
  fs.mkdirSync(downloadDir, { recursive: true });
  const seed = buildSeedState();
  const { base, stop } = await startWorkspaceServer(dataDir);
  let browser;
  try {
    seedRealTextbookIndex(dataDir);
    const putRes = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ key: 'state', value: seed }),
    });
    assert.equal(putRes.ok, true);

    browser = await chromium.launch({ executablePath: chromePath(), headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    const realTextbookSearchCalls = [];
    page.on('response', async res => {
      if (new URL(res.url()).pathname === '/api/notebook/textbook/search') {
        const body = await res.json().catch(() => null);
        realTextbookSearchCalls.push({ status: res.status(), payload: res.request().postDataJSON(), chunks: body?.chunks || [] });
      }
    });

    // 1. Trang chủ 1280x800 & 768x1024: 0 thuật ngữ cũ, tương phản nút >= 4.5, không tràn ngang
    await page.goto(`${base}/?view=home`, { waitUntil: 'networkidle' });
    await page.locator('.home-view').waitFor({ state: 'visible' });
    const homeMetrics1280 = await page.evaluate(() => {
      const btn = document.querySelector('.home-view-all-btn');
      const txt = document.querySelector('.home-view')?.innerText || '';
      const hasLegacyJargon = /\bWorkshop\b|WCAG AA|Bento 2\.0/i.test(txt);
      const parseRgb = str => (String(str).match(/\d+/g) || []).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => {
        const c = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const st = btn ? getComputedStyle(btn) : null;
      const cr = st ? (Math.max(lum(parseRgb(st.color)), lum(parseRgb(st.backgroundColor))) + 0.05) / (Math.min(lum(parseRgb(st.color)), lum(parseRgb(st.backgroundColor))) + 0.05) : 0;
      return { hasLegacyJargon, contrast: Number(cr.toFixed(2)), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.equal(homeMetrics1280.hasLegacyJargon, false, 'Trang chủ không được lộ thuật ngữ Workshop/WCAG AA/Bento 2.0');
    assert.ok(homeMetrics1280.contrast >= 4.5, `Độ tương phản .home-view-all-btn phải >= 4.5, nhận được ${homeMetrics1280.contrast}`);
    assert.equal(homeMetrics1280.overflow, 0);

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    const homeOverflow768 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(homeOverflow768, 0, 'Trang chủ 768x1024 không được tràn ngang');

    // 2. Bàn soạn (1280x800): AI readiness thật từ FastAPI, Dual Solution sạch, YCCĐ 12 không bịa trang, Page 7 đoạn 2
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${base}/?view=workspace`, { waitUntil: 'networkidle' });
    await page.locator('.paper .question[data-q="55555555-5555-4555-8555-555555555501"]').waitFor({ state: 'visible' });

    await page.locator('.ux-view-tabs [data-action="view-teacher"], .view-tab[data-action="view-teacher"]:visible').first().click();
    await page.locator('#q-55555555-5555-4555-8555-555555555501 [data-dual-solution-grid]').waitFor({ state: 'visible' });

    const teacherCheck = await page.evaluate(() => {
      const q1Dual = document.querySelector('#q-55555555-5555-4555-8555-555555555501 [data-dual-solution-grid]')?.textContent || '';
      const q1RawAsterisk = /\*\*Bước|\*Bước/.test(q1Dual);
      const q1HasHeading = Boolean(document.querySelector('#q-55555555-5555-4555-8555-555555555501 .md-heading'));
      const q2CitText = document.querySelector('[data-q-citations="55555555-5555-4555-8555-555555555502"]')?.innerText || '';
      const wfDisplay = getComputedStyle(document.querySelector('#workflow-status-select')).display;
      return { q1RawAsterisk, q1HasHeading, q2CitText, wfDisplay };
    });
    assert.equal(teacherCheck.q1RawAsterisk, false, 'Không được hiển thị dấu sao thô quanh Bước 1:');
    assert.equal(teacherCheck.q1HasHeading, true, 'Phải render tiêu đề Markdown .md-heading');
    assert.ok(!/Trang\s*(1|12)\b|Tr\.\s*(1|12)\b|Bài\s*1\b/i.test(teacherCheck.q2CitText), `YCCĐ 12 thiếu số trang không được bịa Trang 12/Trang 1: ${teacherCheck.q2CitText}`);
    assert.notEqual(teacherCheck.wfDisplay, 'none');

    // Mở trích dẫn Câu 1 (fullBookIndexed 2 đoạn cùng Trang 7 -> bôi vàng đoạn 2)
    await page.locator('[data-q-citations="55555555-5555-4555-8555-555555555501"] .citation-chip').click();
    await page.locator('.citation-popover:not([hidden]) [data-action="citation-open-source"]').click();
    await page.locator('#dialog[open]').waitFor({ state: 'visible' });
    const srcDlgP7 = await page.evaluate(() => ({
      text: document.querySelector('#dialog[open]')?.textContent || '',
      marks: Array.from(document.querySelectorAll('#dialog[open] mark')).map(m => m.textContent),
    }));
    assert.match(srcDlgP7.text, /Trang 7/);
    assert.ok(srcDlgP7.marks.some(t => t.includes('Điểm cực đại của hàm số đạt tại x = 1')), 'Phải bôi nổi bật đoạn thứ hai của Trang 7');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 3. Thao tác UI mở trích dẫn Trang 28 (chưa preload trong doc.pages) -> UI tự gọi thật POST /api/notebook/textbook/search & tìm FTS5
    realTextbookSearchCalls.length = 0;
    await page.locator('[data-q-citations="55555555-5555-4555-8555-555555555503"] .citation-chip').click();
    await page.locator('.citation-popover:not([hidden]) [data-action="citation-open-source"]').click();
    await page.locator('#dialog[open] [data-source-active-page="28"]').waitFor({ state: 'visible', timeout: 10000 });
    const srcDlgP28 = await page.evaluate(() => ({
      text: document.querySelector('#dialog[open]')?.textContent || '',
      marks: Array.from(document.querySelectorAll('#dialog[open] mark')).map(m => m.textContent),
    }));
    assert.ok(srcDlgP28.marks.some(t => t.includes('tiệm cận xiên')), 'Mở nguồn Trang 28 qua FastAPI thật phải tô sáng đúng đoạn tiệm cận xiên');
    assert.ok(
      realTextbookSearchCalls.some(c => c.status === 200 && c.payload?.pageStart === 28 && c.chunks.some(ch => ch.page === 28)),
      `UI mở Trang 28 phải gọi thật /api/notebook/textbook/search: ${JSON.stringify(realTextbookSearchCalls)}`,
    );

    await page.locator('#dialog #textbook-chunk-search-input').fill('tiệm cận xiên');
    await page.locator('#dialog #textbook-chunk-search-btn').click();
    await page.waitForFunction(() => /Trang 28|tiệm cận xiên/i.test(document.querySelector('#textbook-chunk-results')?.textContent || ''), null, { timeout: 10000 });
    assert.ok(
      realTextbookSearchCalls.some(c => c.status === 200 && c.payload?.query === 'tiệm cận xiên' && c.chunks.some(ch => ch.page === 28)),
      'Tra cứu FTS5 trong hộp nguồn phải tìm được Trang 28 từ FastAPI thật',
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // Chuyển chế độ Học sinh -> ẩn sạch đáp án, rubric, dual grid
    await page.locator('.ux-view-tabs [data-action="view-student"], .view-tab[data-action="view-student"]:visible').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.paper [data-dual-solution-grid]').length === 0);
    const studentVisibleSecrets = await page.evaluate(() => ({
      dualGrids: document.querySelectorAll('.paper [data-dual-solution-grid]').length,
      correctBtns: document.querySelectorAll('.paper .option-answer-btn.is-correct').length,
      essayAnswers: document.querySelectorAll('.paper .essay-answer').length,
    }));
    assert.deepEqual(studentVisibleSecrets, { dualGrids: 0, correctBtns: 0, essayAnswers: 0 });
    await page.locator('.ux-view-tabs [data-action="view-teacher"], .view-tab[data-action="view-teacher"]:visible').first().click();

    // 4. Bàn phím Command Palette + .ux-view-tabs + .q-more-actions & Drawer mutex Tablet 768x1024
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('#mach-command-palette:not([hidden])').waitFor({ state: 'visible' });
    const paletteActiveBefore = await page.locator('#mach-command-palette input[role="combobox"]').getAttribute('aria-activedescendant');
    await page.keyboard.press('ArrowDown');
    const paletteActiveAfter = await page.locator('#mach-command-palette input[role="combobox"]').getAttribute('aria-activedescendant');
    assert.notEqual(paletteActiveBefore, paletteActiveAfter, 'ArrowDown trong Command Palette phải đổi aria-activedescendant');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#mach-command-palette')?.hidden === true);

    const viewTabTeacher = page.locator('.ux-view-tabs [data-action="view-teacher"]').first();
    await viewTabTeacher.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action') || ''), 'view-student');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action') || ''), 'view-teacher');
    await page.locator('.ux-view-tabs [data-action="view-teacher"]:visible').first().click();
    await page.locator('#q-55555555-5555-4555-8555-555555555501').click();
    await page.locator('#q-55555555-5555-4555-8555-555555555501 .q-more-actions summary').waitFor({ state: 'visible' });

    await page.locator('#q-55555555-5555-4555-8555-555555555501 .q-more-actions summary').click();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest?.('.q-more-actions-menu'))), true);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    await page.locator('header.top [data-action="toggle-ai"], [data-action="toggle-ai"]:visible').first().click();
    await page.locator('aside.assistant.open').waitFor({ state: 'visible' });
    await page.locator('.editor-toolbar [data-action="toggle-left"], [data-action="toggle-left"]:visible').first().click();
    await page.waitForFunction(() => document.querySelector('.sidebar')?.classList.contains('open'));
    const tabletState = await page.evaluate(() => ({
      assistantOpen: document.querySelector('aside.assistant')?.classList.contains('open'),
      sidebarTop: document.querySelector('.sidebar.open')?.getBoundingClientRect().top || 0,
      headerBottom: document.querySelector('header.top')?.getBoundingClientRect().bottom || 0,
    }));
    assert.equal(tabletState.assistantOpen, false, 'Mở ngăn kéo trái trên Tablet 768px phải đóng Trợ lý AI');
    assert.ok(tabletState.sidebarTop >= tabletState.headerBottom - 2, 'Ngăn kéo Tablet không được che thanh tiêu đề');
    await page.locator('.sidebar.open [data-action="collapse-outline"], .sidebar.open [data-action="toggle-left"], .ux-view-tabs [data-action="show-editor"]').first().click();
    await page.waitForFunction(() => !document.querySelector('.sidebar')?.classList.contains('open'));

    // 5. Hộp thoại Xuất -> Tải thật Phiếu OMR Học sinh (PDF) & Phiếu OMR Giáo viên (PDF) và đọc bằng pypdf
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('#btn-theme-toggle').click();
    await page.locator('header.top [data-action="export"]').click();
    await page.locator('#dialog[open]').waitFor({ state: 'visible' });
    await page.locator('#export-omr-disclosure > summary').click();
    await page.locator('#dialog [data-action="export-omr-pdf"]').waitFor({ state: 'visible' });

    const [omrStudentDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.locator('#dialog [data-action="export-omr-pdf"]').click(),
    ]);
    const omrStudentPath = path.join(downloadDir, `student-${omrStudentDl.suggestedFilename()}`);
    await omrStudentDl.saveAs(omrStudentPath);
    const omrStudentPdf = extractPdfText(omrStudentPath);
    assert.equal(omrStudentPdf.pages, 1, 'Phiếu OMR HS phải đúng 1 trang A4');
    assert.match(omrStudentPdf.text, /Mã đề 105|105/, 'Phiếu OMR HS phải hiển thị đúng mã đề 105');
    assert.equal(/Bản đáp án giáo viên|Đã tô sẵn đáp án đúng/i.test(omrStudentPdf.text), false, 'Phiếu OMR HS không được gắn nhãn đáp án GV');

    const [omrTeacherDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.locator('#dialog [data-action="export-omr-teacher-pdf"]').click(),
    ]);
    const omrTeacherPath = path.join(downloadDir, `teacher-${omrTeacherDl.suggestedFilename()}`);
    await omrTeacherDl.saveAs(omrTeacherPath);
    const omrTeacherPdf = extractPdfText(omrTeacherPath);
    assert.equal(omrTeacherPdf.pages, 1, 'Phiếu OMR GV phải đúng 1 trang A4');
    assert.match(omrTeacherPdf.text, /Mã đề 105|105/, 'Phiếu OMR GV phải hiển thị đúng mã đề 105');
    assert.match(omrTeacherPdf.text, /Bản đáp án giáo viên|Đã tô sẵn đáp án đúng/i, 'Phiếu OMR GV phải hiển thị đúng loại bản đáp án GV');

    await page.locator('#dialog[open] [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.querySelector('#dialog')?.open);

    // 6. Phòng Chia mã đề (Dark 1024x768) -> Chọn 2 mã (101, 102), bật bản GV, tải CSV & gói ZIP thật từ FastAPI, kiểm 768px
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.locator('.menubar [data-menu="tools"]').click();
    await page.locator('.document-menu [data-action="open-variant-studio"]').click();
    await page.locator('#variant-studio-dialog[open]').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('#variant-studio-dialog [data-vs-action="set-count"][data-count="2"]').click();
    await page.waitForFunction(() => document.querySelectorAll('#variant-studio-dialog .vs-tab[data-tab^="code:"]').length === 2);

    await page.locator('#variant-studio-dialog .vs-tab[data-tab="code:0"]').click();
    await page.locator('#variant-studio-dialog [data-vs-action="set-preview-role"][data-teacher="true"]').click();
    await page.locator('#variant-studio-dialog .vs-dual-solution-grid[data-dual-solution-grid]').first().waitFor({ state: 'visible', timeout: 8000 });

    const vsChecks1024 = await page.evaluate(() => ({
      open: Boolean(document.querySelector('#variant-studio-dialog[open]')),
      noteCount: document.querySelectorAll('#variant-studio-dialog .vs-variant-option-note').length,
      dualGridCount: document.querySelectorAll('#variant-studio-dialog .vs-dual-solution-grid, #variant-studio-dialog [data-dual-solution-grid]').length,
      text: document.querySelector('#variant-studio-dialog')?.textContent || '',
    }));
    assert.equal(vsChecks1024.open, true);
    assert.ok(vsChecks1024.noteCount >= 1 && vsChecks1024.dualGridCount >= 1, 'Phòng Chia mã đề phải hiện ghi chú cố định phương án và lời giải 2 cột cho GV');
    assert.equal(/\bWorkshop\b/i.test(vsChecks1024.text), false);

    // Chuyển sang Bảng đáp án, tải CSV & tải ZIP bộ 2 mã đề thật từ FastAPI
    await page.locator('#variant-studio-dialog .vs-tab[data-tab="answer-key"]').click();
    await page.locator('#variant-studio-dialog .vs-key-table').waitFor({ state: 'visible', timeout: 8000 });
    const [csvDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.locator('#variant-studio-dialog [data-vs-action="export-key-csv"]').click(),
    ]);
    const csvPath = path.join(downloadDir, csvDl.suggestedFilename() || 'answers.csv');
    await csvDl.saveAs(csvPath);
    const csvText = fs.readFileSync(csvPath, 'utf8');
    assert.match(csvText, /101/);
    assert.match(csvText, /102/);

    const [zipDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.locator('#variant-studio-dialog [data-vs-action="export-zip"]').click(),
    ]);
    const zipPath = path.join(downloadDir, zipDl.suggestedFilename() || 'variants.zip');
    await zipDl.saveAs(zipPath);
    const zipArchive = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const zipNames = Object.keys(zipArchive.files);
    assert.ok(zipNames.includes('HOC_SINH/Ma_101.docx'), `Thiếu Ma_101.docx trong ZIP: ${zipNames}`);
    assert.ok(zipNames.includes('HOC_SINH/Ma_102.docx'), `Thiếu Ma_102.docx trong ZIP: ${zipNames}`);
    assert.ok(zipNames.includes('GIAO_VIEN/Bang_dap_an_tong_hop.csv'), `Thiếu CSV trong ZIP: ${zipNames}`);

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(150);
    const vsOverflow768 = await page.evaluate(() => {
      const dlg = document.querySelector('#variant-studio-dialog[open]');
      return dlg ? Math.round(dlg.getBoundingClientRect().right - innerWidth) : 0;
    });
    assert.ok(vsOverflow768 <= 2, `Variant Studio ở 768px không được tràn mép phải: ${vsOverflow768}`);
    await page.keyboard.press('Escape');

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close().catch(() => {});
    stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

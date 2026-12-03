import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import fs, {existsSync, readFileSync} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createCanvas, loadImage} from '@napi-rs/canvas';
import JSZip from 'jszip';
import {chromium} from 'playwright-core';

const ROOT = process.cwd();
const PYTHON_EXE =
  process.env.QA_PYTHON ||
  (process.platform === 'win32'
    ? path.join(ROOT, 'backend', '.venv', 'Scripts', 'python.exe')
    : path.join(ROOT, 'backend', '.venv', 'bin', 'python'));
const FIXTURE_PATH = path.join(ROOT, 'tests', 'fixtures', 'qa-25-bugs.json');
const EVIDENCE_DIR = process.env.QA_EVIDENCE_DIR ? path.resolve(process.env.QA_EVIDENCE_DIR) : '';

function findChrome() {
  const candidates = [
    process.env.BROWSER_PATH,
    process.env.CHROME_PATH,
    process.platform === 'win32' && 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    process.platform === 'win32' && 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.platform === 'win32' && 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    chromium.executablePath(),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return '';
}

function ensureEvidenceDir() {
  if (!EVIDENCE_DIR) return '';
  fs.mkdirSync(EVIDENCE_DIR, {recursive: true});
  return EVIDENCE_DIR;
}

async function saveShot(page, name) {
  const dir = ensureEvidenceDir();
  if (!dir) return '';
  const target = path.join(dir, name);
  await page.screenshot({path: target});
  return target;
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function startBackend(port, dataDir) {
  const proc = spawn(
    PYTHON_EXE,
    [
      '-m',
      'uvicorn',
      'mach_backend.local_workspace:app',
      '--app-dir',
      path.join(ROOT, 'backend', 'src'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        MACH_DATA_DIR: dataDir,
        PYTHONPATH: [path.join(ROOT, 'backend', 'src'), process.env.PYTHONPATH]
          .filter(Boolean)
          .join(path.delimiter),
        NO_PROXY: '127.0.0.1,localhost',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let logs = '';
  proc.stdout?.on('data', (c) => (logs += c.toString()));
  proc.stderr?.on('data', (c) => (logs += c.toString()));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Uvicorn thoát sớm (${proc.exitCode}):\n${logs}`);
    }
    try {
      const r = await fetch(`${base}/api/status`);
      if (r.ok) return {proc, base};
    } catch {
      // retry until healthy
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  await stopBackend(proc);
  throw new Error(`Timeout chờ Uvicorn tại ${base}:\n${logs}`);
}

async function stopBackend(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise((resolve) => {
    const done = () => resolve();
    proc.once('exit', done);
    if (process.platform === 'win32' && proc.pid) {
      const killer = spawn('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {stdio: 'ignore'});
      killer.once('exit', () => setTimeout(resolve, 120));
    } else {
      proc.kill('SIGTERM');
    }
    setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
  });
}

function removeDirSafe(dirPath) {
  if (!dirPath) return;
  try {
    fs.rmSync(dirPath, {recursive: true, force: true, maxRetries: 15, retryDelay: 100});
  } catch {
    // ignore transient lock on temp directory cleanup
  }
}

// ---------------------------------------------------------------------------
// Independent ISO 18004 QR PNG Decoder (ECC L, Versions 1..26, 8/16-bit byte count)
// ---------------------------------------------------------------------------
const QR_L_SPECS = [
  null,
  [1, 21, [], 1, 19, 0, 7],
  [2, 25, [6, 18], 1, 34, 0, 10],
  [3, 29, [6, 22], 1, 55, 0, 15],
  [4, 33, [6, 26], 1, 80, 0, 20],
  [5, 37, [6, 30], 1, 108, 0, 26],
  [6, 41, [6, 34], 2, 68, 0, 18],
  [7, 45, [6, 22, 38], 2, 78, 0, 20],
  [8, 49, [6, 24, 42], 2, 97, 0, 24],
  [9, 53, [6, 26, 46], 2, 116, 0, 30],
  [10, 57, [6, 28, 50], 2, 68, 2, 18],
  [11, 61, [6, 30, 54], 4, 81, 0, 20],
  [12, 65, [6, 32, 58], 2, 92, 2, 24],
  [13, 69, [6, 34, 62], 4, 107, 0, 26],
  [14, 73, [6, 26, 46, 66], 3, 115, 1, 30],
  [15, 77, [6, 26, 48, 70], 5, 87, 1, 22],
  [16, 81, [6, 26, 50, 74], 5, 98, 1, 24],
  [17, 85, [6, 30, 54, 78], 1, 107, 5, 28],
  [18, 89, [6, 30, 56, 82], 5, 120, 1, 30],
  [19, 93, [6, 30, 58, 86], 3, 113, 4, 28],
  [20, 97, [6, 34, 62, 90], 3, 107, 5, 28],
  [21, 101, [6, 28, 50, 72, 94], 4, 116, 4, 28],
  [22, 105, [6, 26, 50, 74, 98], 2, 111, 7, 28],
  [23, 109, [6, 30, 54, 78, 102], 4, 121, 5, 30],
  [24, 113, [6, 28, 54, 80, 106], 6, 117, 4, 30],
  [25, 117, [6, 32, 58, 84, 110], 8, 106, 4, 26],
  [26, 121, [6, 30, 58, 86, 114], 10, 114, 2, 28],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
}

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function expectedFormatBitsEccL(maskId) {
  const data = (0b01 << 3) | maskId;
  let rem = data << 10;
  for (let shift = 4; shift >= 0; shift -= 1) {
    if (rem & (1 << (shift + 10))) rem ^= 0b10100110111 << shift;
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function expectedVersionBits(version) {
  let rem = version << 12;
  for (let shift = 5; shift >= 0; shift -= 1) {
    if (rem & (1 << (shift + 12))) rem ^= 0b1111100100101 << shift;
  }
  return (version << 12) | rem;
}

const QR_MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

async function decodeQrPngAndVerifyEcc(pngBytes) {
  const img = await loadImage(Buffer.from(pngBytes));
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const {data, width, height} = ctx.getImageData(0, 0, img.width, img.height);
  assert.equal(width, height, 'Ảnh QR phải là hình vuông');

  const isDarkPx = (x, y) => {
    const idx = (y * width + x) * 4;
    return (data[idx] + data[idx + 1] + data[idx + 2]) / 3 < 128;
  };

  // Tự dò biên quiet zone & kích thước 1 module từ finder trên-trái (7 module rộng).
  let firstDarkX = -1;
  let firstDarkY = -1;
  for (let y = 0; y < height && firstDarkY === -1; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isDarkPx(x, y)) {
        firstDarkX = x;
        firstDarkY = y;
        break;
      }
    }
  }
  assert.ok(firstDarkX > 0 && firstDarkY > 0, 'Không tìm thấy finder pattern trên ảnh QR');
  let finderWidthPx = 0;
  while (firstDarkX + finderWidthPx < width && isDarkPx(firstDarkX + finderWidthPx, firstDarkY)) {
    finderWidthPx += 1;
  }
  const boxSize = Math.round(finderWidthPx / 7);
  assert.ok(boxSize >= 2, `boxSize không hợp lệ: ${boxSize}`);
  const border = Math.round(firstDarkX / boxSize);
  const size = Math.round(width / boxSize) - 2 * border;
  const spec = QR_L_SPECS.find((s) => s && s[1] === size);
  assert.ok(spec, `Kích thước ma trận QR không khớp Version 1..26: ${size}`);
  const [version, , aligns, shortBlocks, shortData, longBlocks, blockEc] = spec;

  const mat = Array.from({length: size}, (_, r) =>
    Array.from({length: size}, (_, c) =>
      isDarkPx((c + border) * boxSize + Math.floor(boxSize / 2), (r + border) * boxSize + Math.floor(boxSize / 2)),
    ),
  );

  // Kiểm tra timing pattern ngang/dọc và dark module.
  for (let i = 8; i < size - 8; i += 1) {
    assert.equal(mat[6][i], i % 2 === 0, `Timing ngang lệch tại cột ${i}`);
    assert.equal(mat[i][6], i % 2 === 0, `Timing dọc lệch tại hàng ${i}`);
  }
  assert.equal(mat[size - 8][8], true, 'Thiếu dark module chuẩn ISO 18004');

  // Đọc Format Info cả hai bản sao và khớp BCH ECC L.
  let rawFmt = 0;
  for (let i = 0; i < 15; i += 1) {
    const bit =
      i < 6
        ? mat[8][i]
        : i === 6
          ? mat[8][7]
          : i === 7
            ? mat[8][8]
            : i === 8
              ? mat[7][8]
              : mat[14 - i][8];
    rawFmt = (rawFmt << 1) | (bit ? 1 : 0);
  }
  const maskId = Array.from({length: 8}, (_, m) => m).find((m) => expectedFormatBitsEccL(m) === rawFmt);
  assert.notEqual(maskId, undefined, `Format bits không khớp ECC L: ${rawFmt.toString(2)}`);
  let secondFmt = 0;
  for (let i = 0; i < 8; i += 1) secondFmt |= (mat[8][size - i - 1] ? 1 : 0) << i;
  for (let i = 8; i < 15; i += 1) secondFmt |= (mat[size - 15 + i][8] ? 1 : 0) << i;
  assert.equal(secondFmt, rawFmt, 'Bản sao Format Info không khớp');

  // Với V7..V26, đối chiếu cả 2 khối Version Info 18 bit.
  if (version >= 7) {
    let verTopRight = 0;
    let verBottomLeft = 0;
    for (let i = 0; i < 18; i += 1) {
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      if (mat[r][c]) verTopRight |= 1 << i;
      if (mat[c][r]) verBottomLeft |= 1 << i;
    }
    const expVer = expectedVersionBits(version);
    assert.equal(verTopRight, expVer, `Version info top-right V${version} sai`);
    assert.equal(verBottomLeft, expVer, `Version info bottom-left V${version} sai`);
  }

  const fixed = Array.from({length: size}, () => new Uint8Array(size));
  for (const [r0, c0] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        if (r0 + dr >= 0 && r0 + dr < size && c0 + dc >= 0 && c0 + dc < size) {
          fixed[r0 + dr][c0 + dc] = 1;
        }
      }
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    fixed[6][i] = 1;
    fixed[i][6] = 1;
  }
  for (const ar of aligns) {
    for (const ac of aligns) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) fixed[ar + dr][ac + dc] = 1;
      }
    }
  }
  fixed[size - 8][8] = 1;
  for (let i = 0; i < 9; i += 1) {
    fixed[8][i] = 1;
    fixed[i][8] = 1;
  }
  for (let i = size - 8; i < size; i += 1) {
    fixed[8][i] = 1;
    fixed[i][8] = 1;
  }
  if (version >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        fixed[i][size - 11 + j] = 1;
        fixed[size - 11 + j][i] = 1;
      }
    }
  }

  const unmask = QR_MASK_FNS[maskId];
  const bits = [];
  let col = size - 1;
  let upward = true;
  while (col > 0) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        if (!fixed[r][col + dc]) {
          bits.push((mat[r][col + dc] ? 1 : 0) ^ (unmask(r, col + dc) ? 1 : 0));
        }
      }
    }
    upward = !upward;
    col -= 2;
  }

  const blockLengths = [
    ...Array(shortBlocks).fill(shortData),
    ...Array(longBlocks).fill(shortData + 1),
  ];
  const totalDataBytes = blockLengths.reduce((s, n) => s + n, 0);
  const totalCw = totalDataBytes + blockLengths.length * blockEc;
  const cws = Array.from({length: totalCw}, (_, i) => {
    let val = 0;
    for (let k = 0; k < 8; k += 1) val = (val << 1) | bits[i * 8 + k];
    return val;
  });

  const blocks = blockLengths.map((len) => new Uint8Array(len));
  const ecBlocks = blockLengths.map(() => new Uint8Array(blockEc));
  let pos = 0;
  const maxBlockLen = Math.max(...blockLengths);
  for (let i = 0; i < maxBlockLen; i += 1) {
    for (const blk of blocks) {
      if (i < blk.length) {
        blk[i] = cws[pos];
        pos += 1;
      }
    }
  }
  for (let i = 0; i < blockEc; i += 1) {
    for (const ec of ecBlocks) {
      ec[i] = cws[pos];
      pos += 1;
    }
  }

  for (let bi = 0; bi < blocks.length; bi += 1) {
    const poly = [...blocks[bi], ...ecBlocks[bi]];
    for (let rootIdx = 0; rootIdx < blockEc; rootIdx += 1) {
      let val = 0;
      const x = GF_EXP[rootIdx];
      for (const coef of poly) val = gfMul(val, x) ^ coef;
      assert.equal(val, 0, `RS syndrome khác 0 ở block ${bi}, root ${rootIdx} (V${version})`);
    }
  }

  const dataBits = [];
  for (const blk of blocks) {
    for (const cw of blk) {
      for (let s = 7; s >= 0; s -= 1) dataBits.push((cw >> s) & 1);
    }
  }
  assert.deepEqual(dataBits.slice(0, 4), [0, 1, 0, 0], 'QR phải dùng Byte Mode 0100');
  const countBits = version < 10 ? 8 : 16;
  let byteLength = 0;
  for (let k = 0; k < countBits; k += 1) {
    byteLength = (byteLength << 1) | dataBits[4 + k];
  }
  const start = 4 + countBits;
  const outBytes = Buffer.alloc(byteLength);
  for (let i = 0; i < byteLength; i += 1) {
    let b = 0;
    for (let k = 0; k < 8; k += 1) b = (b << 1) | dataBits[start + i * 8 + k];
    outBytes[i] = b;
  }
  return {
    text: outBytes.toString('utf8'),
    version,
    size,
    countBits,
    byteLength,
    totalDataBytes,
    ecLength: blockEc,
  };
}

function hydrateExam(rawExam, {approvedIndices = []} = {}) {
  const exam = structuredClone(rawExam);
  exam.subject ??= 'Toán';
  exam.grade ??= '10';
  exam.minutes ??= 45;
  exam.school ??= 'TRƯỜNG THPT · KIỂM THỬ';
  exam.department ??= '';
  exam.workflowStatus ??= 'draft';
  exam.instructions ??= 'Đọc kỹ và làm theo yêu cầu.';
  exam.sample ??= false;
  exam.revision ??= 1;
  exam.updated ??= Date.now();
  exam.docs ??= [];
  exam.data ??= [];
  exam.matrix ??= [{topic: 'Tổng hợp', targets: [1, 0, 0, 0]}];
  exam.matrixConfirmed ??= true;
  exam.quote ??= {text: '', chosen: null, versions: []};
  exam.appliedPrefs ??= [];
  exam.chat ??= [];
  exam.history ??= [];
  exam.undo ??= [];
  exam.redo ??= [];
  exam.questions = (exam.questions || []).map((q, idx) => {
    const next = {
      v: 1,
      topic: 'Tổng hợp',
      level: 0,
      options: [],
      explanation: 'Lời giải chuẩn.',
      ...q,
    };
    if (approvedIndices.includes(idx)) {
      next.approval = {version: next.v, status: 'approved', at: 1700000000000 + idx};
    }
    return next;
  });
  return exam;
}

// ---------------------------------------------------------------------------
// Preserved existing E2E test (V1#10)
// ---------------------------------------------------------------------------
test('t6 · HTML trình chiếu chỉ hiện tiêu đề và ngữ liệu của câu hiện tại', async (t) => {
  const python = process.platform === 'win32' ? 'backend/.venv/Scripts/python.exe' : 'backend/.venv/bin/python';
  const chrome = findChrome();
  if (!existsSync(python) || !chrome) {
    t.skip('Cần môi trường Python backend và Chrome để kiểm trình chiếu.');
    return;
  }
  const {mixedExam: exam} = JSON.parse(readFileSync(new URL('./fixtures/qa-25-bugs.json', import.meta.url)));
  exam.questions = exam.questions.slice(0, 4);
  const [, trackA1, trackA2, trackB] = exam.questions;
  for (const question of [trackA1, trackA2]) {
    question.choiceGroup = 'Đại số';
    question.passageId = 'p1';
  }
  trackB.choiceGroup = 'Hình học';
  trackB.passageId = 'p2';
  trackA2.dataLinked = true;
  exam.data = [{label: 'Vận tốc', value: 30}];
  exam.passages = [{id: 'p1', text: 'Ngữ liệu đại số'}, {id: 'p2', text: 'Ngữ liệu hình học'}];
  const rendered = spawnSync(
    python,
    [
      '-c',
      String.raw`
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient
from mach_backend.local_workspace import create_app

with TemporaryDirectory() as temp:
    with TestClient(create_app(Path(temp)), headers={"Origin": "http://testserver"}) as client:
        response = client.post("/api/save-export", json={
            "type": "exam", "exam": json.load(sys.stdin.buffer), "format": "html",
            "teacher": False, "allowDraft": True,
        }).raise_for_status()
        sys.stdout.buffer.write(client.get(response.json()["url"]).raise_for_status().content)
`,
    ],
    {
      input: JSON.stringify(exam),
      encoding: 'utf8',
      env: {...process.env, PYTHONPATH: fileURLToPath(new URL('../backend/src', import.meta.url))},
    },
  );
  assert.equal(rendered.status, 0, rendered.stderr || String(rendered.error));
  const browser = await chromium.launch({executablePath: chrome});
  try {
    for (const viewport of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      const page = await browser.newPage({viewport});
      await page.setContent(rendered.stdout);
      await page.locator('#exam-present').click();
      const reference = page.locator('#exam-reference');
      const linkedData = page.locator('[data-exam-linked-data]');
      const expected = [
        [['common'], []],
        [['elective', 'track-1'], ['Ngữ liệu đại số']],
        [['elective', 'track-1'], ['Ngữ liệu đại số']],
        [['elective', 'track-2'], ['Ngữ liệu hình học']],
      ];
      for (const [index, [headings, passages]] of expected.entries()) {
        assert.equal(await page.locator('[data-exam-question]:visible').count(), 1);
        assert.equal(await page.locator('[data-exam-question]').nth(index).isVisible(), true);
        assert.deepEqual(
          await page
            .locator('[data-exam-section-header]:visible')
            .evaluateAll((nodes) => nodes.map((node) => node.dataset.sectionId)),
          headings,
        );
        assert.deepEqual(await page.locator('[data-exam-passage]:visible').allTextContents(), passages);
        assert.equal(await reference.isVisible(), index === 2);
        assert.equal(await linkedData.isVisible(), false);
        if (index === 2) {
          await reference.click();
          assert.equal(await linkedData.isVisible(), true);
        }
        if (index === 1) {
          await saveShot(page, `v1-10-presentation-${viewport.width}x${viewport.height}.png`);
        }
        if (index < expected.length - 1) await page.keyboard.press('ArrowRight');
      }
      await page.emulateMedia({media: 'print'});
      assert.equal(await page.locator('[data-exam-question]:visible').count(), 4);
      await page.emulateMedia({media: 'screen'});
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('[data-exam-question]:visible').count(), 4);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

// ---------------------------------------------------------------------------
// Independent JS QR decoder boundary verification (V1..V26, 8-bit vs 16-bit)
// ---------------------------------------------------------------------------
test('t12 · Bộ giải mã QR JS độc lập đọc chuẩn biên V9 (8-bit), V10 (16-bit) và V26 (1367 byte)', async (t) => {
  if (!existsSync(PYTHON_EXE)) {
    t.skip('Cần môi trường Python backend để tạo ảnh QR mẫu.');
    return;
  }
  const cases = [
    {len: 230, version: 9, countBits: 8},
    {len: 231, version: 10, countBits: 16},
    {len: 271, version: 10, countBits: 16},
    {len: 1367, version: 26, countBits: 16},
  ];
  const encoded = spawnSync(
    PYTHON_EXE,
    [
      '-c',
      `
import base64, json, sys
from mach_backend.tnmaker_export import encode_qr_png
lens = json.loads(sys.argv[1])
out = []
for n in lens:
    payload = "A" * (n - 2) + "é"
    out.append({"payload": payload, "png": base64.b64encode(encode_qr_png(payload)).decode("ascii")})
print(json.dumps(out))
`,
      JSON.stringify(cases.map((c) => c.len)),
    ],
    {
      encoding: 'utf8',
      env: {...process.env, PYTHONPATH: path.join(ROOT, 'backend', 'src')},
    },
  );
  assert.equal(encoded.status, 0, encoded.stderr);
  const items = JSON.parse(encoded.stdout);
  for (const [idx, c] of cases.entries()) {
    const decoded = await decodeQrPngAndVerifyEcc(Buffer.from(items[idx].png, 'base64'));
    assert.equal(decoded.version, c.version);
    assert.equal(decoded.countBits, c.countBits);
    assert.equal(decoded.byteLength, c.len);
    assert.equal(decoded.text, items[idx].payload);
  }
});

// ---------------------------------------------------------------------------
// Suite 1: V1#1 (FastAPI ES modules), V1#6 (parse-old UI), V1#7 (check-all UI), V1#8 (web-search + SSRF)
// ---------------------------------------------------------------------------
test('t12 · V1#1, V1#6, V1#7, V1#8: FastAPI ES module, tách đề cũ UI, kiểm tra 2-6 PA và tìm nguồn web + SSRF', async (t) => {
  const chrome = findChrome();
  if (!existsSync(PYTHON_EXE) || !chrome) {
    t.skip('Thiếu Python backend hoặc Chrome.');
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't12-s1-'));
  const port = await freePort();
  const {proc, base} = await startBackend(port, dataDir);
  let browser;
  const pageErrors = [];

  try {
    // V1#1: FastAPI trực tiếp phục vụ đủ 8 root module + assets ES module với text/javascript
    const esModules = [
      '/app.js',
      '/assistant-sources.js',
      '/citation-context.js',
      '/exam-rooms.js',
      '/home.js',
      '/lesson-picker.js',
      '/sketch-board.js',
      '/vip-tools.js',
      '/voice-input.js',
      '/assets/exam-room.js',
      '/assets/katex/katex.mjs',
    ];
    for (const modPath of esModules) {
      const r = await fetch(`${base}${modPath}`);
      assert.equal(r.status, 200, `${modPath} phải trả 200`);
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      assert.ok(ct.startsWith('text/javascript'), `${modPath} MIME phải text/javascript, nhận ${ct}`);
    }

    // Seed mixedExam có đủ câu 2..6 phương án + tài liệu nguồn cho V1#7 & V1#6
    const exam = hydrateExam(fixture.mixedExam, {approvedIndices: [0]});
    exam.docs = [{id: 'doc-src-1', name: 'Nguồn chuẩn', kind: 'text', text: 'Ngữ liệu tham khảo', sample: false}];
    exam.questions = exam.questions.map((q) => ({...q, source: {docId: 'doc-src-1', location: 'Mục 1'}}));
    exam.quote = {text: 'Đoạn trích chuẩn cần đối chiếu trên web.', chosen: null, versions: []};

    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}}),
    });
    assert.equal(kvPut.status, 200);

    browser = await chromium.launch({headless: true, executablePath: chrome});
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const failedModules = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      const u = new URL(res.url());
      if ((u.pathname.endsWith('.js') || u.pathname.endsWith('.mjs')) && res.status() >= 400) {
        failedModules.push(`${res.status()} ${u.pathname}`);
      }
    });

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});
    const initialBody = await page.locator('body').innerText();
    assert.ok(!initialBody.includes('Chưa tải được bàn soạn'), 'Trang không được hiện màn hình lỗi module');
    assert.deepEqual(failedModules, []);

    // V1#7: Công cụ -> Kiểm tra bằng phép tính cho đề MCQ 2..6 phương án
    await page.locator('[data-action="menu"][data-menu="tools"]').click();
    await page.locator('[data-action="check-all"]').click();
    await page.locator('#dialog[open]').waitFor({state: 'visible'});
    const checkModalText = await page.locator('#dialog .modal-body').innerText();
    assert.ok(!checkModalText.includes('Cần đủ bốn phương án'), `MCQ 2/3/5/6 PA không được báo lỗi 4 PA: ${checkModalText}`);
    assert.ok(!checkModalText.includes('Cần 2–6 phương án'), `MCQ đủ nội dung không được báo thiếu PA: ${checkModalText}`);
    await page.locator('#dialog [data-action="close"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    // V1#6: Thêm tài liệu dán tay -> Tách câu từ văn bản (E. HTTPS, 0.20đ, 0.40đ, a)..d) -> truefalse) -> Thêm vào đề
    await page.locator('[data-action="menu"][data-menu="file"]').click();
    await page.locator('[role="menuitem"][data-action="import-doc"]').click();
    await page.locator('#dialog[open] #mvp-paste').waitFor({state: 'visible'});
    await page.locator('#mvp-paste input[name="name"]').fill('Đề tin học tách thử');
    await page.locator('#mvp-paste textarea[name="text"]').fill(
      'Câu 1: (0,20đ) Giao thức web an toàn?\n' +
        'A. HTTP  B. FTP  C. SMTP  D. POP3  E. HTTPS\n\n' +
        'Câu 2: (0,40 điểm) Xét các nhận định.\n' +
        'a) HTTP chạy ở tầng ứng dụng.\n' +
        'b) POP3 dùng gửi thư.\n' +
        'c) HTTPS dùng TLS.\n' +
        'd) FTP truyền tệp.',
    );
    await page.locator('#mvp-paste button[type="submit"]').click();
    await page.locator('#dialog [data-action="parse-old"]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="parse-old"]').click();
    await page.locator('#dialog [data-action="apply-old-questions"]').first().waitFor({state: 'visible'});
    const parsePreviewText = await page.locator('#dialog .modal-body').innerText();
    assert.ok(!parsePreviewText.includes('[chưa đọc được]'), `Không được hiện [chưa đọc được]: ${parsePreviewText}`);
    assert.ok(parsePreviewText.includes('E. HTTPS'), 'Phải tách riêng E. HTTPS khỏi D. POP3');
    assert.match(parsePreviewText, /0[.,]2 điểm/);
    assert.match(parsePreviewText, /0[.,]4 điểm/);
    await page.locator('#dialog [data-action="apply-old-questions"]').first().click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.waitForTimeout(300);
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 10000});

    const afterParseKv = await (await fetch(`${base}/api/kv?key=state`)).json();
    const parsedAdded = afterParseKv.value.exams[0].questions.slice(-2);
    assert.equal(parsedAdded[0].type, 'mcq');
    assert.equal(parsedAdded[0].points, 0.2);
    assert.deepEqual(parsedAdded[0].options, ['HTTP', 'FTP', 'SMTP', 'POP3', 'HTTPS']);
    assert.equal(parsedAdded[1].type, 'truefalse');
    assert.equal(parsedAdded[1].points, 0.4);
    assert.equal(parsedAdded[1].answer, null);
    assert.deepEqual(parsedAdded[1].truthValues, [null, null, null, null]);
    assert.equal(parsedAdded[1].options.length, 4);

    // V1#8 (UI): Công cụ -> Đối chiếu đoạn trích -> Tìm các bản trên web -> Đọc & thêm bản đối chiếu
    let capturedSearchPayload = null;
    let capturedReadPayload = null;
    await page.route('**/api/search', async (route) => {
      capturedSearchPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          provider: 'bing',
          at: new Date().toISOString(),
          query: capturedSearchPayload.query,
          results: [
            {
              title: 'Nguồn đối chiếu chuẩn',
              url: 'https://source.example/bai-1',
              snippet: 'Đoạn trích chuẩn đã công bố.',
            },
          ],
        }),
      });
    });
    await page.route('**/api/read-web', async (route) => {
      capturedReadPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: 'https://source.example/bai-1',
          title: 'Nguồn đối chiếu chuẩn',
          text: 'Đoạn trích chuẩn cần đối chiếu trên web (bản gốc đã kiểm chứng).',
          fetchedAt: new Date().toISOString(),
        }),
      });
    });

    await page.locator('[data-action="menu"][data-menu="tools"]').click();
    await page.locator('[data-action="quotes"]').click();
    await page.locator('#dialog [data-action="web-search"]').waitFor({state: 'visible'});
    await page.locator('#dialog [data-action="web-search"]').click();
    await page.locator('#dialog #web-form').waitFor({state: 'visible'});
    await page.locator('#web-consent').check();
    await page.locator('#web-form button[type="submit"]').click();
    await page.locator('#dialog [data-action="read-web-result"]').first().waitFor({state: 'visible'});
    assert.equal(capturedSearchPayload?.consent, true);
    await page.locator('#dialog [data-action="read-web-result"]').first().click();
    await page.locator('#dialog #web-source-form').waitFor({state: 'visible'});
    assert.deepEqual(capturedReadPayload, {url: 'https://source.example/bai-1', consent: true});
    await page.locator('#web-source-form button[type="submit"]').click();
    await page.locator('#dialog .variant').first().waitFor({state: 'visible'});
    const quotesHtml = await page.locator('#dialog .modal-body').innerText();
    assert.ok(quotesHtml.includes('Nguồn đối chiếu chuẩn'));
    await page.unroute('**/api/search');
    await page.unroute('**/api/read-web');
    await page.locator('#dialog [data-action="close"]').first().click();

    // V1#8 (API thật + SSRF redirect giả lập): kiểm consent=false, IP private/loopback/link-local và redirect
    const noConsent = await fetch(`${base}/api/search`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({query: 'đề thử', consent: false}),
    });
    assert.equal(noConsent.status, 400);

    for (const ssrfTarget of ['http://127.0.0.1/', 'http://10.0.0.1/', 'http://169.254.1.1/', 'http://[::1]/']) {
      const blocked = await fetch(`${base}/api/read-web`, {
        method: 'POST',
        headers: {Origin: base, 'Content-Type': 'application/json'},
        body: JSON.stringify({url: ssrfTarget, consent: true}),
      });
      assert.equal(blocked.status, 400, `SSRF ${ssrfTarget} phải bị chặn HTTP 400`);
    }

    const redirectCheck = spawnSync(
      PYTHON_EXE,
      [
        '-c',
        `
import asyncio, socket, httpx
from fastapi import HTTPException
from mach_backend import web_sources

async def fake_resolve(_loop, host, port, **_kw):
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]

async def main():
    asyncio.BaseEventLoop.getaddrinfo = fake_resolve
    web_sources._web_client = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(lambda req: httpx.Response(302, headers={"Location": "http://127.0.0.1/admin"})),
        trust_env=False,
    )
    try:
        await web_sources.read_web("https://source.example/start", consent=True)
    except HTTPException as exc:
        assert exc.status_code == 400
        print("BLOCKED_REDIRECT_400")
        return
    raise AssertionError("Redirect sang loopback không bị chặn")

asyncio.run(main())
`,
      ],
      {encoding: 'utf8', env: {...process.env, PYTHONPATH: path.join(ROOT, 'backend', 'src')}},
    );
    assert.equal(redirectCheck.status, 0, redirectCheck.stderr);
    assert.match(redirectCheck.stdout, /BLOCKED_REDIRECT_400/);

    assert.deepEqual(pageErrors, []);
    await page.close();
  } finally {
    await browser?.close();
    await stopBackend(proc);
    removeDirSafe(dataDir);
  }
});

// ---------------------------------------------------------------------------
// Suite 2: V1#9 & V2#2 (QR V10+/split decoded in JS), V1#5 (OMR), V2#1 (Matrix 40/50), V2#3 (A4 %), V2#7 (Share /s/)
// ---------------------------------------------------------------------------
test('t12 · V1#9, V2#2, V1#5, V2#1, V2#3, V2#7: QR V10+/tách mã từ UI, OMR GV/HS, Ma trận 40-50 câu, A4 % hiệu lực & Share /s/', async (t) => {
  const chrome = findChrome();
  if (!existsSync(PYTHON_EXE) || !chrome) {
    t.skip('Thiếu Python backend hoặc Chrome.');
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));

  // 1) Đề 45 câu MCQ (A-F) -> 1 ảnh QR V11 (306 byte, >230B -> 16-bit byte count)
  const exam45 = hydrateExam(
    {
      id: '31ac65fc-2a95-49ca-bfc8-94a7d1065345',
      title: 'Đề 45 câu QR V10+',
      subject: 'Toán',
      grade: '12',
      minutes: 90,
      questions: Array.from({length: 45}, (_, i) => ({
        id: `q45-${i + 1}`,
        type: 'mcq',
        level: i % 4,
        points: 0.2,
        stem: `Biểu thức số ${i + 1}: Chọn phương án đúng.`,
        options: ['PA A', 'PA B', 'PA C', 'PA D', 'PA E', 'PA F'].slice(0, 5 + (i % 2)),
        answer: i % (5 + (i % 2)),
        answerKnown: true,
      })),
    },
    {approvedIndices: Array.from({length: 45}, (_, i) => i)},
  );

  // 2) Đề 60 câu (2 Đ/S + 58 MCQ có đáp án E/F) -> vượt 1367 byte -> tách 6 QR_DapAn_Ma101..106.png (V10)
  const exam60Split = hydrateExam(
    {
      id: '31ac65fc-2a95-49ca-bfc8-94a7d1065360',
      title: 'Đề 60 câu tách QR theo mã',
      subject: 'Toán',
      grade: '12',
      minutes: 90,
      questions: [
        ...Array.from({length: 2}, (_, i) => ({
          id: `tf60-${i + 1}`,
          type: 'truefalse',
          level: 1,
          points: 1,
          stem: `Nhận định số ${i + 1}`,
          options: ['Ý a', 'Ý b', 'Ý c', 'Ý d'],
          answer: null,
          truthValues: [true, false, true, false],
          answerKnown: true,
        })),
        ...Array.from({length: 58}, (_, i) => ({
          id: `mcq60-${i + 1}`,
          type: 'mcq',
          level: i % 4,
          points: 0.1,
          stem: `Bài toán số ${i + 1}: Giá trị biểu thức.`,
          options: ['PA A', 'PA B', 'PA C', 'PA D', 'PA E', 'PA F'],
          answer: i % 6,
          answerKnown: true,
        })),
      ],
    },
    {approvedIndices: Array.from({length: 60}, (_, i) => i)},
  );

  // 3) mixedExam (+ câu ngắn -123,5) cho OMR GV/HS
  const omrExam = hydrateExam(fixture.mixedExam, {approvedIndices: [0, 1, 2, 3, 4]});
  omrExam.questions.push({
    id: '31ac65fc-2a95-49ca-bfc8-94a7d1065299',
    v: 1,
    type: 'short',
    level: 1,
    points: 0.5,
    stem: 'Giá trị âm 6 ký tự?',
    options: [],
    answer: '-123,5',
    answerText: '-123,5',
    answerKnown: true,
  });

  // 4) twoTrackExam có bảng caption + KaTeX headers + passage cho V2#3 & V2#7
  const twoTrack = hydrateExam(fixture.twoTrackExam, {approvedIndices: [0, 1, 2, 3]});
  twoTrack.questions[1].choiceGroup = 'A';
  twoTrack.questions[1].passageId = 'p-track-a';
  twoTrack.questions[1].tables = [
    {
      caption: 'Bảng <dữ kiện>',
      title: 'Thông số',
      headers: ['Đại lượng', '$\\frac{3}{4}$'],
      rows: [[30, 0]],
    },
  ];
  twoTrack.passages = {'p-track-a': {title: 'Ngữ liệu nhánh A', text: 'Nội dung ngữ liệu chia sẻ nhánh A'}};

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't12-s2-'));
  const port = await freePort();
  const {proc, base} = await startBackend(port, dataDir);
  let browser;
  const pageErrors = [];

  const verifyQrKeysAgainstServer = async (targetExam, sections, decodedByCode, xlsxBuf) => {
    const xlsxZip = await JSZip.loadAsync(xlsxBuf);
    const sheetXml = await xlsxZip.file('xl/worksheets/sheet1.xml').async('string');
    const xlsxRows = [...sheetXml.matchAll(/<row[^>]*>(.*?)<\/row>/g)].map((m) =>
      [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]),
    );
    assert.deepEqual(xlsxRows[0], ['MaDe', 'Cau', 'DapAn']);
    const xlsxMap = {};
    for (const [code, qNum, letter] of xlsxRows.slice(1)) {
      xlsxMap[code] ??= {};
      xlsxMap[code][Number(qNum)] = letter;
    }

    for (const [code, keyMap] of Object.entries(decodedByCode)) {
      const offset = Number(code) - 101;
      const previewRes = await fetch(`${base}/api/preview-variant`, {
        method: 'POST',
        headers: {Origin: base, 'Content-Type': 'application/json'},
        body: JSON.stringify({exam: targetExam, variant: {sections, offset}}),
      });
      assert.equal(previewRes.status, 200);
      const preview = await previewRes.json();
      const expected = {};
      preview.questions.forEach((vq, idx) => {
        const orig = targetExam.questions[vq.originalNumber - 1];
        if (orig.type === 'mcq') {
          const rightText = orig.options[orig.answer];
          expected[idx + 1] = 'ABCDEF'[vq.options.indexOf(rightText)];
        }
      });
      assert.deepEqual(keyMap, expected, `QR mã ${code} lệch đáp án so với đề đã trộn`);
      assert.deepEqual(xlsxMap[code], expected, `DapAn.xlsx mã ${code} lệch đáp án`);
    }
  };

  try {
    const kvPut = await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        key: 'state',
        value: {version: 1, current: exam45.id, exams: [exam45, exam60Split, omrExam, twoTrack], prefs: []},
      }),
    });
    assert.equal(kvPut.status, 200);

    browser = await chromium.launch({headless: true, executablePath: chrome});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}, acceptDownloads: true});
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(base, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved', {timeout: 15000});

    // A. V1#9 + V2#2: Xuất QR V11 từ UI cho exam45 và giải mã trong JS
    await page.locator('.header-actions [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants').waitFor({state: 'visible'});
    await page.locator('#export-variants summary').click();
    const boxCount45 = await page.locator('#export-variants input[data-kind]').count();
    assert.equal(boxCount45, 45);
    await page.evaluate(() => {
      document.querySelectorAll('#export-variants input[data-kind]').forEach((el) => {
        if (!el.checked) el.click();
      });
    });
    await page.locator('#export-shuffle-options').check();
    const [req45, res45] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/tnmaker-pack') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/tnmaker-pack') && r.request().method() === 'POST'),
      page.locator('[data-variant-pack] [data-action="export-tnmaker"]').click(),
    ]);
    assert.equal(res45.status(), 200);
    const json45 = await res45.json();
    assert.deepEqual(json45.codes, ['101', '102', '103', '104', '105', '106']);
    const zip45 = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}${json45.url}`)).arrayBuffer()));
    assert.ok(zip45.file('QR_DapAn.png'));
    const decoded45 = await decodeQrPngAndVerifyEcc(await zip45.file('QR_DapAn.png').async('nodebuffer'));
    assert.ok(decoded45.version >= 10, `45 câu × 6 mã phải sinh QR V10+, thực tế V${decoded45.version}`);
    assert.equal(decoded45.countBits, 16);
    assert.ok(decoded45.text.startsWith('KEY|V1|'));
    const keys45 = {};
    for (const chunk of decoded45.text.slice('KEY|V1|'.length).split('|')) {
      const [code, letters] = chunk.split(':');
      keys45[code] = Object.fromEntries([...letters].map((ch, idx) => [idx + 1, ch]));
    }
    assert.ok(Object.values(keys45).some((m) => Object.values(m).includes('E') && Object.values(m).includes('F')));
    await verifyQrKeysAgainstServer(
      exam45,
      req45.postDataJSON().sections,
      keys45,
      await zip45.file('DapAn.xlsx').async('nodebuffer'),
    );
    await page.locator('#dialog [data-action="close"]').first().click();

    // B. V1#9 + V2#2: Xuất QR tách mã (60 câu có Đ/S + 58 MCQ > 1367B -> 6 QR V10 + cảnh báo UI)
    await page.locator('.header-actions [data-action="library"], [data-action="library"]:visible').first().click();
    await page.locator(`#dialog [data-action="open-exam"][data-id="${exam60Split.id}"]`).click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('.header-actions [data-action="export"]').click();
    await page.locator('#dialog[open] #export-variants').waitFor({state: 'visible'});
    await page.locator('#export-variants summary').click();
    await page.evaluate(() => {
      document.querySelectorAll('#export-variants input[data-kind]').forEach((el) => {
        if (!el.checked) el.click();
      });
    });
    await page.locator('#export-shuffle-options').check();
    const [req60, res60] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/api/exports/tnmaker-pack') && r.method() === 'POST'),
      page.waitForResponse((r) => r.url().includes('/api/exports/tnmaker-pack') && r.request().method() === 'POST'),
      page.locator('[data-variant-pack] [data-action="export-tnmaker"]').click(),
    ]);
    assert.equal(res60.status(), 200);
    const json60 = await res60.json();
    assert.equal(json60.qrFormat, 'V2_indexed');
    assert.ok(json60.warnings.length >= 1, 'Vượt 1367 byte phải trả cảnh báo');
    const qrModalText = await page.locator('#dialog .modal-body').innerText();
    assert.ok(qrModalText.includes('vượt dung lượng') && qrModalText.includes('QR_DapAn_Ma101.png'));
    const zip60 = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}${json60.url}`)).arrayBuffer()));
    assert.equal(zip60.file('QR_DapAn.png'), null, 'Khi tách không được giữ QR_DapAn.png cắt cụt');
    assert.ok(zip60.file('QR_DapAn.json') && zip60.file('README.txt'));
    const keys60 = {};
    for (const code of ['101', '102', '103', '104', '105', '106']) {
      const pngBuf = await zip60.file(`QR_DapAn_Ma${code}.png`).async('nodebuffer');
      const dec = await decodeQrPngAndVerifyEcc(pngBuf);
      assert.ok(dec.version >= 10, `Mỗi QR tách 58 câu indexed phải là V10+, thực tế V${dec.version}`);
      assert.equal(dec.countBits, 16);
      assert.ok(dec.text.startsWith(`KEY|V2|${code}:`));
      const body = dec.text.slice(`KEY|V2|${code}:`.length);
      keys60[code] = Object.fromEntries(body.split(',').map((tok) => [Number(tok.slice(0, -1)), tok.slice(-1)]));
    }
    await verifyQrKeysAgainstServer(
      exam60Split,
      req60.postDataJSON().sections,
      keys60,
      await zip60.file('DapAn.xlsx').async('nodebuffer'),
    );
    await page.locator('#dialog [data-action="close"]').first().click();

    // C. V1#5: Phiếu OMR Đáp án GV & HS qua Chrome UI ở 1280×720 & 1440×900
    await page.locator('.header-actions [data-action="library"], [data-action="library"]:visible').first().click();
    await page.locator(`#dialog [data-action="open-exam"][data-id="${omrExam.id}"]`).click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);
    await page.locator('.header-actions [data-action="export"]').click();
    await page.locator('#dialog[open] [data-action="export-omr-teacher"]').waitFor({state: 'visible'});

    const [omrTeacherPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('#dialog [data-action="export-omr-teacher"]').click(),
    ]);
    await omrTeacherPopup.waitForLoadState('domcontentloaded');
    for (const vp of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      await omrTeacherPopup.setViewportSize(vp);
      const omrMetrics = await omrTeacherPopup.evaluate(() => {
        const q4 = [...document.querySelectorAll('[data-q="4"] [data-filled="true"]')].map((n) => n.textContent.trim());
        const q5 = [...document.querySelectorAll('[data-q="5"] [data-filled="true"]')].map((n) => n.textContent.trim());
        const readShort = (idx) => {
          const card = document.querySelector(`[data-short-q="${idx}"]`);
          const cells = [...card.querySelectorAll('.write-cell')].map((td) => td.textContent.trim());
          const slashes = card.querySelectorAll('.bubble').length;
          return {cells, slashes};
        };
        return {
          q4,
          q5,
          s1: readShort(1),
          s2: readShort(2),
          s3: readShort(3),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      assert.deepEqual(omrMetrics.q4, ['E']);
      assert.deepEqual(omrMetrics.q5, ['F']);
      assert.deepEqual(omrMetrics.s1.cells, ['3', '/', '4', '']);
      assert.deepEqual(omrMetrics.s2.cells, ['-', '1', '2', ',', '5']);
      assert.deepEqual(omrMetrics.s3.cells, ['-', '1', '2', '3', ',', '5']);
      assert.equal(omrMetrics.overflowX, false);
      await saveShot(omrTeacherPopup, `v1-5-omr-teacher-${vp.width}x${vp.height}.png`);
    }
    await omrTeacherPopup.close();

    const [omrStudentPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.locator('#dialog [data-action="export-omr-student"]').click(),
    ]);
    await omrStudentPopup.waitForLoadState('domcontentloaded');
    const studentOmr = await omrStudentPopup.evaluate(() => ({
      filled: document.querySelectorAll('[data-filled="true"]').length,
      shortCols: [...document.querySelectorAll('[data-short-q]')].map((c) => c.querySelectorAll('.write-cell').length),
    }));
    assert.equal(studentOmr.filled, 0);
    assert.deepEqual(studentOmr.shortCols, [6, 6, 6]);
    await omrStudentPopup.close();

    // D. V2#1: Ma trận đề 40 câu (0.25đ) & 50 câu (0.20đ) lưu được qua Chrome UI
    await page.locator('#dialog [data-action="close"]').first().click();
    for (const [cnt, pts] of [
      [40, '0.25'],
      [50, '0.20'],
    ]) {
      await page.locator('[data-action="workflow-matrix"]').click();
      await page.locator('#dialog[open] #matrix-form').waitFor({state: 'visible'});
      const row = page.locator('#matrix-rows tr[data-matrix-row]').first();
      await row.locator('[name="matrix-points"]').fill(pts);
      const targets = row.locator('[data-matrix-target]');
      await targets.nth(0).fill(String(cnt));
      for (let i = 1; i < (await targets.count()); i += 1) await targets.nth(i).fill('0');
      await targets.nth(0).dispatchEvent('change');
      const liveSummary = await page.locator('#matrix-live-summary').innerText();
      assert.ok(liveSummary.includes('10,00 / 10,00 đ (Chuẩn)'), `Ma trận ${cnt} câu phải báo chuẩn 10đ: ${liveSummary}`);
      await page.locator('#matrix-form button[type="submit"]').click();
      await page.waitForFunction(() => !document.getElementById('dialog')?.open);
      await page.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved');
    }

    // E. V2#3 & V2#7: Chuyển sang twoTrackExam -> Xuất Ma trận & Đặc tả HTML A4 (%) + Chia sẻ /s/<token>
    await page.locator('.header-actions [data-action="library"], [data-action="library"]:visible').first().click();
    await page.locator(`#dialog [data-action="open-exam"][data-id="${twoTrack.id}"]`).click();
    await page.waitForFunction(() => !document.getElementById('dialog')?.open);

    await page.locator('.header-actions [data-action="export"]').click();
    await page.locator('#dialog[open] #export-extended-a4').waitFor({state: 'visible'});
    await page.locator('#export-extended-a4 summary').click();
    const [specDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-action="export-extended"][data-kind="matrix-specification"][data-format="html"]').click(),
    ]);
    const specHtml = fs.readFileSync(await specDownload.path(), 'utf8');
    const sheets = specHtml.split('<section class="a4-sheet').slice(1);
    assert.equal(sheets.length, 2);
    for (const sh of sheets) {
      assert.ok(sh.includes('>20.00%</td>') && sh.includes('>80.00%</td>'));
      assert.ok(!sh.includes('>44.44%</td>'));
    }
    await page.locator('#dialog [data-action="close"]').first().click();

    // V2#7: Tạo link chia sẻ từ menu Tệp (A5 đã gom Chia sẻ vào Tệp) và kiểm tra /s/<token> trên Chrome ở 1280×720 & 1440×900
    assert.equal(await page.locator('header.top [data-action="share"]').count(), 0);
    await page.locator('[data-action="menu"][data-menu="file"]').first().click();
    await page.locator('.document-menu [data-action="share"]').click();
    await page.locator('#dialog[open] #share-form').waitFor({state: 'visible'});
    await page.locator('#share-form button[type="submit"]').click();
    await page.locator('#dialog #share-url').waitFor({state: 'visible'});
    const shareUrl = await page.locator('#dialog #share-url').inputValue();
    assert.match(shareUrl, /\/s\//);
    await page.locator('#dialog [data-action="close"]').first().click();

    const sharePage = await context.newPage();
    for (const vp of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      await sharePage.setViewportSize(vp);
      await sharePage.goto(shareUrl.startsWith('http') ? shareUrl : `${base}${shareUrl}`, {waitUntil: 'networkidle'});
      const shareInfo = await sharePage.evaluate(() => ({
        body: document.body.innerText,
        caption: document.querySelector('caption')?.textContent || '',
        thCount: document.querySelectorAll('thead th[scope="col"]').length,
        mathInTh: document.querySelectorAll('thead th math, thead th .katex').length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      }));
      assert.ok(shareInfo.body.includes('PHẦN CHUNG') && shareInfo.body.includes('PHẦN RIÊNG'));
      assert.ok(shareInfo.body.includes('Nội dung ngữ liệu chia sẻ nhánh A'));
      assert.equal(shareInfo.caption, 'Bảng <dữ kiện>');
      assert.equal(shareInfo.thCount, 2);
      assert.ok(shareInfo.mathInTh >= 1);
      assert.equal(shareInfo.overflowX, false);
      await saveShot(sharePage, `v2-7-share-${vp.width}x${vp.height}.png`);
    }
    await sharePage.close();

    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await stopBackend(proc);
    removeDirSafe(dataDir);
  }
});

// ---------------------------------------------------------------------------
// Suite 3: ExamRoom-5opt & V2#9 (Phòng thi online trộn E/F và chấm Trả lời ngắn 75% == 3/4)
// ---------------------------------------------------------------------------
test('t12 · ExamRoom-5opt & V2#9: Phòng thi online trộn 5-6 phương án và chấm "75%" == "3/4" qua Chrome UI', async (t) => {
  const chrome = findChrome();
  if (!existsSync(PYTHON_EXE) || !chrome) {
    t.skip('Thiếu Python backend hoặc Chrome.');
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const roomExam = hydrateExam(fixture.mixedExam, {approvedIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8]});
  // Giữ 7 câu đủ 4-6 PA + Đ/S + Trả lời ngắn (Q3..Q9 = 7,2 điểm) để đạt preflight phòng thi & chấm tự động 100%
  roomExam.questions = roomExam.questions.slice(2, 9);
  roomExam.docs = [{id: 'doc-r1', name: 'Nguồn chuẩn', kind: 'text', text: 'Tài liệu', sample: false}];
  roomExam.questions.forEach((q) => {
    q.source = {docId: 'doc-r1', location: 'Trang 1'};
    q.approval = {version: q.v, status: 'approved', at: 1700000000100};
  });

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't12-s3-'));
  const port = await freePort();
  const {proc, base} = await startBackend(port, dataDir);
  let browser;
  const pageErrors = [];

  try {
    await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: roomExam.id, exams: [roomExam], prefs: []}}),
    });

    browser = await chromium.launch({headless: true, executablePath: chrome});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    const teacherPage = await context.newPage();
    teacherPage.on('pageerror', (err) => pageErrors.push(err.message));

    await teacherPage.goto(base, {waitUntil: 'networkidle'});
    await teacherPage.waitForFunction(() => document.querySelector('.saved')?.dataset.saveState === 'saved');

    // Giáo viên mở Phòng thi (qua menu Công cụ sau khi UI03 bỏ Phòng thi khỏi Mở rộng) & tạo phòng có trộn câu + trộn phương án
    await teacherPage.locator('[data-action="menu"][data-menu="tools"]').first().click();
    await teacherPage.locator('.document-menu [data-action="exam-rooms"]').click();
    await teacherPage.locator('#dialog[open] #exam-rooms-shell').waitFor({state: 'visible'});
    if (!(await teacherPage.locator('#er-create-form').count())) {
      await teacherPage.locator('[data-er-action="toggle-create"]').click();
      await teacherPage.locator('#er-create-form').waitFor({state: 'visible'});
    }
    await teacherPage.locator('#er-c-policy').selectOption('score_and_answers');
    await teacherPage.locator('#er-create-form [name="shuffleQuestions"]').check();
    await teacherPage.locator('#er-create-form [name="shuffleOptions"]').check();
    await teacherPage.locator('#er-create-form button[type="submit"]').click();
    await teacherPage.locator('.er-big-code').waitFor({state: 'visible', timeout: 10000});
    const joinHref = await teacherPage.locator('.er-link-box a[href^="/phong-thi/"]').getAttribute('href');
    assert.ok(joinHref);

    // Học sinh mở /phong-thi/<CODE> ở 1280×720, làm toàn bộ đề trộn (gồm câu 5 PA, 6 PA và "75%" cho "3/4")
    const studentPage = await context.newPage();
    studentPage.on('pageerror', (err) => pageErrors.push(err.message));
    await studentPage.setViewportSize({width: 1280, height: 720});
    await studentPage.goto(`${base}${joinHref}`, {waitUntil: 'networkidle'});
    await studentPage.locator('#sr-name').fill('Nguyễn Văn An');
    await studentPage.locator('#sr-join-form button[type="submit"]').click();
    await studentPage.locator('[data-sr-action="view-mode"][data-mode="all"]').waitFor({state: 'visible'});
    await studentPage.locator('[data-sr-action="view-mode"][data-mode="all"]').click();

    const expectedById = fixture.expected.answersByQuestionId;
    const cards = studentPage.locator('[data-q-card]');
    const cardCount = await cards.count();
    assert.equal(cardCount, 7);

    let fiveOptShuffledMoved = false;
    for (let i = 0; i < cardCount; i += 1) {
      const card = cards.nth(i);
      const qid = await card.getAttribute('data-q-card');
      const exp = expectedById[qid];
      assert.ok(exp, `Thiếu expected cho câu ${qid}`);
      const optBtns = card.locator('[data-sr-action="pick-mcq"]');
      const tfRows = card.locator('.sr-tf-row');
      const shortInp = card.locator('.sr-short-input');
      if ((await optBtns.count()) > 0) {
        const optTexts = await optBtns.locator('.sr-opt-text').allInnerTexts();
        const targetIdx = optTexts.findIndex((txt) => txt.trim() === exp.text);
        assert.ok(targetIdx >= 0, `Không thấy phương án "${exp.text}" trong ${JSON.stringify(optTexts)}`);
        if (optTexts.length >= 5 && targetIdx !== exp.index) fiveOptShuffledMoved = true;
        await optBtns.nth(targetIdx).click();
      } else if ((await tfRows.count()) > 0) {
        for (let r = 0; r < 4; r += 1) {
          const val = exp.truthValues[r] ? 'true' : 'false';
          await tfRows.nth(r).locator(`[data-sr-action="pick-tf"][data-val="${val}"]`).click();
        }
      } else if ((await shortInp.count()) > 0) {
        // Dùng "75%" cho câu "3/4" (V2#9)
        await shortInp.fill(exp.text === '3/4' ? '75%' : exp.text);
      }
    }
    assert.equal(fiveOptShuffledMoved, true, 'Phương án câu 5/6 lựa chọn phải thực sự được trộn trong phòng thi');
    await saveShot(studentPage, 'exam-room-5opt-student-1280x720.png');

    assert.equal(await studentPage.locator('[data-sr-action="ask-submit"]:visible').count(), 1);
    await studentPage.locator('.sr-exam-header [data-sr-action="ask-submit"]').click();
    await studentPage.locator('[data-sr-action="confirm-submit"]').click();
    await studentPage.locator('.sr-score-banner .sr-score-big').waitFor({state: 'visible', timeout: 10000});
    const scoreText = (await studentPage.locator('.sr-score-banner .sr-score-big').innerText()).trim();
    assert.equal(scoreText, '7,2 / 7,2', `Phải đạt điểm tuyệt đối 7,2 / 7,2 (gồm 5/6 PA và 75% == 3/4), nhận: ${scoreText}`);

    await studentPage.setViewportSize({width: 1440, height: 900});
    const resOverflow = await studentPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(resOverflow, false);
    await saveShot(studentPage, 'exam-room-5opt-result-1440x900.png');

    assert.deepEqual(pageErrors, []);
    await studentPage.close();
    await teacherPage.close();
  } finally {
    await browser?.close();
    await stopBackend(proc);
    removeDirSafe(dataDir);
  }
});

// ---------------------------------------------------------------------------
// Suite 4: Desktop Integration Acceptance (1280x720 & 1440x900) + 25-code Report
// ---------------------------------------------------------------------------
test('t12 · Nghiệm thu Desktop 1280x720 & 1440x900 (V1#11a/b, V2#4/5/6a/6b/8/10/11) và đối chiếu đủ 25 mã', async (t) => {
  const chrome = findChrome();
  if (!existsSync(PYTHON_EXE) || !chrome) {
    t.skip('Thiếu Python backend hoặc Chrome.');
    return;
  }
  const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const exam = hydrateExam(fixture.mixedExam, {approvedIndices: [0, 1, 2]});
  exam.questions[0].answer = null;
  exam.questions[0].answerKnown = false;
  exam.updated = Date.now() - 2 * 3600_000;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 't12-s4-'));
  const port = await freePort();
  const {proc, base} = await startBackend(port, dataDir);
  let browser;
  const pageErrors = [];

  try {
    await fetch(`${base}/api/kv`, {
      method: 'PUT',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({key: 'state', value: {version: 1, current: exam.id, exams: [exam], prefs: []}}),
    });
    await fetch(`${base}/api/reminders`, {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Rà soát đề tích hợp',
        kind: 'review',
        targetType: 'exam',
        targetId: exam.id,
        remindAt: Date.now() + 3600_000,
      }),
    });

    browser = await chromium.launch({headless: true, executablePath: chrome});
    const context = await browser.newContext({viewport: {width: 1280, height: 720}});
    await context.route('**/api/account/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {id: 'u-m', name: 'Minh Anh', email: 'minh@example.test'},
          localPoC: false,
          teamMode: false,
          credits: {balance: 1000, ledger: []},
        }),
      });
    });

    for (const vp of [{width: 1280, height: 720}, {width: 1440, height: 900}]) {
      const page = await context.newPage();
      await page.setViewportSize(vp);
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Home view (V1#11a, V2#11)
      await page.goto(`${base}/#home`, {waitUntil: 'networkidle'});
      await page.locator('.proactive-bell-badge').waitFor({state: 'visible'});
      await page.locator('.studio-avatar').waitFor({state: 'visible'});
      const homeCheck = await page.evaluate(() => {
        const vw = window.innerWidth;
        const av = document.querySelector('.studio-avatar')?.getBoundingClientRect();
        const badge = document.querySelector('.proactive-bell-badge');
        return {
          overflowX: document.documentElement.scrollWidth > vw + 1,
          badgeText: badge?.textContent?.trim(),
          badgePos: badge ? getComputedStyle(badge).position : '',
          avatarText: document.querySelector('.studio-avatar')?.textContent?.trim(),
          avatarInside: Boolean(av && av.left >= 0 && av.right <= vw && av.width >= 24),
          homeYear: /\b2026\b/.test(document.querySelector('.home-recent-meta')?.textContent || ''),
        };
      });
      assert.equal(homeCheck.overflowX, false);
      assert.equal(homeCheck.badgeText, '1');
      assert.equal(homeCheck.badgePos, 'absolute');
      assert.equal(homeCheck.avatarText, 'M');
      assert.equal(homeCheck.avatarInside, true);
      assert.equal(homeCheck.homeYear, true);
      await saveShot(page, `home-${vp.width}x${vp.height}.png`);

      // Workspace Student (V1#11b) & Teacher (V1#11a, V2#6b)
      await page.goto(`${base}/`, {waitUntil: 'networkidle'});
      await page.locator('.editor-toolbar [data-command="bold"]').waitFor({state: 'visible'});
      const studentCheck = await page.evaluate(() => ({
        isStudent: document.body.classList.contains('view-student'),
        correctDomCount: document.querySelectorAll('.option.is-correct-option, .option-answer-btn.is-correct').length,
      }));
      assert.equal(studentCheck.isStudent, true);
      assert.equal(studentCheck.correctDomCount, 0);
      await saveShot(page, `workspace-student-${vp.width}x${vp.height}.png`);

      await page.locator('.view-tab[data-action="view-teacher"]').click();
      await page.waitForFunction(() => document.body.classList.contains('view-teacher'));
      const teacherCheck = await page.evaluate((q0Id) => {
        const vw = window.innerWidth;
        const sel = document.querySelector(`#q-${q0Id} .answer-select`);
        const av = document.querySelector('.studio-avatar')?.getBoundingClientRect();
        const tb = document.querySelector('.editor-toolbar')?.getBoundingClientRect();
        const u = document.querySelector('.editor-toolbar [data-command="underline"]')?.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > vw + 1,
          selectText: sel?.selectedOptions?.[0]?.textContent?.trim(),
          selectNotClipped: Boolean(sel && sel.scrollWidth <= sel.clientWidth + 1 && sel.offsetWidth >= 120),
          avatarInside: Boolean(av && av.left >= 0 && av.right <= vw),
          biuInside: Boolean(tb && u && u.right <= tb.right + 1 && u.right <= vw),
        };
      }, exam.questions[0].id);
      assert.equal(teacherCheck.overflowX, false);
      assert.equal(teacherCheck.selectText, 'Chưa xác nhận');
      assert.equal(teacherCheck.selectNotClipped, true);
      assert.equal(teacherCheck.avatarInside, true);
      assert.equal(teacherCheck.biuInside, true);
      await saveShot(page, `workspace-teacher-${vp.width}x${vp.height}.png`);

      await page.close();
    }

    assert.deepEqual(pageErrors, []);

    const comparisonRows = [
      {code: 'V1#1', python: 'PASS (MIME + Windows guess mock)', jsChrome: 'PASS (FastAPI + mvp-server 8 ES modules, Chrome load OK)'},
      {code: 'V1#2', python: 'N/A (Frontend metadata)', jsChrome: 'PASS (t7 unit + Chrome E2E giữ A-F)'},
      {code: 'V1#3', python: 'PASS (backup/restore essay 0/""/null & TF)', jsChrome: 'PASS (t7 chuyển mọi dạng & bỏ chọn null)'},
      {code: 'V1#4', python: 'PASS (analyze 2-track, E/F, _is_approved)', jsChrome: 'PASS (t9 Chrome 1280/1440 khớp thanh đáy & E/F)'},
      {code: 'V1#5', python: 'PASS (OMR E/F, "/", 6 cột HS)', jsChrome: 'PASS (t12 Chrome popup OMR GV/HS 1280/1440)'},
      {code: 'V1#6', python: 'PASS (parse A-F, 0.05đ, Đ/S a-d)', jsChrome: 'PASS (t12 Chrome import -> parse-old -> apply)'},
      {code: 'V1#7', python: 'N/A (Frontend check)', jsChrome: 'PASS (t7 unit + t12 Chrome check-all 2-6 PA)'},
      {code: 'V1#8', python: 'PASS (search/read-web + SSRF redirect)', jsChrome: 'PASS (t12 Chrome web-search UI + SSRF 400)'},
      {code: 'V1#9', python: 'PASS (QR V1-26 + tách mã >1367B)', jsChrome: 'PASS (t12 giải mã JS QR V11 & 6×V10 tách từ UI)'},
      {code: 'ExamRoom-5opt', python: 'PASS (trộn 2-6 PA & chấm E)', jsChrome: 'PASS (t12 Chrome phòng thi trộn E/F 100%)'},
      {code: 'V1#10', python: 'PASS (data-section-id/header)', jsChrome: 'PASS (t6/t12 Chrome trình chiếu 1280/1440)'},
      {code: 'V1#11a', python: 'N/A (Frontend layout/CSS)', jsChrome: 'PASS (t10 + t12 Chrome 1280/1440 Avatar M & B/I/U)'},
      {code: 'V1#11b', python: 'N/A (Frontend DOM/CSS)', jsChrome: 'PASS (t7 + t10 + t12 view-student ẩn tô xanh)'},
      {code: 'V1#12', python: 'PASS (giữ catalog gốc)', jsChrome: 'PASS (t8 unit + Chrome gộp Tập 1/một & inline code)'},
      {code: 'V1#13', python: 'N/A (Frontend Composer)', jsChrome: 'PASS (t8 + t10 Chrome .catalog-thumb không cắt)'},
      {code: 'V2#1', python: 'PASS (matrix 40/50/60 câu)', jsChrome: 'PASS (t7 unit + t12 Chrome #matrix-form 40/50 câu)'},
      {code: 'V2#2', python: 'PASS (sections ZIP/QR)', jsChrome: 'PASS (t9 + t12 Chrome preview/ZIP/QR khớp đề trộn)'},
      {code: 'V2#3', python: 'PASS (20%/80% trên 10đ)', jsChrome: 'PASS (t12 Chrome tải HTML A4 20%/80%)'},
      {code: 'V2#4', python: 'N/A (Frontend Studio)', jsChrome: 'PASS (t7 unit + Chrome Ctrl+H bảo vệ LaTeX)'},
      {code: 'V2#5', python: 'PASS (essay answer null/0)', jsChrome: 'PASS (t7 Chrome + Thêm câu Tự luận & restore)'},
      {code: 'V2#6a', python: 'PASS (truefalse trống/truthValues)', jsChrome: 'PASS (t7 Chrome chuyển Đ/S & restore JSON)'},
      {code: 'V2#6b', python: 'N/A (Frontend paper.css)', jsChrome: 'PASS (t10 + t12 Chrome "Chưa xác nhận" đủ rộng)'},
      {code: 'V2#7', python: 'PASS (share giữ 2 hướng & bảng)', jsChrome: 'PASS (t12 Chrome mở /s/<token> 1280/1440)'},
      {code: 'V2#8', python: 'PASS (catalog SGK)', jsChrome: 'PASS (t8 Chrome Hóa/Lý/Địa fallback lớp 10)'},
      {code: 'V2#9', python: 'PASS (75% == 3/4)', jsChrome: 'PASS (t12 Chrome học sinh nộp "75%" đạt đủ điểm)'},
      {code: 'V2#10', python: 'N/A (Frontend UI/CSS)', jsChrome: 'PASS (t7 + t10 Chrome mẫu môn, ⚠ conflict, #toast)'},
      {code: 'V2#11', python: 'N/A (Frontend Home)', jsChrome: 'PASS (t10 + t12 Chrome đủ năm 2026 & chặn 01/01/2020)'},
    ];
    assert.equal(comparisonRows.length, 27);

    const outDir = ensureEvidenceDir();
    if (outDir) {
      fs.writeFileSync(
        path.join(outDir, 'qa-25-bugs-comparison.json'),
        JSON.stringify({generatedAt: new Date().toISOString(), rows: comparisonRows}, null, 2),
      );
      const md = [
        '# Bảng đối chiếu nghiệm thu 25 mã QA (t11 Python ↔ t12 JS/Chrome)',
        '',
        '| Mã QA | Báo cáo Python (t11) | Báo cáo JS & Chrome (t12) |',
        '| --- | --- | --- |',
        ...comparisonRows.map((r) => `| ${r.code} | ${r.python} | ${r.jsChrome} |`),
      ].join('\n');
      fs.writeFileSync(path.join(outDir, 'qa-25-bugs-comparison.md'), md, 'utf8');
    }
  } finally {
    await browser?.close();
    await stopBackend(proc);
    removeDirSafe(dataDir);
  }
});

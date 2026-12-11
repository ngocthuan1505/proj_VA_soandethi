/**
 * Bảng lệnh nhanh toàn cục (Ctrl+K / ⌘K) — 0ms open/close, tìm kiếm tiếng Việt không dấu + fuzzy.
 */

import { toggleTheme, getTheme } from './responsive-shell.js';
import { esc, clone, uid, check, extractApiErrorMessage, filterPrefsForExam } from '../core.js';

const PALETTE_ID = 'mach-command-palette';
const INPUT_ID = 'mach-command-palette-input';
const STYLE_ID = 'cmd-palette-styles';

let paletteCtx = null;
let initialized = false;
let lastTriggerEl = null;
let filteredList = [];
let activeIdx = 0;

export function stripVietnameseDiacritics(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function fuzzySubsequenceScore(haystack, needle) {
  if (!needle) return 1;
  let hi = 0;
  let ni = 0;
  let gaps = 0;
  while (hi < haystack.length && ni < needle.length) {
    if (haystack[hi] === needle[ni]) {
      ni += 1;
    } else if (ni > 0) {
      gaps += 1;
    }
    hi += 1;
  }
  if (ni < needle.length) return 0;
  return Math.max(1, 30 - Math.min(28, gaps));
}

export function filterCommands(commands, rawQuery = '') {
  const q = stripVietnameseDiacritics(rawQuery);
  if (!q) return commands;
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const cmd of commands) {
    const titleNorm = stripVietnameseDiacritics(cmd.title);
    const descNorm = stripVietnameseDiacritics(cmd.desc);
    const groupNorm = stripVietnameseDiacritics(cmd.group);
    const kwNorm = stripVietnameseDiacritics(cmd.keywords || '');
    const full = `${titleNorm} ${descNorm} ${groupNorm} ${kwNorm}`;

    let score = 0;
    if (titleNorm.startsWith(q)) score += 120;
    else if (titleNorm.includes(q)) score += 90;
    else if (tokens.every((t) => full.includes(t))) score += 60;
    else {
      const compactQuery = q.replace(/\s+/g, '');
      const fScore = fuzzySubsequenceScore(titleNorm.replace(/\s+/g, ''), compactQuery);
      if (fScore > 0) score += fScore;
    }
    if (score > 0 && cmd.kind === 'exam' && tokens.every(t => full.includes(t))) score += 80;
    if (score > 0) scored.push({ cmd, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.cmd);
}

function ensureCommandPaletteStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #${PALETTE_ID} {
      position: fixed;
      inset: 0;
      z-index: var(--z-palette, 160);
      background: rgba(9, 17, 32, 0.56);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: clamp(32px, 9vh, 96px) 12px 24px;
      box-sizing: border-box;
    }
    #${PALETTE_ID}[hidden] {
      display: none !important;
    }
    #${PALETTE_ID} .cmd-palette-panel {
      width: min(640px, calc(100vw - 24px));
      max-height: min(76vh, 560px);
      background: var(--bg-surface, #ffffff);
      color: var(--ink, #1a2b3c);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 14px;
      box-shadow: var(--shadow-lg, 0 24px 64px rgba(15, 30, 46, 0.28));
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    #${PALETTE_ID} .cmd-palette-head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-bottom: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-elevated, #fafcff);
    }
    #${PALETTE_ID} .cmd-palette-search-ico {
      flex: 0 0 auto;
      color: var(--ink-muted, #4b6075);
      display: inline-flex;
      align-items: center;
    }
    #${INPUT_ID} {
      flex: 1 1 auto;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      color: var(--ink-strong, #0f1e2e);
      font-size: 15px;
      font-family: inherit;
      line-height: 1.4;
      padding: 4px 0;
    }
    #${INPUT_ID}::placeholder {
      color: var(--ink-muted, #4b6075);
    }
    #${PALETTE_ID} .cmd-palette-esc {
      flex: 0 0 auto;
      font-size: 11.5px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-subtle, #edf3fa);
      color: var(--ink-muted, #4b6075);
      cursor: pointer;
    }
    #${PALETTE_ID} .cmd-palette-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    #${PALETTE_ID} .cmd-group-label {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--ink-muted, #4b6075);
      padding: 8px 10px 4px;
    }
    #${PALETTE_ID} [data-cmd-item] {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      text-align: left;
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink, #1a2b3c);
      cursor: pointer;
      font-family: inherit;
    }
    #${PALETTE_ID} [data-cmd-item]:hover,
    #${PALETTE_ID} [data-cmd-item].is-active {
      background: var(--bg-subtle, #edf3fa);
      border-color: var(--brand, #0f4c81);
      color: var(--ink-strong, #0f1e2e);
    }
    #${PALETTE_ID} .cmd-item-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1 1 auto;
    }
    #${PALETTE_ID} .cmd-item-ico {
      flex: 0 0 28px;
      height: 28px;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--bg-elevated, #fafcff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      color: var(--brand, #0f4c81);
      font-size: 13.5px;
      font-weight: 700;
    }
    #${PALETTE_ID} .cmd-item-text {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    #${PALETTE_ID} .cmd-item-text b {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--ink-strong, #0f1e2e);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${PALETTE_ID} .cmd-item-text small {
      font-size: 12px;
      color: var(--ink-muted, #4b6075);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${PALETTE_ID} .cmd-item-badge {
      flex: 0 0 auto;
      font-size: 11px;
      font-weight: 600;
      color: var(--ink-muted, #4b6075);
      background: var(--bg-elevated, #fafcff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 6px;
      padding: 2px 7px;
    }
    #${PALETTE_ID} .cmd-empty {
      padding: 24px 12px;
      text-align: center;
      font-size: 13.5px;
      color: var(--ink-muted, #4b6075);
    }
    #${PALETTE_ID} .cmd-palette-foot {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 14px;
      border-top: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-elevated, #fafcff);
      font-size: 11.5px;
      color: var(--ink-muted, #4b6075);
    }
    @media (max-width: 600px) {
      #${INPUT_ID} { font-size: 14px; }
      #${PALETTE_ID} .cmd-palette-panel { max-height: min(78dvh, 560px); }
    }
    @media (max-width: 480px) {
      #${PALETTE_ID} { padding: clamp(20px, 6vh, 64px) 8px 16px; }
      #${PALETTE_ID} .cmd-palette-panel { width: calc(100vw - 16px); }
      #${PALETTE_ID} .cmd-palette-head { gap: 8px; padding: 10px 10px; }
      #${INPUT_ID} { font-size: 13px; }
    }
  `;
  document.head.appendChild(style);
}

export async function runWorkshopSeedDemo(ctx = paletteCtx) {
  const headers = {
    'Content-Type': 'application/json',
    ...(ctx?.workspaceHeaders?.() || {}),
  };
  let res;
  try {
    res = await fetch('/api/workshop/seed-demo', {
      method: 'POST',
      headers,
    });
  } catch {
    ctx?.toast?.('Không kết nối được máy chủ để mở bộ đề mẫu.');
    return null;
  }
  if (!res || !res.ok) {
    let rawErr = '';
    try {
      rawErr = await res.text();
    } catch {}
    const errText = extractApiErrorMessage(rawErr, '');
    ctx?.toast?.(errText || 'Chưa mở được bộ đề mẫu các môn. Vui lòng thử lại.');
    return null;
  }
  const data = await res.json().catch(() => ({ ok: true }));
  const seeded = data?.seeded || {};
  const summary = [
    seeded.exams ? `${seeded.exams} đề` : '',
    seeded.question_bank ? `${seeded.question_bank} câu ngân hàng` : '',
  ]
    .filter(Boolean)
    .join(', ');
  ctx?.toast?.(
    data?.already_present
      ? `Bộ đề mẫu các môn đã sẵn sàng${summary ? ` (${summary})` : ''}.`
      : `Đã mở bộ đề mẫu các môn thành công${summary ? `: ${summary}` : ''}!`,
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mach:workshop-seeded', { detail: data }));
  }
  return data;
}

const QUICK_SUBJECTS = [
  { id: 'toan-12', label: 'Toán 12 BGD 2025', subject: 'Toán', grade: '12', keywords: 'toan 12 bgd 2025 thpt' },
  { id: 'tin-12', label: 'Tin học 12', subject: 'Tin học', grade: '12', keywords: 'tin hoc 12 python csdl mang' },
  { id: 'anh-12', label: 'Tiếng Anh 12', subject: 'Tiếng Anh', grade: '12', keywords: 'tieng anh 12 english listening reading' },
  { id: 'ly-12', label: 'Vật lí 12', subject: 'Vật lí', grade: '12', keywords: 'vat li 12 vat ly nhiet dien tu' },
  { id: 'hoa-12', label: 'Hóa học 12', subject: 'Hoá học', grade: '12', keywords: 'hoa hoc 12 este polime dien li' },
  { id: 'van-12', label: 'Ngữ văn 12', subject: 'Ngữ văn', grade: '12', keywords: 'ngu van 12 doc hieu nghi luan' },
  { id: 'sinh-11', label: 'Sinh học 11', subject: 'Sinh học', grade: '11', keywords: 'sinh hoc 11 trao doi chat chuyen hoa' },
  { id: 'su-12', label: 'Lịch sử 12', subject: 'Lịch sử', grade: '12', keywords: 'lich su 12 viet nam 1945 1975' },
  { id: 'dia-12', label: 'Địa lí 12', subject: 'Địa lí', grade: '12', keywords: 'dia li 12 dia ly kinh te vung' },
];

export async function openOrCreateSubjectSample(ctx, { id, label, subject, grade } = {}) {
  if (!ctx) return;
  let sampleMod = null;
  try {
    sampleMod = await import('./workshop-samples.js');
  } catch {
    sampleMod = null;
  }
  const st = ctx.getState?.();
  const rawPrefs = Array.isArray(st?.prefs) ? st.prefs : [];
  const normalizeScope = (list, sub, grd) => filterPrefsForExam(
    list.map((p) => (p && typeof p === 'object' && !p.scopeType && (p.subject || p.grade)
      ? { ...p, scopeType: p.subject && p.grade ? 'subject_grade' : 'subject' }
      : p)),
    sub,
    grd,
  );

  let matchedExam = null;
  if (sampleMod) {
    if (typeof sampleMod.buildWorkshopExam === 'function') {
      const bySub =
        typeof sampleMod.findWorkshopTemplatesBySubject === 'function'
          ? sampleMod.findWorkshopTemplatesBySubject(subject)
          : [];
      const tpl =
        (Array.isArray(bySub) && bySub.find((t) => String(t.grade || '') === String(grade))) ||
        (Array.isArray(bySub) && bySub[0]) ||
        (typeof sampleMod.getWorkshopTemplateById === 'function' ? sampleMod.getWorkshopTemplateById(id) : null);
      if (tpl) {
        const scopedPrefs = normalizeScope(rawPrefs, tpl.subject || subject || '', tpl.grade || grade || '');
        matchedExam = sampleMod.buildWorkshopExam(tpl, scopedPrefs, st?.teacherProfile || null);
      }
    }
    if (!matchedExam) {
      const finder =
        sampleMod.getWorkshopSample ||
        sampleMod.getWorkshopSampleById ||
        sampleMod.buildWorkshopSample;
      if (typeof finder === 'function') {
        matchedExam = finder(id || subject, grade);
      }
    }
  }

  if (matchedExam && st && Array.isArray(st.exams)) {
    const initialScoped = normalizeScope(rawPrefs, subject || '', grade || '');
    const built = typeof matchedExam === 'function' ? matchedExam(initialScoped) : clone(matchedExam);
    built.id = uid();
    built.updated = Date.now();
    built.revision = built.revision || 1;
    built.history = Array.isArray(built.history) ? built.history : [];
    built.undo = Array.isArray(built.undo) ? built.undo : [];
    built.redo = Array.isArray(built.redo) ? built.redo : [];
    built.docs = Array.isArray(built.docs) ? built.docs : [];
    built.data = Array.isArray(built.data) ? built.data : [];
    built.appliedPrefs = clone(normalizeScope(rawPrefs, built.subject || subject || '', built.grade || grade || ''));
    built.chat = Array.isArray(built.chat) ? built.chat : [];
    built.quote = built.quote || { text: '', chosen: null, versions: [] };
    built.questions = (built.questions || []).map((q) => {
      const nextQ = { v: 1, options: [], explanation: '', ...q, id: uid() };
      check(built, nextQ);
      return nextQ;
    });
    st.exams.push(built);
    ctx.openExamInWorkspace?.(built.id);
    ctx.toast?.(`Đã mở mẫu ${label || `${subject} ${grade}`}.`);
    return;
  }

  const title = `Đề minh họa BGD 2025 · ${label || `${subject} ${grade}`}`;
  const created = ctx.createBlankExamForHome?.({ subject, grade, title });
  if (created?.id) {
    ctx.openExamInWorkspace?.(created.id);
    ctx.toast?.(`Đã tạo đề ${label || `${subject} ${grade}`}.`);
  } else {
    await ctx.act?.('new');
  }
}

export function buildCommandList(ctx = paletteCtx) {
  const isDark = (() => {
    try {
      return getTheme() === 'dark';
    } catch {
      return false;
    }
  })();

  const commands = [
    // Không gian làm việc
    {
      id: 'nav-home',
      group: 'Không gian làm việc',
      ico: '⌂',
      title: 'Trang chủ Cá Voi Xanh',
      desc: 'Tổng quan đề gần đây, tạo đề nhanh và nhắc việc',
      badge: 'Không gian',
      keywords: 'trang chu home dashboard tong quan',
      run: () => ctx?.act?.('design-home'),
    },
    {
      id: 'nav-workspace',
      group: 'Không gian làm việc',
      ico: '✎',
      title: 'Bàn soạn đề',
      desc: 'Soạn thảo trực tiếp trên trang giấy A4',
      badge: 'Không gian',
      keywords: 'ban soan de editor workspace a4',
      run: () => ctx?.act?.('design-workspace'),
    },
    {
      id: 'nav-matrix',
      group: 'Không gian làm việc',
      ico: '▦',
      title: 'Trợ lý ma trận đề',
      desc: 'Thiết lập ma trận 4 mức độ NB / TH / VD / VDC và nhánh tự chọn',
      badge: 'Ma trận',
      keywords: 'tro ly ma tran de matrix bgd 2025',
      run: async () => {
        if (ctx?.getViewMode?.() === 'home') ctx?.setViewMode?.('workspace');
        await ctx?.act?.('matrix');
      },
    },
    {
      id: 'nav-teaching-tools',
      group: 'Không gian làm việc',
      ico: '⊞',
      title: 'Ma trận & đặc tả',
      desc: 'Quản lý bảng ma trận đề kiểm tra, bản đặc tả và mẫu chuẩn GDPT 2018',
      badge: 'Đặc tả',
      keywords: 'ma tran dac ta cong cu giang day gdpt 2018 qd 764 matrix specification',
      run: () => ctx?.act?.('design-teaching-tools'),
    },
    {
      id: 'nav-smart-ai',
      group: 'Không gian làm việc',
      ico: '✦',
      title: 'Tạo đề thông minh AI',
      desc: 'Mô tả yêu cầu bằng tiếng Việt hoặc giọng nói để sinh đề nhanh',
      badge: 'AI',
      keywords: 'tao de thong minh ai tro ly prompt giong noi',
      run: () => {
        ctx?.setViewMode?.('home');
        setTimeout(() => {
          const input = document.getElementById('home-prompt-input');
          input?.focus?.();
        }, 20);
      },
    },
    {
      id: 'nav-qbank',
      group: 'Không gian làm việc',
      ico: '★',
      title: 'Ngân hàng câu hỏi',
      desc: 'Tìm không dấu, xem nhanh chi tiết và chèn câu hỏi vào đề',
      badge: 'Ngân hàng',
      keywords: 'ngan hang cau hoi question bank tim kiem',
      run: () => ctx?.act?.('question-bank'),
    },
    {
      id: 'nav-library',
      group: 'Không gian làm việc',
      ico: '▤',
      title: 'Kho đề của tôi',
      desc: 'Mở, nhân bản hoặc quản lý toàn bộ đề đã lưu',
      badge: 'Kho đề',
      keywords: 'kho de thu vien de da luu library',
      run: () => ctx?.act?.('library'),
    },
    {
      id: 'nav-analytics',
      group: 'Không gian làm việc',
      ico: '◔',
      title: 'Phân tích chất lượng đề',
      desc: 'Điểm sẵn sàng, phân bổ NB/TH/VD/VDC, trùng lặp đáp án',
      badge: 'Phân tích',
      keywords: 'phan tich chat luong de analytics thong ke',
      run: () => ctx?.act?.('exam-analytics'),
    },

    // Giao diện & Hệ thống
    {
      id: 'sys-theme',
      group: 'Giao diện & Hệ thống',
      ico: isDark ? '☀' : '☾',
      title: isDark ? 'Chuyển sang giao diện Sáng' : 'Đổi giao diện Sáng / Tối (Chế độ Tối)',
      desc: 'Chuyển đổi tức thì giao diện Sáng / Tối dễ đọc dịu mắt',
      badge: isDark ? 'Đang: Tối' : 'Đang: Sáng',
      keywords: 'doi giao dien sang toi dark light mode theme',
      run: () => {
        const next = toggleTheme();
        ctx?.toast?.(next === 'dark' ? 'Đã bật giao diện Tối (Dark Mode).' : 'Đã bật giao diện Sáng (Light Mode).');
      },
    },
    {
      id: 'sys-seed-workshop',
      group: 'Giao diện & Hệ thống',
      ico: '⚡',
      title: 'Mở bộ đề mẫu các môn',
      desc: 'Mở 6+ đề mẫu, 30+ câu ngân hàng và ma trận minh họa',
      badge: 'Mẫu',
      keywords: 'mo bo de mau seed demo mau cac mon',
      run: () => runWorkshopSeedDemo(ctx),
    },

    // Tạo đề mới & Mẫu đề
    {
      id: 'create-templates',
      group: 'Tạo đề mới & Mẫu BGD 2025',
      ico: '◫',
      title: 'Mở “Mẫu đề thi”',
      desc: 'Xem bộ mẫu đề thi & cấu trúc chuẩn theo môn ở thanh bên trái',
      badge: 'Mẫu đề',
      keywords: 'mo mau de thi templates bgd 2025',
      run: () => {
        if (ctx?.getViewMode?.() === 'home') ctx?.setViewMode?.('workspace');
        ctx?.setTab?.('templates');
        ctx?.render?.();
        document.querySelector('.sidebar')?.classList.add('open');
        document.querySelector('.workspace')?.classList.remove('outline-collapsed');
      },
    },
    {
      id: 'create-new',
      group: 'Tạo đề mới & Mẫu BGD 2025',
      ico: '＋',
      title: 'Tạo đề mới theo BGD 2025',
      desc: 'Chọn môn học hoặc cấu trúc đề kiểm tra mới',
      badge: 'Tạo mới',
      keywords: 'tao de moi bgd 2025 mon hoc create exam',
      run: () => ctx?.act?.('new'),
    },
    ...QUICK_SUBJECTS.map((subj) => ({
      id: `create-${subj.id}`,
      group: 'Tạo đề mới & Mẫu BGD 2025',
      ico: '◈',
      title: `Tạo đề nhanh: ${subj.label}`,
      desc: `Mở đề mẫu BGD 2025 môn ${subj.subject} lớp ${subj.grade}`,
      badge: `Lớp ${subj.grade}`,
      keywords: `tao de moi bgd 2025 ${subj.keywords}`,
      run: () => openOrCreateSubjectSample(ctx, subj),
    })),

    // Xuất bản & Nhắc việc
    {
      id: 'tool-variant-studio',
      group: 'Xuất đề & Nhắc việc',
      ico: '#',
      title: 'Chia mã đề (Trộn đề thi)',
      desc: 'Trộn câu hỏi theo phần/mức độ, đảo đáp án A/B/C/D thông minh, xem trước & xuất gói .ZIP',
      badge: 'Mã đề',
      keywords: 'chia ma de tron de thi shuffle variant studio 101 102 dap an zip',
      run: () => ctx?.act?.('open-variant-studio'),
    },
    {
      id: 'tool-page-layout',
      group: 'Xuất đề & Nhắc việc',
      ico: '⊞',
      title: 'Định dạng trang & Chia 2 cột trắc nghiệm',
      desc: 'Phông chữ, cỡ chữ, giãn dòng, chia 2 cột trắc nghiệm, header/footer & watermark',
      badge: 'Bố cục',
      keywords: 'dinh dang trang 2 cot header footer watermark so trang',
      run: () => ctx?.act?.('layout'),
    },
    {
      id: 'tool-studio-layout',
      group: 'Xuất đề & Nhắc việc',
      ico: '▥',
      title: 'Thiết lập trang',
      desc: 'Khổ giấy A4/A5, hướng giấy, căn lề và màu giấy',
      badge: 'Trang giấy',
      keywords: 'thiet lap trang kho giay a4 a5 huong giay le mau giay studio layout',
      run: () => ctx?.act?.('studio-layout'),
    },
    {
      id: 'tool-quotes',
      group: 'Xuất đề & Nhắc việc',
      ico: '“',
      title: 'Đối chiếu đoạn trích',
      desc: 'So sánh các bản ngữ liệu và chọn bản dùng trong đề',
      badge: 'Ngữ liệu',
      keywords: 'doi chieu doan trich ngu lieu ban goc quotes',
      run: () => ctx?.act?.('quotes'),
    },
    {
      id: 'tool-extract',
      group: 'Xuất đề & Nhắc việc',
      ico: '⎘',
      title: 'Rút trích đề thi',
      desc: 'Tải ảnh/tệp đề gốc và lưu bản đối chiếu',
      badge: 'Rút trích',
      keywords: 'rut trich de thi scan pdf anh de goc extract',
      run: () => ctx?.act?.('extract'),
    },
    {
      id: 'tool-export',
      group: 'Xuất đề & Nhắc việc',
      ico: '↓',
      title: 'Xuất Word / PDF / In / Phiếu OMR',
      desc: 'Xuất bản học sinh, giáo viên, ma trận đặc tả & gói trộn mã đề',
      badge: 'Xuất bản',
      keywords: 'xuat word pdf in docx html omr tnmaker export',
      run: () => ctx?.act?.('export'),
    },
    {
      id: 'tool-print',
      group: 'Xuất đề & Nhắc việc',
      ico: '⎙',
      title: 'In đề thi / Lưu PDF ngay',
      desc: 'Mở bản in A4 chuẩn của đề đang soạn',
      badge: 'In',
      keywords: 'in de print pdf a4',
      run: () => ctx?.act?.('print'),
    },
    {
      id: 'tool-reminder',
      group: 'Xuất đề & Nhắc việc',
      ico: '⏰',
      title: 'Tạo nhắc việc mới',
      desc: 'Đặt lịch nhắc rà soát đề, chấm bài hoặc hạn nộp',
      badge: 'Nhắc việc',
      keywords: 'nhac viec nhac lich reminder han nop',
      run: () => ctx?.act?.('open-new-reminder'),
    },
    {
      id: 'tool-proactive',
      group: 'Xuất đề & Nhắc việc',
      ico: '🔔',
      title: 'Trung tâm Nhắc việc & Chiến dịch',
      desc: 'Xem các nhắc việc sắp tới và chiến dịch nhiều đề',
      badge: 'Trợ lý',
      keywords: 'trung tam nhac viec chien dich tro ly chu dong',
      run: () => ctx?.act?.('open-proactive-center'),
    },
  ];

  const exams = ctx?.getState?.()?.exams || [];
  const examCommands = exams.filter(e => e?.id && !e.deletedAt)
    .slice().sort((a, b) => (Number(b.updated) || 0) - (Number(a.updated) || 0))
    .map(e => ({
      id: `exam-${e.id}`,
      kind: 'exam',
      group: 'Đề đã lưu',
      ico: '▤',
      title: String(e.title || 'Đề chưa đặt tên'),
      desc: [e.subject || 'Môn học', e.grade ? `Lớp ${e.grade}` : '', `${e.questions?.length || 0} câu`, `${e.minutes || 45} phút`].filter(Boolean).join(' · '),
      badge: e.id === ctx?.exam?.()?.id ? 'Đang mở' : 'Đề',
      keywords: [e.subject, e.grade, e.grade ? `lop${e.grade}` : '', `${e.subject || ''}${e.grade || ''}`, e.school, e.department].filter(Boolean).join(' '),
      run: () => {
        if (ctx?.flushEditor?.() === false) { ctx?.toast?.('Gõ xong chữ đang nhập rồi thử lại.'); return; }
        if (!ctx?.getState?.()?.exams?.some(item => item.id === e.id && !item.deletedAt)) {
          ctx?.toast?.('Đề không còn trong kho. Hãy tìm lại.'); return;
        }
        ctx?.openExamInWorkspace?.(e.id);
      },
    }));
  return [...commands, ...examCommands];
}

function ensurePaletteDOM() {
  if (typeof document === 'undefined') return null;
  ensureCommandPaletteStyles();
  let el = document.getElementById(PALETTE_ID);
  if (el) return el;

  el = document.createElement('div');
  el.id = PALETTE_ID;
  el.className = 'cmd-palette-backdrop';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Tìm đề và công cụ');
  el.hidden = true;
  el.innerHTML = `
    <div class="cmd-palette-panel" role="document">
      <div class="cmd-palette-head">
        <span class="cmd-palette-search-ico" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
        </span>
        <input id="${INPUT_ID}" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="mach-command-palette-list" autocomplete="off" spellcheck="false" aria-label="Tìm đề hoặc công cụ" placeholder="Tìm đề, môn, lớp hoặc công cụ…">
        <button type="button" class="cmd-palette-esc" data-cmd-close aria-label="Đóng bảng tìm kiếm">Esc</button>
      </div>
      <div class="cmd-palette-body" id="mach-command-palette-list" role="listbox" aria-label="Kết quả tìm kiếm"></div>
      <div class="cmd-palette-foot">
        <span>↑↓ Di chuyển · Enter Chọn · Esc Đóng</span>
        <span>Ctrl+K / ⌘K</span>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  el.addEventListener('click', (ev) => {
    if (ev.target === el || ev.target.closest('[data-cmd-close]')) {
      closeCommandPalette();
      return;
    }
    const itemBtn = ev.target.closest('[data-cmd-item]');
    if (itemBtn) {
      const idx = Number(itemBtn.dataset.cmdIndex);
      if (Number.isInteger(idx) && filteredList[idx]) {
        executeCommand(filteredList[idx]);
      }
    }
  });

  el.addEventListener('focusin', (ev) => {
    const itemBtn = ev.target?.closest?.('[data-cmd-item]');
    if (!itemBtn) return;
    const idx = Number(itemBtn.dataset?.cmdIndex);
    if (Number.isInteger(idx) && idx >= 0 && idx < filteredList.length && idx !== activeIdx) {
      activeIdx = idx;
      syncActiveCommandHighlight();
    }
  });

  const input = document.getElementById(INPUT_ID);
  if (input) {
    input.addEventListener('input', () => {
      activeIdx = 0;
      renderCommandItems(input.value);
    });
  }

  return el;
}

function renderCommandItems(query = '') {
  const listEl = document.getElementById('mach-command-palette-list');
  const input = document.getElementById(INPUT_ID);
  if (!listEl) return;
  const all = buildCommandList(paletteCtx);
  const matches = filterCommands(all, query);
  filteredList = matches.slice(0, 40);
  if (activeIdx >= filteredList.length) activeIdx = Math.max(0, filteredList.length - 1);

  if (!filteredList.length) {
    input?.removeAttribute?.('aria-activedescendant');
    listEl.innerHTML = `<div class="cmd-empty">Không tìm thấy đề hoặc công cụ khớp “${esc(query)}”. Thử từ khóa ngắn hơn (ví dụ: <b>toi</b>, <b>ma tran</b>, <b>word</b>, <b>toan 12</b>).</div>`;
    return;
  }

  let lastGroup = '';
  const htmlParts = [];
  filteredList.forEach((cmd, idx) => {
    if (cmd.group && cmd.group !== lastGroup) {
      lastGroup = cmd.group;
      htmlParts.push(`<div class="cmd-group-label">${esc(cmd.group)}</div>`);
    }
    const isActive = idx === activeIdx;
    htmlParts.push(`
      <button type="button" id="mach-cmd-opt-${idx}" role="option" aria-selected="${isActive ? 'true' : 'false'}" class="${isActive ? 'is-active' : ''}" data-cmd-item data-cmd-id="${esc(cmd.id)}" data-cmd-index="${idx}">
        <span class="cmd-item-left">
          <span class="cmd-item-ico" aria-hidden="true">${esc(cmd.ico || '▸')}</span>
          <span class="cmd-item-text">
            <b>${esc(cmd.title)}</b>
            <small>${esc(cmd.desc)}</small>
          </span>
        </span>
        ${cmd.badge ? `<span class="cmd-item-badge">${esc(cmd.badge)}</span>` : ''}
      </button>
    `);
  });
  if (matches.length > filteredList.length) htmlParts.push(`<p class="cmd-group-label" role="status">Hiển thị ${filteredList.length}/${matches.length} kết quả · Nhập thêm từ khóa để thu hẹp</p>`);
  listEl.innerHTML = htmlParts.join('');
  syncActiveCommandHighlight();
}

function syncActiveCommandHighlight() {
  const listEl = document.getElementById('mach-command-palette-list');
  const input = document.getElementById(INPUT_ID);
  if (!listEl) return;
  const items = listEl.querySelectorAll?.('[data-cmd-item]') || [];
  let activeId = '';
  let activeBtn = null;
  items.forEach((btn, idx) => {
    const on = idx === activeIdx;
    btn.classList?.toggle?.('is-active', on);
    btn.setAttribute?.('aria-selected', on ? 'true' : 'false');
    if (on) {
      activeId = btn.id || `mach-cmd-opt-${idx}`;
      activeBtn = btn;
      btn.scrollIntoView?.({ block: 'nearest' });
    }
  });
  if (activeId) input?.setAttribute?.('aria-activedescendant', activeId);
  else input?.removeAttribute?.('aria-activedescendant');
  if (activeBtn && document.activeElement?.closest?.('#mach-command-palette-list [data-cmd-item]') && document.activeElement !== activeBtn) {
    activeBtn.focus?.();
  }
}

async function executeCommand(cmd) {
  if (!cmd) return;
  closeCommandPalette({ restoreFocus: false });
  try {
    await cmd.run?.();
  } catch (err) {
    paletteCtx?.toast?.(err?.message || 'Không thể thực thi lệnh.');
  }
}

export function openCommandPalette(triggerEl = null) {
  const el = ensurePaletteDOM();
  if (!el) return;
  const candidate = triggerEl instanceof HTMLElement
    ? triggerEl
    : (document.activeElement instanceof HTMLElement && !el.contains(document.activeElement) ? document.activeElement : null);
  if (candidate) lastTriggerEl = candidate;
  activeIdx = 0;
  const input = document.getElementById(INPUT_ID);
  if (input) {
    input.value = '';
    input.setAttribute?.('aria-expanded', 'true');
  }
  renderCommandItems('');
  el.hidden = false;
  input?.focus?.();
}

export function closeCommandPalette({ restoreFocus = true } = {}) {
  const el = document.getElementById(PALETTE_ID);
  const input = document.getElementById(INPUT_ID);
  input?.setAttribute?.('aria-expanded', 'false');
  input?.removeAttribute?.('aria-activedescendant');
  if (!el || el.hidden) return;
  el.hidden = true;
  const target = lastTriggerEl;
  lastTriggerEl = null;
  if (restoreFocus && target?.isConnected) {
    target.focus?.();
  }
}

export function toggleCommandPalette(triggerEl = null) {
  const el = document.getElementById(PALETTE_ID);
  if (el && !el.hidden) closeCommandPalette();
  else openCommandPalette(triggerEl);
}

export function initCommandPalette(ctx) {
  paletteCtx = ctx;
  if (typeof document === 'undefined') return;
  ensurePaletteDOM();
  if (initialized) return;
  initialized = true;

  document.addEventListener('click', (ev) => {
    const trigger = ev.target?.closest?.('[data-command-palette-trigger]');
    if (!trigger) return;
    ev.preventDefault();
    ev.stopPropagation();
    openCommandPalette(trigger);
  });

  window.addEventListener(
    'keydown',
    (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.isComposing && ev.key.toLowerCase() === 'k') {
        if (ev.defaultPrevented || document.querySelector('.composer-shell') || document.querySelector('dialog[open]')) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        toggleCommandPalette();
        return;
      }

      const el = document.getElementById(PALETTE_ID);
      if (!el || el.hidden) return;

      if (ev.key === 'Tab') {
        const focusables = [...el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((node) => !node.hidden && !node.closest?.('[hidden]'));
        if (!focusables.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const idx = focusables.indexOf(document.activeElement);
        const nextIdx = ev.shiftKey
          ? (idx <= 0 ? focusables.length - 1 : idx - 1)
          : (idx === -1 || idx >= focusables.length - 1 ? 0 : idx + 1);
        focusables[nextIdx]?.focus?.();
        return;
      }

      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        closeCommandPalette();
        return;
      }
      if (ev.key === 'ArrowDown') {
        if (!filteredList.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        activeIdx = (activeIdx + 1) % filteredList.length;
        syncActiveCommandHighlight();
        return;
      }
      if (ev.key === 'ArrowUp') {
        if (!filteredList.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        activeIdx = (activeIdx - 1 + filteredList.length) % filteredList.length;
        syncActiveCommandHighlight();
        return;
      }
      if (ev.key === 'Enter' && !ev.isComposing) {
        if (document.activeElement?.closest?.('[data-cmd-close]')) {
          ev.preventDefault();
          ev.stopPropagation();
          closeCommandPalette();
          return;
        }
        const focusedItem = document.activeElement?.closest?.('[data-cmd-item]');
        const focusedIdx = focusedItem ? Number(focusedItem.dataset?.cmdIndex) : -1;
        const chosen = (Number.isInteger(focusedIdx) && filteredList[focusedIdx]) || filteredList[activeIdx] || filteredList[0];
        if (!chosen) return;
        ev.preventDefault();
        ev.stopPropagation();
        void executeCommand(chosen);
      }
    },
    { capture: true },
  );
}

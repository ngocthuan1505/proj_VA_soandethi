/**
 * Trang chủ Cá Voi Xanh + Trợ lý Chủ động (Chiến dịch nhiều đề, nhắc rà soát hôm sau, hạn nộp).
 */

import {esc, clone, uid, check} from './core.js';
import {richTextHTML} from './math-content.js';
import {mountVoiceButton} from './voice-input.js';
import {openSchoolResources} from './school-resources.js';
import {SCHOOL_MATRIX_PRESETS} from './assets/school-resources.js';

const WHALE_BADGE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 13c0-4.2 3.8-7 8.8-7 3.6 0 6.2 1.8 6.8 4.4l2.9-1.7c.3-.2.7.1.6.4-.5 2-1.4 3.4-2.8 4.2-.8 2.4-3.7 3.7-7.7 3.7C6.6 17 3 15.6 3 13z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="7.5" cy="11.8" r="1" fill="currentColor"/><path d="M4 19.2c2.2 1.1 4.4 1.1 6.6 0s4.4-1.1 6.6 0c1.1.5 2 .7 2.8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;

const EXAMPLE_PROMPTS = [
  'Đề Toán 11 CK1 chuẩn GDPT 2018',
  'Đề Ngữ văn 10 đọc hiểu',
  'Đề Tiếng Anh 12 THPT',
  'Bộ 10 đề ôn tập Toán 9',
];

const QUICK_BGD_SUBJECTS = [
  {id: 'toan-12', label: 'Toán 12 BGD 2025', subject: 'Toán', grade: '12', tag: 'BGD 2025'},
  {id: 'tin-12', label: 'Tin học 12', subject: 'Tin học', grade: '12', tag: 'Định hướng'},
  {id: 'anh-12', label: 'Tiếng Anh 12', subject: 'Tiếng Anh', grade: '12', tag: 'Nghe/Đọc'},
  {id: 'ly-12', label: 'Vật lí 12', subject: 'Vật lí', grade: '12', tag: 'Công thức'},
  {id: 'hoa-12', label: 'Hóa học 12', subject: 'Hoá học', grade: '12', tag: 'Phản ứng'},
  {id: 'van-12', label: 'Ngữ văn 12', subject: 'Ngữ văn', grade: '12', tag: 'Đọc hiểu'},
  {id: 'sinh-11', label: 'Sinh học 11', subject: 'Sinh học', grade: '11', tag: 'Chuyển hóa'},
  {id: 'su-12', label: 'Lịch sử 12', subject: 'Lịch sử', grade: '12', tag: 'Tư liệu Đ/S'},
  {id: 'dia-12', label: 'Địa lí 12', subject: 'Địa lí', grade: '12', tag: 'Bảng số liệu'},
];


export const HOME_TOOLS = [
  ['design-workspace', 'Soạn đề', 'Trang A4 và ribbon như Word, dán đề cũ giữ công thức.'],
  ['design-teaching-tools', 'Ma trận & đặc tả', 'Lập ma trận, kiểm tỉ lệ mức độ, soạn đề theo ma trận.'],
  ['question-bank', 'Ngân hàng câu hỏi', 'Lọc theo chủ đề, mức độ, dạng câu; chèn vào đề.'],
  ['open-variant-studio', 'Trộn đề', 'Nhiều mã đề kèm bảng đáp án.'],
  ['studio-layout', 'Định dạng theo mẫu', 'Khổ giấy, lề, phông chữ và tiêu đề theo mẫu của trường.'],
  ['check-all', 'Duyệt đề', 'Rà lỗi toàn đề, kiểm đáp án, xem lịch sử phiên bản.'],
];

export const HOME_GUIDES = [
  {id: 'start', kind: 'Làm quen', title: 'Làm quen với màn hình', steps: [
    'Thanh trên cùng: Soạn đề (bàn soạn), Kho đề, Ngân hàng, Ma trận/Mở rộng, Hướng dẫn và Tìm (Ctrl+K). Bấm logo cá voi để về trang chủ.',
    'Góc phải: nút + tạo đề mới, nút tải xuống, chuông nhắc việc, đổi giao diện sáng/tối và tài khoản.',
    'Nút bot tròn ở góc dưới bên phải mở Trợ lý AI ở mọi màn.',
    'Đề tự lưu; dòng "Đã lưu" cạnh tên đề cho biết trạng thái, bấm vào để xem lịch sử phiên bản.',
  ]},
  {id: 'editor', kind: 'Bàn soạn', title: 'Bàn soạn đề kiểu Word', steps: [
    'Menu Tệp, Chỉnh sửa, Xem, Chèn, Công cụ: bấm vào để mở dải lệnh ngang; bấm lại hoặc Esc để đóng.',
    'Ribbon chia nhóm: Thêm câu hỏi, Chèn (mẫu theo môn, hình ảnh, hình vẽ, bảng), Trang đề (đầu đề, khổ giấy, ngắt trang), Công cụ đề (trộn đề, ngân hàng câu, ma trận, phiếu OMR), Xem lại (kiểm phép tính, phân tích đề, lịch sử, tìm & thay).',
    'Thanh định dạng phía trên trang: hoàn tác/làm lại, thu phóng, phông và cỡ chữ, đậm/nghiêng/gạch chân, màu chữ, tô sáng, ∑ chèn công thức.',
    'Gõ thẳng trên trang A4. Nút Đề / Đáp án chuyển giữa bản cho học sinh và bản có đáp án, lời giải.',
    'Cạnh tên đề có trạng thái Dự thảo / Bản duyệt để đánh dấu đề đã duyệt.',
  ]},
  {id: 'questions', kind: 'Câu hỏi', title: 'Thêm và sửa câu hỏi', steps: [
    'Ribbon → Thêm câu hỏi: Trắc nghiệm, Tự luận, Dạng khác (Đúng–sai 4 nhận định, Trả lời ngắn).',
    'Bấm vào câu để sửa nội dung, phương án; chọn đáp án đúng ở chế độ Đáp án.',
    'Chèn công thức bằng nút ∑ hoặc gõ LaTeX; chèn hình, bảng từ nhóm Chèn.',
    'Ngân hàng câu trên ribbon mở ngân hàng để chèn câu có sẵn vào đề.',
  ]},
  {id: 'sources', kind: 'Tài liệu', title: 'Cột Tài liệu và Trợ lý AI', steps: [
    'Cột Tài liệu bên trái có bốn tab: Mục lục (đi tới từng câu), Mẫu đề thi, Nguồn và Học liệu.',
    'Tab Nguồn: Thêm nguồn (tệp PDF, Word, ảnh…), Tạo ghi chú, Tìm nguồn trên web; bấm Quản lý nguồn để chọn nguồn trợ lý được dùng.',
    'Tab Học liệu: tạo đề cương ôn tập, thẻ hỏi–đáp hoặc bài trắc nghiệm nháp từ các nguồn đã chọn, rồi đưa câu vào đề.',
    'Trợ lý AI (nút bot) soạn hoặc sửa câu theo yêu cầu; mọi thay đổi chỉ vào đề sau khi thầy cô xác nhận và có thể hoàn tác.',
  ]},
  {id: 'matrix', kind: 'Ma trận', title: 'Ma trận và bản đặc tả', steps: [
    'Thanh trên cùng → Ma trận: danh sách ma trận; bấm Tạo ma trận mới hoặc mẫu CV 7991 / THPT 2025.',
    'Trong màn soạn ma trận: chọn phạm vi, kì, cấu trúc, tỉ lệ; kéo thả số câu giữa các ô Biết / Hiểu / Vận dụng.',
    'Ba tab: Ma trận, Bản đặc tả, Đề đã soạn. Nút Soạn đề theo ma trận nhờ trợ lý soạn bản nháp đúng cấu trúc; Tải Word để xuất ma trận.',
  ]},
  {id: 'library', kind: 'Kho đề', title: 'Kho đề và Ngân hàng câu hỏi', steps: [
    'Kho đề: mở, nhân bản, nhân bản cho lớp/năm mới, tải bản sao; đề xóa nằm trong Thùng rác và khôi phục được.',
    'Ngân hàng câu hỏi: lọc theo môn, chủ đề, mức độ, dạng câu; chọn câu để chèn vào đề đang soạn.',
  ]},
  {id: 'export', kind: 'Xuất đề', title: 'Trộn đề, in và xuất file', steps: [
    'Ribbon → Trộn đề: tạo nhiều mã đề kèm bảng đáp án.',
    'Nút tải xuống ở góc phải hoặc Tệp → Xuất Word / PDF; Tệp → In đề (Ctrl+P).',
    'Phiếu OMR trên ribbon tạo phiếu trả lời trắc nghiệm để chấm máy.',
    'Kiểm phép tính và Phân tích đề (nhóm Xem lại) nên chạy trước khi xuất.',
  ]},
  {id: 'keys', kind: 'Phím tắt', title: 'Phím tắt thường dùng', steps: [
    'Ctrl+K: tìm nhanh đề hoặc công cụ.',
    'Ctrl+Z / Ctrl+Y: hoàn tác / làm lại.',
    'Ctrl+P: in đề. Ctrl+H: tìm và thay.',
    'Chỉnh sửa → Phím tắt bàn soạn (hoặc lối tắt Phím tắt ở trang chủ) để xem đầy đủ.',
  ]},
];

export function renderGuideHTML(focusId = '') {
  return `<div class="home-guide-modal">${HOME_GUIDES.map((g) => `<details class="home-guide-item"${!focusId || g.id === focusId ? ' open' : ''} data-guide-id="${esc(g.id)}"><summary><small>${esc(g.kind)}</small><b>${esc(g.title)}</b></summary><ul>${g.steps.map((st) => `<li>${esc(st)}</li>`).join('')}</ul></details>`).join('')}<p class="hint">Bấm Ctrl+K để tìm nhanh công cụ ở bất kỳ màn nào.</p></div>`;
}

const WF_LABELS = {
  draft: 'Dự thảo',
  reviewed: 'Đã rà soát',
  approved: 'Bản duyệt',
  printed: 'Bản đã in',
};

let cachedDigest = null;
let cachedSeedStatus = null;
let cachedRooms = null;
let homeRefreshCtx = null;
let homeDemoCleanup = () => {};

function emptyDigest() {
  return {
    badgeCount: 0,
    greeting: 'Chào thầy cô',
    activeCampaigns: [],
    nextDayReviewNudges: [],
    urgentDeadlines: [],
    pendingRoomGrading: {count: 0, rooms: []},
  };
}

export function getCachedProactiveDigest() {
  return cachedDigest || emptyDigest();
}

export async function fetchProactiveDigest(headers = {}) {
  try {
    const res = await fetch('/api/proactive/digest', {headers});
    if (!res.ok) {
      cachedDigest = emptyDigest();
      return cachedDigest;
    }
    const data = await res.json();
    cachedDigest = {
      ...emptyDigest(),
      ...(data && typeof data === 'object' ? data : {}),
    };
    return cachedDigest;
  } catch {
    cachedDigest = emptyDigest();
    return cachedDigest;
  }
}

export async function fetchWorkshopSeedStatus(headers = {}) {
  try {
    const res = await fetch('/api/workshop/seed-status', {headers});
    if (!res.ok) return cachedSeedStatus;
    const data = await res.json();
    if (data && typeof data === 'object') {
      cachedSeedStatus = data;
    }
    return cachedSeedStatus;
  } catch {
    return cachedSeedStatus;
  }
}

function stripAccentForMatch(v) {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function parsePromptIntent(rawPrompt) {
  const text = String(rawPrompt || '').trim();
  const search = text.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  const hoaSearch = search.replace(/\b(?:minh|chuyen|van|hang|bien|phan|tieu|so)\s+hoa\b/g, ' ');
  const subjectRules = [
    [/\bkhoa\s*hoc\s*tu\s*nhien\b|\bkhtn\b/, 'Khoa học tự nhiên'],
    [/\bkhoa\s*hoc\s*may\s*tinh\b/, 'Tin học'],
    [/\bgiao\s*duc\s*kinh\s*te\s*(?:va\s*)?phap\s*luat\b|\bkinh\s*te\s*(?:va\s*)?phap\s*luat\b|\bgdktpl\b|\bktpl\b/, 'Giáo dục kinh tế và pháp luật'],
    [/\blich\s*su\s*(?:va|&)\s*dia\s*l[iy]\b/, 'Lịch sử và Địa lí'],
    [/\bcong\s*nghe\b/, 'Công nghệ'],
    [/\bsinh\s*hoc\b/, 'Sinh học'],
    [/\blich\s*su\b/, 'Lịch sử'],
    [/\bdia\s*l[iy]\b/, 'Địa lí'],
    [/\btin\s*hoc\b/, 'Tin học'],
    [/\bvat\s*l[iy]\b/, 'Vật lí'],
    [/\btieng\s*anh\b|\benglish\b/, 'Tiếng Anh'],
    [/\btieng\s*viet\b/, 'Tiếng Việt'],
    [/\bngu\s*van\b|\bvan\s*hoc\b/, 'Ngữ văn'],
    [/\bgdcd\b|\bgiao\s*duc\s*cong\s*dan\b/, 'GDCD'],
    [/\bhoa\s*hoc\b|\bmon\s+hoa\b|\bhoa\s*(?:lop\s*)?(?:1[0-2]|[89])\b/, 'Hoá học', true],
    [/\btoan\b/, 'Toán'],
    [/\bdoc\s*hieu\b/, 'Ngữ văn'],
  ];
  let subject = 'Toán';
  for (const [re, name, useHoaSearch] of subjectRules) {
    if (re.test(useHoaSearch ? hoaSearch : search)) {
      subject = name;
      break;
    }
  }
  const gradeMatch = search.match(/\b(?:lop|khoi)\s*(1[0-2]|[1-9])\b/)
    || hoaSearch.match(/\b(?:khoa\s*hoc\s*tu\s*nhien|khtn|khoa\s*hoc\s*may\s*tinh|giao\s*duc\s*kinh\s*te\s*(?:va\s*)?phap\s*luat|kinh\s*te\s*(?:va\s*)?phap\s*luat|gdktpl|ktpl|lich\s*su\s*(?:va|&)\s*dia\s*l[iy]|cong\s*nghe|giao\s*duc\s*cong\s*dan|gdcd|ngu\s*van|van\s*hoc|tieng\s*viet|tieng\s*anh|english|vat\s*l[iy]|hoa\s*hoc|sinh\s*hoc|lich\s*su|dia\s*l[iy]|tin\s*hoc|toan|van|anh|viet|li|ly|hoa|sinh|su|dia|tin)\s*(1[0-2]|[1-9])\b/);
  const grade = gradeMatch ? gradeMatch[1] : '10';
  const multiMatch = text.match(/(?:b[oộ]|chi[eế]n\s*d[iị]ch|chu[oỗ]i|lo[aạ]t|t[aạ]o|so[aạ]n)\s+(\d{1,2})\s+đ[eề]/i);
  const parsedCount = multiMatch ? Number(multiMatch[1]) : 0;
  const campaignTarget = parsedCount >= 2 ? Math.min(50, parsedCount) : 0;
  const title = text.length > 90 ? text.slice(0, 87).trim() + '…' : text || `Đề ${subject} lớp ${grade}`;
  return {subject, grade, title, campaignTarget};
}

function ensureHomeStyles() {
  if (typeof document === 'undefined' || document.getElementById('mach-home-style')) return;
  const style = document.createElement('style');
  style.id = 'mach-home-style';
  style.textContent = `
    .home-view {
      flex: 1 1 auto;
      overflow-y: auto;
      background:
        radial-gradient(circle at 12% 8%, rgba(30, 120, 200, 0.09), transparent 42%),
        radial-gradient(circle at 88% 14%, rgba(15, 76, 129, 0.08), transparent 38%),
        var(--bg-canvas, #f3f7fb);
      padding: 24px 20px 44px;
    }
    .home-shell {
      max-width: 1180px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .teaching-tools-view { flex:1 1 auto; min-height:0; overflow:auto; background:var(--bg-canvas,#f3f7fb); color:var(--ink,#1a2b3c); }
    .teaching-tools-shell { max-width:1500px; margin:0 auto; padding:32px 36px 48px; }
    .teaching-tools-tabs { display:flex; gap:8px; margin-bottom:24px; border-bottom:1px solid var(--border,#dbe6f2); }
    .teaching-tools-tabs button { min-height:40px; padding:0 14px; border:0; border-bottom:2px solid var(--brand,#0f4c81); background:transparent; color:var(--brand,#0f4c81); font-weight:650; }
    .teaching-matrix-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; margin-bottom:24px; }
    .teaching-matrix-heading h1 { margin:0; color:var(--ink-strong,#0f1e2e); font:700 clamp(26px,3vw,34px)/1.2 var(--font-ui,"Segoe UI",system-ui,sans-serif); letter-spacing:-.02em; }
    .teaching-matrix-heading p { margin:8px 0 0; color:var(--ink-muted,#4b6075); font-size:14.5px; line-height:1.55; }
    .teaching-matrix-create { flex:none; min-height:42px; padding:0 16px; border:1px solid var(--brand,#0f4c81); border-radius:var(--radius-md,10px); background:var(--brand,#0f4c81); color:#ffffff; font-weight:650; box-shadow:var(--shadow-xs,0 1px 2px rgba(15,30,46,.08)); }
    .teaching-matrix-create:hover { background:var(--brand-hover,#0b3a63); border-color:var(--brand-hover,#0b3a63); }
    .teaching-matrix-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:22px; }
    .teaching-matrix-card { display:flex; flex-direction:column; gap:10px; padding:10px 10px 14px; border:1px solid var(--border,#dbe6f2); border-radius:var(--radius-lg,14px); background:var(--bg-surface,#ffffff); text-align:left; color:var(--ink,#1a2b3c); box-shadow:var(--shadow-xs,0 1px 2px rgba(15,30,46,.05)); }
    .teaching-matrix-card:hover { border-color:var(--brand-border,#b6d4f0); box-shadow:var(--shadow-sm,0 4px 14px rgba(15,30,46,.09)); }
    .teaching-matrix-preview { display:flex; flex-direction:column; gap:7px; min-height:148px; padding:16px 14px; border:1px solid var(--border,#dbe6f2); border-radius:var(--radius-sm,8px); background:var(--bg-elevated,#fafcff); color:var(--ink-muted,#4b6075); font:9px/1.35 Arial,sans-serif; overflow:hidden; }
    .teaching-matrix-preview b { align-self:center; margin-bottom:3px; color:var(--ink-strong,#0f1e2e); font-size:8px; }
    .teaching-matrix-preview-row { display:grid; grid-template-columns:minmax(0,1fr) 24px 24px 24px 24px; gap:4px; align-items:center; white-space:nowrap; }
    .teaching-matrix-preview-row span { overflow:hidden; text-overflow:ellipsis; }
    .teaching-matrix-preview-row span:not(:first-child) { text-align:center; color:var(--ink-muted,#4b6075); }
    .teaching-matrix-card-title { font-size:15px; font-weight:600; color:var(--ink-strong,#0f1e2e); }
    .teaching-matrix-card-meta { color:var(--ink-muted,#4b6075); font-size:12.5px; }
    .teaching-matrix-empty { padding:24px; border:1px dashed var(--border-strong,#c2d4e8); border-radius:var(--radius-md,10px); background:var(--bg-surface,#ffffff); color:var(--ink-muted,#4b6075); }
    html[data-theme="dark"] .teaching-matrix-create { background:#0f4c81; border-color:#4d9cff; color:#ffffff; }
    html[data-theme="dark"] .teaching-matrix-create:hover { background:#165fa0; }
    html[data-theme="dark"] .teaching-matrix-card { background:var(--bg-surface,#131c2e); border-color:#2d3f5e; }
    html[data-theme="dark"] .teaching-matrix-preview { background:#1a263d; border-color:#334666; color:#cbd5e1; }
    html[data-theme="dark"] .teaching-matrix-preview b { color:#f8fafc; }
    .home-hero {
      display: grid;
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
      gap: 24px;
      align-items: stretch;
    }
    .home-hero-left {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 14px;
      padding: 8px 4px;
    }
    .home-whale-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      align-self: flex-start;
      padding: 5px 12px;
      border-radius: var(--radius-pill, 999px);
      background: var(--brand-soft, #e8f2fc);
      border: 1px solid var(--brand-border, #b6d4f0);
      color: var(--brand, #0f4c81);
      font-size: 12px;
      font-weight: 700;
    }
    .home-hero-left h1 {
      margin: 0;
      font-size: clamp(26px, 3vw, 36px);
      line-height: 1.2;
      color: var(--ink-strong, #0f1e2e);
      letter-spacing: -0.02em;
    }
    .home-hero-lead {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.6;
      color: var(--ink-muted, #4b6075);
      max-width: 54ch;
    }
    .home-cta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 14px;
    }
    .home-cta-row button {
      min-height: 56px;
      height: auto;
      padding: 15px 24px;
      border-radius: 12px;
      font-size: 16px;
      font-weight: 700;
      line-height: 1.4;
      transition: transform .16s, box-shadow .16s;
    }
    .home-cta-row button.primary { background:#14558b; box-shadow:0 6px 16px #14558b30; }
    .home-cta-row button:not(.primary) { color:#14558b; border:2px solid #8eb7db; background:#fff; box-shadow:0 3px 10px #14558b12; }
    .home-cta-row button:hover { transform:translateY(-2px); box-shadow:0 8px 20px #14558b30; }
    .home-cta-row button:focus-visible { outline:3px solid #60a5fa; outline-offset:3px; }
    @media(prefers-reduced-motion:reduce) { .home-cta-row button { transition:none; } .home-cta-row button:hover { transform:none; } }
    .home-tools-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 6px;
    }
    .home-tools-strip button {
      height: 32px;
      padding: 0 11px;
      font-size: 12.5px;
      border-radius: var(--radius-pill, 999px);
      background: var(--bg-surface, #fff);
      border: 1px solid var(--line, #dbe6f2);
      color: var(--ink, #1a2b3c);
    }
    .home-tools-strip button:hover {
      border-color: var(--brand-border, #b6d4f0);
      background: var(--brand-soft, #e8f2fc);
      color: var(--brand, #0f4c81);
    }
    .home-prompt-card {
      background: var(--bg-surface, #fff);
      border: 1px solid var(--line, #dbe6f2);
      border-radius: var(--radius-xl, 18px);
      box-shadow: var(--shadow-md, 0 10px 28px rgba(15, 30, 46, 0.12));
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .home-demo-shell { display:flex; flex-direction:column; gap:10px; min-height:312px; padding:14px; border:1px solid var(--line,#dbe6f2); border-radius:14px; background:linear-gradient(160deg,#f8fbff,#eef5fc); }
    .home-demo-label { display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--ink-muted,#4b6075); font-size:11px; }
    .home-demo-label strong { color:var(--brand,#0f4c81); font-size:12px; }
    .home-demo-paper { flex:1; min-height:172px; padding:16px; border:1px solid #dce3ea; border-radius:9px; background:#fff; box-shadow:0 3px 12px rgba(20,40,60,.07); color:var(--ink-strong,#172b42); font-family:var(--font-paper,Georgia,serif); }
    .home-demo-paper-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; padding-bottom:10px; border-bottom:1px solid #e6ebf0; }
    .home-demo-paper-head b { font-size:12px; }
    .home-demo-paper-head small { color:#758496; font:10px/1.4 Arial,sans-serif; }
    .home-demo-placeholder { display:grid; place-items:center; min-height:116px; color:#52667a; font:12px/1.5 Arial,sans-serif; text-align:center; }
    .home-demo-question { margin-top:12px; font-size:13px; line-height:1.55; }
    .home-demo-options { display:grid; grid-template-columns:1fr 1fr; gap:6px 12px; margin-top:8px; font-size:12px; }
    .home-demo-chat { display:flex; flex-direction:column; gap:7px; font-family:Arial,"Segoe UI",sans-serif; }
    .home-demo-status { display:flex; align-items:center; gap:6px; min-height:17px; color:var(--ink-muted,#65778a); font-size:11px; }
    .home-demo-status i { width:7px; height:7px; flex:none; border-radius:50%; background:#26a27b; box-shadow:0 0 0 3px rgba(38,162,123,.12); }
    .home-demo-bubble { align-self:flex-end; max-width:92%; min-height:36px; padding:9px 11px; border-radius:12px 12px 3px 12px; background:#eaf3ff; color:#173f69; font-size:12px; line-height:1.45; }
    .home-demo-caret { display:inline-block; width:1px; height:13px; margin-left:2px; vertical-align:-2px; background:currentColor; animation:home-demo-blink 1s steps(2,start) infinite; }
    .home-demo-composer { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:35px; padding:5px 7px 5px 10px; border:1px solid #dfe6ed; border-radius:9px; background:#fff; color:#9aa5b0; font-size:11px; }
    .home-demo-send { display:grid; place-items:center; width:25px; height:25px; border-radius:7px; background:var(--brand,#0f4c81); color:#fff; font:16px/1 Arial,sans-serif; }
    @keyframes home-demo-blink { to { visibility:hidden; } }
    @media (prefers-reduced-motion: reduce) { .home-demo-caret { animation:none; } }
    .home-a4-preview {
      display: grid;
      grid-template-columns: 76px minmax(0, 1fr);
      gap: 12px;
      align-items: center;
      padding: 10px 12px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--bg-subtle, #edf3fa), var(--brand-soft, #e8f2fc));
      border: 1px solid var(--line, #dbe6f2);
    }
    .home-a4-sheet {
      width: 72px;
      height: 92px;
      background: #fff;
      border: 1px solid var(--line-strong, #c2d4e8);
      border-radius: 5px;
      box-shadow: 0 3px 10px rgba(15, 30, 46, 0.08);
      padding: 7px 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .home-a4-sheet i {
      display: block;
      height: 4px;
      border-radius: 2px;
      background: var(--line, #dbe6f2);
    }
    .home-a4-sheet i.h { height: 5px; width: 70%; margin: 0 auto 2px; background: var(--brand, #0f4c81); opacity: 0.75; }
    .home-a4-sheet i.s { width: 82%; }
    .home-a4-sheet i.m { width: 64%; }
    .home-a4-meta b { display: block; font-size: 13px; color: var(--ink-strong, #0f1e2e); }
    .home-a4-meta small { display: block; font-size: 12px; color: var(--ink-muted, #4b6075); margin-top: 2px; line-height: 1.45; }
    #home-prompt-form {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    #home-prompt-input {
      width: 100%;
      min-height: 86px;
      resize: vertical;
      border-radius: 12px;
      border: 1px solid var(--border-strong, var(--line-strong, #c2d4e8));
      background: var(--bg-elevated, #fafcff);
      color: var(--ink-strong, #0f1e2e);
      padding: 10px 12px;
      font-size: 14px;
      line-height: 1.5;
    }
    #home-prompt-input:focus {
      border-color: var(--brand, #0f4c81);
      box-shadow: 0 0 0 3px var(--brand-glow, rgba(15, 76, 129, 0.14));
      outline: none;
    }
    .home-prompt-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .home-prompt-left-actions, .home-prompt-right-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .home-prompt-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .home-prompt-chip {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: var(--radius-pill, 999px);
      background: var(--bg-elevated, #fafcff);
      border: 1px solid var(--line, #dbe6f2);
      color: var(--ink-muted, #4b6075);
    }
    .home-prompt-chip:hover {
      background: var(--brand-soft, #e8f2fc);
      border-color: var(--brand-border, #b6d4f0);
      color: var(--brand, #0f4c81);
    }
    .home-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .home-section-head h2 {
      margin: 0;
      font-size: 16.5px;
      color: var(--ink-strong, #0f1e2e);
    }
    .home-section-head p {
      margin: 2px 0 0;
      font-size: 12.5px;
      color: var(--ink-muted, #4b6075);
    }
    .home-proactive-panel {
      background: var(--bg-surface, #fff);
      border: 1px solid var(--line, #dbe6f2);
      border-radius: var(--radius-lg, 14px);
      padding: 16px;
      box-shadow: var(--shadow-xs, 0 1px 2px rgba(15, 30, 46, 0.05));
    }
    .home-proactive-panel.is-empty,
    .home-proactive-panel:has(.home-proactive-empty-note) {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 12px;
      padding: 10px 14px;
    }
    .home-proactive-panel.is-empty .home-section-head,
    .home-proactive-panel:has(.home-proactive-empty-note) .home-section-head {
      display: contents;
    }
    .home-proactive-panel.is-empty .home-section-head h2,
    .home-proactive-panel:has(.home-proactive-empty-note) .home-section-head h2 {
      font-size: 14px;
      margin: 0;
    }
    .home-proactive-panel.is-empty .home-section-head p,
    .home-proactive-panel:has(.home-proactive-empty-note) .home-section-head p {
      display: none;
    }
    .home-proactive-panel.is-empty .home-proactive-body,
    .home-proactive-panel:has(.home-proactive-empty-note) .home-proactive-body {
      order: 1;
      flex: 1 1 220px;
      font-size: 12.5px;
      color: var(--ink-muted, #4b6075);
    }
    .home-proactive-panel.is-empty .home-section-head .buttons,
    .home-proactive-panel:has(.home-proactive-empty-note) .home-section-head .buttons {
      order: 2;
      margin-left: auto;
    }
    .home-proactive-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
    }
    .proactive-card {
      border: 1px solid var(--line, #dbe6f2);
      border-radius: 12px;
      padding: 12px;
      background: var(--bg-elevated, #fafcff);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .proactive-card.is-warn {
      border-color: var(--warn-border, #f59e0b);
      background: var(--warn-bg, #fffbeb);
    }
    .proactive-card-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .proactive-card-title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--ink-strong, #0f1e2e);
      margin: 0;
    }
    .proactive-card-msg {
      font-size: 12.5px;
      color: var(--ink-muted, #4b6075);
      margin: 0;
      line-height: 1.45;
    }
    .proactive-progress {
      height: 7px;
      border-radius: 999px;
      background: var(--line, #dbe6f2);
      overflow: hidden;
    }
    .proactive-progress > span {
      display: block;
      height: 100%;
      background: linear-gradient(90deg, var(--brand, #0f4c81), var(--accent, #1e78c8));
      border-radius: 999px;
    }
    .home-recent-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .home-recent-card {
      background: var(--bg-surface, #fff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: 12px;
      padding: 14px;
      text-align: left;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
      min-width: 0;
    }
    .home-recent-card:hover {
      border-color: var(--brand-border, #b6d4f0);
      box-shadow: var(--shadow-sm, 0 2px 8px rgba(15, 30, 46, 0.07));
      transform: translateY(-1px);
    }
    .home-recent-card b {
      font-size: 14px;
      color: var(--ink-strong, #0f1e2e);
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    .home-recent-meta {
      font-size: 12px;
      color: var(--ink-muted, #4b6075);
    }
    /* Command Center Bento 2.0 */
    .home-kpi-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .home-kpi-card {
      width: 100%;
      background: var(--bg-surface, #fff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: var(--radius-lg, 14px);
      padding: 13px 15px;
      display: flex;
      flex-direction: column;
      align-items: stretch;
      justify-content: flex-start;
      gap: 4px;
      min-width: 0;
      text-align: left;
      font: inherit;
      color: inherit;
      cursor: pointer;
      box-shadow: var(--shadow-xs, 0 1px 2px rgba(15, 30, 46, 0.05));
    }
    .home-kpi-card:hover:not(:disabled) {
      border-color: var(--brand-border, #b6d4f0);
      background: var(--bg-elevated, #fafcff);
      box-shadow: var(--shadow-sm, 0 2px 8px rgba(15, 30, 46, 0.07));
      transform: translateY(-1px);
    }
    .home-kpi-card:focus-visible {
      outline: 2px solid var(--accent, #1e78c8);
      outline-offset: 2px;
      border-color: var(--brand, #0f4c81);
    }
    .home-kpi-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
    }
    .home-kpi-arrow {
      flex: 0 0 auto;
      font-size: 13px;
      font-weight: 700;
      color: var(--brand, #0f4c81);
      opacity: 0.78;
      transition: transform 150ms ease, opacity 150ms ease;
    }
    .home-kpi-card:hover .home-kpi-arrow,
    .home-kpi-card:focus-visible .home-kpi-arrow {
      opacity: 1;
      transform: translateX(2px);
    }
    .home-kpi-label {
      font-size: 12px;
      font-weight: 600;
      color: var(--ink-muted, #4b6075);
    }
    .home-kpi-val {
      font-size: 24px;
      font-weight: 800;
      line-height: 1.15;
      color: var(--ink-strong, #0f1e2e);
      font-variant-numeric: tabular-nums;
    }
    .home-kpi-sub {
      font-size: 11.5px;
      color: var(--ink-muted, #4b6075);
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .home-bento-row {
      display: grid;
      grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
      gap: 14px;
      align-items: stretch;
    }
    .home-bento-card {
      background: var(--bg-surface, #fff);
      border: 1px solid var(--border, var(--line, #dbe6f2));
      border-radius: var(--radius-lg, 14px);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      box-shadow: var(--shadow-xs, 0 1px 2px rgba(15, 30, 46, 0.05));
    }
    .home-quick-subjects {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .home-subj-btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 8px 10px;
      min-height: 38px;
      border-radius: 10px;
      border: 1px solid var(--border, var(--line, #dbe6f2));
      background: var(--bg-elevated, #fafcff);
      color: var(--ink, #1a2b3c);
      font-size: 12.5px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      min-width: 0;
    }
    .home-subj-btn:hover {
      border-color: var(--brand, #0f4c81);
      background: var(--brand-soft, #e8f2fc);
      color: var(--brand, #0f4c81);
    }
    .home-subj-btn span:first-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .home-subj-tag {
      flex: 0 0 auto;
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 999px;
      background: var(--bg-subtle, #edf3fa);
      color: var(--ink-muted, #4b6075);
    }
    .home-workshop-card {
      background: linear-gradient(145deg, var(--bg-surface, #fff) 0%, var(--brand-soft, #e8f2fc) 100%);
      justify-content: space-between;
    }
    .home-workshop-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .header-actions .proactive-bell-btn {
      position: relative;
      width: 32px;
      min-width: 32px;
      height: 32px;
      min-height: 32px;
      padding: 0;
      flex-shrink: 0;
    }
    .proactive-center-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .proactive-bell-badge {
      position: absolute;
      top: -4px;
      right: -4px;
      min-width: 17px;
      height: 17px;
      padding: 0 4px;
      border-radius: 999px;
      background: #b91c1c;
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 1;
      pointer-events: none;
      box-shadow: 0 0 0 2px var(--bg-surface, #fff);
    }
    @media (max-width: 1120px) {
      .home-bento-row { grid-template-columns: 1fr; }
    }
    @media (max-width: 960px) {
      .home-hero { grid-template-columns: 1fr; }
      .home-kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .home-recent-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 760px) {
      .teaching-tools-shell { padding:22px 14px 36px; }
      .teaching-matrix-heading { flex-direction:column; }
      .teaching-matrix-grid { grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:12px; }
      .home-demo-shell { min-height:0; padding:10px; }
      .home-demo-paper { min-height:150px; padding:12px; }
      .home-demo-options { grid-template-columns:1fr; gap:4px; }
      .home-demo-label { align-items:flex-start; flex-direction:column; gap:2px; }
      .header-actions .proactive-bell-btn {
        width: auto;
        min-width: var(--touch-min, 44px);
        min-height: var(--touch-min, 44px);
        padding: 6px;
      }
      .home-prompt-right-actions .voice-mic-btn {
        min-width: 40px;
        min-height: 40px;
        width: 40px;
        height: 40px;
        padding: 0;
      }
    }
    @media (max-width: 640px) {
      .home-view { padding: 14px 12px 32px; }
      .home-quick-subjects { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .home-recent-grid { grid-template-columns: 1fr; }
      .home-cta-row button, .home-tools-strip button, .home-prompt-bar button, .home-section-head button, .proactive-card .buttons button { min-height: 40px; }
      .home-prompt-chip { min-height: 40px; }
    }
  `;
  style.textContent+=`
    .home-hero{align-items:center;gap:34px}
    .home-prompt-card{position:relative;display:flex;flex-direction:column;gap:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;min-width:0}
    .home-demo-shell{display:block;min-height:0;padding:0;border:0;border-radius:0;background:transparent}
    .home-demo-paper{height:470px;min-height:0;box-sizing:border-box;overflow:hidden;padding:30px 34px;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-md,10px);background:#ffffff;box-shadow:var(--shadow-sm,0 2px 8px rgba(15,30,46,.07));color:#1a2b3c;transition:opacity .4s ease;flex:none}
    .home-demo-paper-head{display:grid;grid-template-columns:1fr;text-align:center;align-items:center;justify-items:center;gap:4px;padding:6px 0 18px;border-bottom:1px solid #777;font:700 14px/1.65 "Times New Roman",Times,serif;letter-spacing:normal;font-synthesis:none}
    .home-demo-paper-head b{font-size:14px}.home-demo-paper-head small{display:block;font:400 13px/1.6 "Times New Roman",Times,serif;color:inherit;margin-top:3px}
    .home-demo-placeholder{min-height:225px;text-align:left;place-items:start;padding-top:32px;font-size:14px;color:#52667a}
    .home-demo-question{margin-top:18px;font:15.5px/1.65 "Times New Roman",Times,serif;font-synthesis:none;letter-spacing:normal;opacity:0;transform:translateY(7px);transition:opacity .55s ease,transform .55s cubic-bezier(.2,.7,.3,1)}
    .home-demo-question.is-revealed{opacity:1;transform:translateY(0)}.home-demo-options{grid-template-columns:1fr 1fr;font:15px/1.55 "Times New Roman",Times,serif;font-synthesis:none;letter-spacing:normal;gap:6px 20px;margin-top:8px}
    .home-demo-question .katex{font-size:1.04em}.home-demo-skeleton{display:flex;flex-direction:column;gap:7px;margin-top:18px;opacity:.6;transition:opacity .4s}
    .home-demo-skeleton i{display:block;height:7px;border-radius:6px;background:linear-gradient(90deg,#e5eff9,#f3f7fb,#e5eff9);background-size:200% 100%;animation:home-demo-shimmer 2.4s ease infinite}
    .home-demo-skeleton i:nth-child(1){width:90%}.home-demo-skeleton i:nth-child(2){width:73%}.home-demo-skeleton i:nth-child(3){width:85%}
    #home-prompt-form.home-floating-composer{position:relative;z-index:1;box-sizing:border-box;width:83%;margin:-85px 0 0 auto;padding:14px;border:1px solid var(--border,#dbe6f2);border-radius:var(--radius-lg,14px);background:var(--bg-elevated,#fafcff);box-shadow:var(--shadow-md,0 10px 28px rgba(15,30,46,.12));gap:8px}
    .home-prompt-label{font-size:13px;font-weight:650;color:var(--ink-strong,#344757)}
    .home-demo-chat{min-height:0;justify-content:flex-end;gap:6px}.home-demo-chat:not(:has(.home-demo-bubble:not([hidden]))):has([data-demo-status]:empty){display:none}.home-demo-bubble{align-self:flex-end;max-width:94%;box-sizing:border-box;min-height:0;padding:12px 15px;border-radius:11px 11px 4px 11px;background:var(--brand,#0f4c81);color:#fff;font-size:15px;line-height:1.5;animation:home-demo-bubble-in .4s ease both}html[data-theme="dark"] .home-demo-bubble{background:#1d4ed8;color:#fff}
    .home-demo-bubble[hidden]{display:none}.home-demo-status{min-height:22px;color:var(--ink-muted,#4b6075);font-size:13px;line-height:1.5}.home-demo-status:has(> [data-demo-status]:empty){display:none;min-height:0}
    .home-composer-input{position:relative;border:1px solid var(--border-strong,#c2d4e8);border-radius:var(--radius-md,10px);background:var(--bg-surface,#ffffff);overflow:hidden}
    #home-prompt-input{display:block;position:relative;z-index:1;width:100%;min-height:65px;box-sizing:border-box;padding:10px 12px;border:0;border-radius:var(--radius-md,10px);background:transparent;color:var(--ink,#1a2b3c);font:15px/1.5 var(--font-ui,"Segoe UI",Arial,sans-serif);resize:none;box-shadow:none}
    #home-prompt-input:focus{box-shadow:none}.home-composer-input:focus-within{border-color:var(--brand,#0f4c81);box-shadow:0 0 0 2px var(--brand-soft,#e8f2fc)}
    .home-demo-input-overlay{position:absolute;inset:0;z-index:2;padding:10px 12px;pointer-events:none;font:15px/1.5 var(--font-ui,"Segoe UI",Arial,sans-serif);color:var(--ink-muted,#4b6075);white-space:pre-wrap;overflow:hidden}
    .home-demo-input-overlay[hidden]{display:none}.home-demo-caret{height:16px;vertical-align:-3px;background:var(--brand,#0f4c81)}
    .home-prompt-bar{gap:6px;flex-wrap:nowrap}.home-prompt-left-actions button{display:grid;place-items:center;width:31px;height:31px;padding:4px;border:0;background:transparent;color:var(--ink-muted,#4b6075)}.home-prompt-bar svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    #home-prompt-submit{display:grid;place-items:center;width:33px;height:33px;min-height:33px;padding:6px;border:0;border-radius:var(--radius-sm,8px);background:var(--brand,#0f4c81);color:white}html[data-theme="dark"] #home-prompt-submit{background:#1d64c8;color:#ffffff}html[data-theme="dark"] #home-prompt-submit:hover:not(:disabled){background:#165fa0}
    .home-prompt-chips{margin:14px 0 4px 17%;gap:6px}.home-prompt-chip{font-size:11px}
    [data-demo-phase=typing] .home-demo-skeleton{opacity:0}
    [data-home-demo].demo-fading .home-demo-paper,[data-home-demo].demo-fading .home-demo-chat{opacity:0}.home-demo-chat{transition:opacity .4s ease}
    @keyframes home-demo-shimmer{to{background-position:-200% 0}}@keyframes home-demo-bubble-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
    @media(min-width:761px) and (max-height:780px){.home-view{padding:14px 20px 32px}.home-shell{gap:16px}.home-demo-paper{height:355px;padding:22px 26px}.home-demo-placeholder{min-height:145px;padding-top:16px}#home-prompt-form.home-floating-composer{margin-top:-74px}}
    @media(max-width:760px){.home-demo-paper{height:455px;padding:22px 24px}.home-demo-paper-head{font-size:12px}.home-demo-paper-head b{font-size:12px}.home-demo-options{grid-template-columns:1fr 1fr;font-size:13px;gap:5px 10px}.home-demo-question{font-size:14px}#home-prompt-form.home-floating-composer{width:92%;padding:12px;margin-top:-70px}.home-prompt-chips{margin-left:8%}.home-prompt-bar button{min-height:33px}}
    @media(prefers-reduced-motion:reduce){.home-demo-question,.home-demo-paper,.home-demo-chat,.home-demo-skeleton{transition:none}.home-demo-caret,.home-demo-bubble,.home-demo-skeleton i{animation:none}}
  `;

  style.textContent += `
    /* Bố cục phần tiếp tục bàn soạn; giữ bảng màu và token theme hiện tại. */
    .home-view .home-recent-section { margin-top:24px; }
    .home-view .home-recent-section .home-section-head { align-items:center; gap:16px; margin-bottom:28px; }
    .home-view :is(.home-recent-section,.home-bento-row) .home-section-head h2 { font-size:28px; line-height:1.3; font-weight:500; }
    .home-view :is(.home-recent-section,.home-bento-row) .home-section-head p { margin:8px 0 0; font-size:14px; line-height:1.6; }
    .home-view .home-recent-section .home-section-head > button { display:inline-flex; align-items:center; gap:12px; background:transparent; border:0; box-shadow:none; font-size:14px; font-weight:400; }
    .home-view :is(.home-recent-bottom,.home-section-head,.home-sample-link) svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; flex-shrink:0; }
    .home-view .home-recent-grid { gap:24px; }
    .home-view .home-recent-card { min-height:224px; padding:28px; gap:24px; align-items:stretch; border-radius:14px; box-shadow:none; transition:border-color 160ms ease,background-color 160ms ease; }
    .home-view .home-recent-card:first-child { border-color:var(--brand); }
    .home-view .home-recent-card:hover { transform:none; box-shadow:none; }
    .home-view .home-recent-top { display:flex; justify-content:space-between; align-items:center; gap:12px; color:var(--ink-muted); font-size:13px; line-height:20px; }
    .home-view .home-recent-status { display:inline-flex; align-items:center; gap:8px; white-space:nowrap; }
    .home-view .home-recent-status::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; }
    .home-view .home-recent-card b { font-size:20px; line-height:1.5; font-weight:500; }
    .home-view .home-recent-bottom { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; margin-top:auto; }
    .home-view .home-recent-meta { font-size:13px; line-height:20px; }
    .home-view .home-recent-meta small { display:block; font-size:11px; margin-top:4px; }
    /* Polish theo unslop — Damir Sokolovsky (@heydamir), CC BY 4.0, https://heydamir.design/unslop */
    .home-view .home-kpi-strip { grid-template-columns:repeat(3,minmax(0,1fr)); margin:24px 0 32px; padding:0; gap:16px; border:0; }
    .home-view .home-kpi-card { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto 1fr auto; gap:12px; align-items:start; align-content:stretch; min-height:152px; padding:24px; border:1px solid var(--line); border-radius:12px; background:var(--bg-surface); box-shadow:none; transform:none; text-align:left; transition:border-color 160ms ease,background-color 160ms ease; }
    .home-view .home-kpi-card:hover:not(:disabled) { border-color:var(--brand-border,var(--brand)); background:var(--bg-elevated,var(--bg-surface)); box-shadow:none; transform:none; }
    .home-view .home-kpi-card:focus-visible { outline:2px solid var(--brand); outline-offset:4px; }
    .home-view .home-kpi-head { grid-column:1; grid-row:1; width:100%; gap:16px; }
    .home-view .home-kpi-label { font-size:14px; line-height:20px; font-weight:500; color:var(--ink-muted); }
    .home-view .home-kpi-val { grid-column:1; grid-row:2; align-self:center; min-width:0; font-size:32px; line-height:36px; font-weight:500; font-variant-numeric:tabular-nums; color:var(--ink-strong); }
    .home-view .home-kpi-sub { grid-column:1; grid-row:3; font-size:13px; line-height:20px; white-space:normal; overflow:visible; color:var(--ink-muted); }
    .home-view .home-kpi-arrow { display:inline-flex; align-items:center; opacity:1; color:var(--ink-muted); transform:none; transition:color 160ms ease; }
    .home-view .home-kpi-arrow svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
    .home-view .home-kpi-card:is(:hover,:focus-visible) .home-kpi-arrow { color:var(--brand); transform:none; }
    .home-view .home-bento-row { grid-template-columns:minmax(0,1.7fr) minmax(0,1fr); gap:40px; }
    .home-view .home-subject-panel { padding:0; gap:24px; background:transparent; border:0; border-radius:0; box-shadow:none; }
    .home-view .home-subject-panel .home-section-head { margin-bottom:0; }
    .home-view .home-quick-subjects { gap:0; border-top:1px solid var(--line); }
    .home-view .home-subj-btn { min-height:64px; padding:16px; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; font-size:16px; font-weight:400; box-shadow:none; }
    .home-view .home-subj-btn:hover { background:var(--brand-soft); }
    .home-view .home-subj-number { font:400 12px/1.5 Consolas,monospace; color:var(--ink-muted); }
    .home-view .home-subject-tools { display:flex; flex-wrap:wrap; gap:8px 20px; }
    .home-view .home-subject-tools button { padding:4px 0; min-height:32px; background:transparent; border:0; box-shadow:none; font-size:12px; font-weight:400; }
    .home-view .home-workshop-card { padding:32px; gap:24px; min-height:300px; border:0; box-shadow:none; border-radius:16px; }
    .home-view .home-sample-eyebrow { font:400 12px/1.5 Consolas,monospace; color:var(--ink-muted); }
    .home-view .home-workshop-card .home-section-head p { margin-top:12px; }
    .home-view .home-workshop-actions { margin-top:auto; }
    .home-view .home-sample-link { display:inline-flex; align-items:center; gap:12px; padding:8px 0; min-height:40px; border:0; background:transparent; color:var(--brand); box-shadow:none; font-size:14px; font-weight:400; }
    .home-view .home-sample-link:hover:not(:disabled) { background:transparent; color:var(--brand); text-decoration:underline; text-underline-offset:4px; }
    @media(max-width:1100px) {
      .home-view .home-recent-card { padding:24px; }
      .home-view .home-recent-top { flex-wrap:wrap; gap:8px; }
      .home-view .home-kpi-card { padding:20px; gap:12px; }
      .home-view .home-bento-row { gap:24px; }
    }
    @media(max-width:760px) {
      .home-view .home-recent-section { margin-top:16px; }
      .home-view .home-recent-section .home-section-head { gap:12px; margin-bottom:20px; }
      .home-view :is(.home-recent-section,.home-bento-row) .home-section-head h2 { font-size:24px; }
      .home-view .home-recent-grid { grid-template-columns:1fr; gap:12px; }
      .home-view .home-recent-card { min-height:180px; padding:20px; gap:16px; }
      .home-view .home-recent-card b { font-size:18px; }
      .home-view .home-kpi-strip { grid-template-columns:1fr; padding:0; gap:12px; margin-block:16px 24px; }
      .home-view .home-kpi-card { min-height:136px; padding:20px; gap:8px; }
      .home-view .home-kpi-val { font-size:28px; line-height:32px; }
      .home-view .home-bento-row { grid-template-columns:1fr; gap:32px; }
      .home-view .home-quick-subjects { grid-template-columns:repeat(2,minmax(0,1fr)); }
      .home-view .home-subj-btn { min-height:56px; padding:12px; }
      .home-view .home-workshop-card { padding:24px; min-height:280px; }
    }
  `;
  style.textContent+='.home-demo-placeholder[hidden],[data-demo-question][hidden]{display:none}';
  document.head.appendChild(style);
}

export function formatDateShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function formatLocalDateTimeInput(ts) {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function renderProactiveCardsHTML(digest, state = null) {
  const cards = [];

  for (const camp of digest.activeCampaigns || []) {
    const pct = Math.min(100, Math.round((camp.completedCount / Math.max(1, camp.targetCount)) * 100));
    const metaParts = [
      camp.subject ? String(camp.subject) : '',
      camp.grade ? `Lớp ${camp.grade}` : '',
      camp.dueAt ? `Hạn: ${formatDateShort(camp.dueAt)}` : '',
    ].filter(Boolean);
    cards.push(`
      <article class="proactive-card" data-campaign-id="${esc(camp.id)}">
        <div class="proactive-card-head">
          <h3 class="proactive-card-title">${esc(camp.title)}</h3>
          <span class="pill">${camp.completedCount}/${camp.targetCount} đề</span>
        </div>
        ${metaParts.length ? `<p class="proactive-card-msg">${esc(metaParts.join(' · '))}</p>` : ''}
        <div class="proactive-progress" aria-label="Tiến độ ${pct}%"><span style="width:${pct}%"></span></div>
        <p class="proactive-card-msg">${esc(camp.message || `Đã xong ${camp.completedCount}/${camp.targetCount} đề — Bấm soạn tiếp đề ${camp.nextOrdinal}`)}</p>
        <div class="buttons">
          <button type="button" class="primary tiny-btn" data-action="home-continue-campaign" data-id="${esc(camp.id)}" data-title="${esc(camp.title)}" data-subject="${esc(camp.subject || '')}" data-grade="${esc(camp.grade || '')}" data-ordinal="${camp.nextOrdinal}">Soạn tiếp đề ${camp.nextOrdinal}</button>
          ${camp.completedCount >= camp.targetCount ? `<button type="button" class="tiny-btn" data-action="proactive-complete-campaign" data-id="${esc(camp.id)}">Hoàn thành</button>` : ''}
          <button type="button" class="tiny-btn ghost" data-action="proactive-archive-campaign" data-id="${esc(camp.id)}">Lưu trữ</button>
        </div>
      </article>
    `);
  }

  for (const nudge of digest.nextDayReviewNudges || []) {
    cards.push(`
      <article class="proactive-card is-warn" data-review-exam="${esc(nudge.examId)}">
        <div class="proactive-card-head">
          <h3 class="proactive-card-title">Rà soát: ${esc(nudge.title)}</h3>
          <span class="pill warn">${nudge.draftQuestionCount} câu chưa duyệt</span>
        </div>
        <p class="proactive-card-msg">${esc(nudge.message)}</p>
        <div class="buttons">
          <button type="button" class="tiny-btn" data-action="home-open-exam" data-id="${esc(nudge.examId)}">Mở rà soát ngay</button>
        </div>
      </article>
    `);
  }

  for (const dl of digest.urgentDeadlines || []) {
    const isRem = dl.source === 'reminder';
    const campaignId = isRem
      ? (dl.targetType === 'campaign' ? String(dl.targetId || '').trim() : '')
      : dl.id;
    const attachedExamId =
      isRem && (dl.targetType === 'exam' || (!dl.targetType && dl.targetId))
        ? String(dl.targetId || '').trim()
        : '';
    const localExam =
      attachedExamId && Array.isArray(state?.exams)
        ? state.exams.find((ex) => ex && ex.id === attachedExamId)
        : null;
    const attachedExamTitle = String(dl.targetTitle || dl.examTitle || localExam?.title || '').trim();
    cards.push(`
      <article class="proactive-card ${dl.overdue ? 'is-warn is-overdue' : 'is-due'}" data-deadline-id="${esc(dl.id)}">
        <div class="proactive-card-head">
          <h3 class="proactive-card-title">${esc(dl.title)}</h3>
          <span class="pill proactive-due-pill ${dl.overdue ? 'warn is-overdue' : 'is-due'}">${dl.overdue ? 'Quá hạn' : 'Sắp đến hạn'}</span>
        </div>
        <p class="proactive-card-msg">${esc(dl.message)}${dl.dueAt ? ` · ${esc(formatDateShort(dl.dueAt))}` : ''}</p>
        ${
          isRem && attachedExamId
            ? `<p class="proactive-card-msg" data-reminder-exam="${esc(attachedExamId)}"><strong>Đề gắn kèm:</strong> ${esc(attachedExamTitle || attachedExamId)}</p>`
            : ''
        }
        <div class="buttons">
          ${campaignId ? `<button type="button" class="tiny-btn" data-action="home-open-campaign" data-id="${esc(campaignId)}">Mở chiến dịch</button>` : ''}
          ${
            isRem
              ? `${attachedExamId ? `<button type="button" class="tiny-btn primary" data-action="home-open-exam" data-id="${esc(attachedExamId)}">Mở đề</button>` : ''}
                 <button type="button" class="tiny-btn" data-action="proactive-done-reminder" data-id="${esc(dl.id)}">Đã xong</button>
                 <button type="button" class="tiny-btn ghost" data-action="proactive-snooze-reminder" data-id="${esc(dl.id)}" data-hours="4">Hoãn 4 giờ</button>`
              : ''
          }
        </div>
      </article>
    `);
  }


  if (!cards.length) {
    return `<span class="home-proactive-empty-note">Chưa có chiến dịch hay nhắc lịch nào.</span>`;
  }
  return `<div class="home-proactive-grid">${cards.join('')}</div>`;
}

async function fetchHomeRoomsList() { return []; }

function pickPreferredActiveRoom(rooms, currentExamId = '') {
  const list = Array.isArray(rooms) ? rooms.filter((r) => r && r.id) : [];
  if (!list.length) return null;
  const openRooms = list.filter((r) => r.status === 'open');
  const pool = openRooms.length ? openRooms : list;
  return (
    (currentExamId ? pool.find((r) => r.examId === currentExamId) : null) ||
    pool.find((r) => Number(r.needsManualCount || 0) > 0) ||
    pool.find((r) => Number(r.attemptCount || 0) > 0) ||
    pool[0]
  );
}

function computeHomeKpiSnapshot(
  state,
  digest = getCachedProactiveDigest(),
  seedStatus = cachedSeedStatus,
  rooms = cachedRooms,
) {
  const localExamsCount = Array.isArray(state?.exams) ? state.exams.length : 0;
  const serverCounts = seedStatus?.counts || seedStatus?.seeded || seedStatus || {};
  const examCount = Math.max(localExamsCount, Number(serverCounts.exams || 0));
  const bankCount = serverCounts.question_bank ?? serverCounts.questionBank ?? null;
  const liveRoomsCount = Array.isArray(rooms) ? rooms.length : null;
  const roomCount = Math.max(
    Number(serverCounts.exam_rooms ?? serverCounts.examRooms ?? digest?.pendingRoomGrading?.rooms?.length ?? 0),
    liveRoomsCount ?? 0,
  );
  const submissionCount = serverCounts.submissions ?? digest?.pendingRoomGrading?.count ?? 0;
  const openRoom = pickPreferredActiveRoom(rooms, state?.current || '');
  const activeOpenRoom = openRoom && openRoom.status === 'open' ? openRoom : null;
  const reminderCount =
    (digest?.urgentDeadlines?.length || 0) +
    (digest?.nextDayReviewNudges?.length || 0) +
    (digest?.activeCampaigns?.length || 0);
  return {examCount, bankCount, roomCount, submissionCount, reminderCount, activeOpenRoom};
}

function updateHomeKpiDom(state, digest, seedStatus, rooms = cachedRooms) {
  if (typeof document === 'undefined') return;
  const kpi = computeHomeKpiSnapshot(state, digest, seedStatus, rooms);
  const examsEl = document.querySelector('[data-home-kpi="exams"]');
  if (examsEl) examsEl.textContent = String(kpi.examCount);
  const bankEl = document.querySelector('[data-home-kpi="bank"]');
  if (bankEl && kpi.bankCount != null) bankEl.textContent = String(kpi.bankCount);
  const remEl = document.querySelector('[data-home-kpi="reminders"]');
  if (remEl) remEl.textContent = String(kpi.reminderCount);
}

export function renderHomeViewHTML(state, digest = getCachedProactiveDigest()) {
  const exams = [...(state?.exams || [])]
    .sort((a, b) => Number(b.updated || 0) - Number(a.updated || 0))
    .slice(0, 3);
  const totalExams = (state?.exams || []).length;
  const kpi = computeHomeKpiSnapshot(state, digest, cachedSeedStatus);

  const recentCards = exams.length
    ? exams
        .map((ex) => {
          const wf = WF_LABELS[ex.workflowStatus] || 'Dự thảo';
          const statusCls = ex.workflowStatus === 'approved' || ex.workflowStatus === 'printed' ? 'ok' : '';
          return `
            <button type="button" class="home-recent-card" data-action="home-open-exam" data-id="${esc(ex.id)}">
              <div class="home-recent-top">
                <span>${esc(ex.subject || 'Môn học')} · Lớp ${esc(ex.grade || '—')}</span>
                <span class="home-recent-status ${statusCls}">${esc(wf)}</span>
              </div>
              <b>${esc(ex.title || 'Đề chưa đặt tên')}</b>
              <div class="home-recent-bottom"><div class="home-recent-meta">${ex.questions?.length || 0} câu · ${ex.minutes || 45} phút<small>${esc(formatDateShort(ex.updated))}${ex.sample ? ' · Mẫu' : ''}</small></div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></div>
            </button>
          `;
        })
        .join('')
    : '<p class="hint">Chưa có đề nào. Bấm “Tạo đề mới” để tạo đề đầu tiên.</p>';

  const proactiveHTML = renderProactiveCardsHTML(digest, state);
  const proactiveEmpty = proactiveHTML.includes('home-proactive-empty-note');
  const recentSectionHTML = `
        <section class="home-recent-section" aria-label="Đề gần đây">
          <div class="home-section-head">
            <div>
              <h2>Đề gần đây</h2>
              <p>3 đề sửa gần nhất. Bấm vào đề để tiếp tục soạn.</p>
            </div>
            <button type="button" class="primary home-view-all-btn" data-action="library">Xem toàn bộ kho đề${totalExams > 3 ? ` (${totalExams})` : ''} <span aria-hidden="true">→</span></button>
          </div>
          <div class="home-recent-grid">${recentCards}</div>
        </section>`;

  const subjectOrder = ['toan-12', 'van-12', 'anh-12', 'ly-12', 'hoa-12', 'sinh-11', 'su-12', 'dia-12', 'tin-12'];
  const quickSubjectCards = [...QUICK_BGD_SUBJECTS].sort((a, b) => subjectOrder.indexOf(a.id) - subjectOrder.indexOf(b.id)).map(
    (s, index) => `
      <button type="button" class="home-subj-btn" data-action="home-quick-subject" data-subject-id="${esc(s.id)}" data-subject="${esc(s.subject)}" data-grade="${esc(s.grade)}" data-label="${esc(s.label)}" title="${esc(s.label)} · ${esc(s.tag)}">
        <span>${esc(s.subject)}</span>
        <span class="home-subj-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      </button>
    `,
  ).join('');

  const arrow = '<span class="home-kpi-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></span>';
  const toolCards = HOME_TOOLS.map(([action, title, desc]) => `
          <button type="button" class="home-tool-card" data-action="${action}">
            <b>${esc(title)}</b>
            <span>${esc(desc)}</span>
            <em>Mở <span aria-hidden="true">→</span></em>
          </button>`).join('');
  const guideRows = HOME_GUIDES.map((g) => `
            <li><button type="button" class="home-guide-row" data-action="open-guide" data-guide="${esc(g.id)}"><span>${esc(g.title)}</span><small>${esc(g.kind)}</small></button></li>`).join('');
  return `
    <section id="home-view" class="home-view home-hub home-portal" aria-label="Trang chủ Trợ lý Soạn đề Cá Voi Xanh">
      <div class="home-shell">
        <header class="home-welcome">
          <div class="home-welcome-text">
            <span class="home-whale-badge">${WHALE_BADGE_SVG}<span>Cá Voi Xanh · ${esc(digest.greeting || 'Chào thầy cô')}</span></span>
            <h1>Soạn đề kiểm tra cho giáo viên và nhà trường</h1>
            <p class="home-hero-lead">Soạn đề như dùng Word, lập ma trận, dùng ngân hàng câu hỏi, trộn mã đề và xuất file theo cấu trúc đề của Bộ GD&amp;ĐT.</p>
            <form id="home-search-form" class="home-search" role="search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
              <input id="home-search-input" type="search" autocomplete="off" placeholder="Tìm đề, môn học, công cụ…" aria-label="Tìm đề, môn học hoặc công cụ">
              <button type="submit" class="primary">Tìm</button>
            </form>
            <div class="home-cta-row" aria-label="Tạo đề">
              <button type="button" class="primary" data-action="new">Tạo đề mới</button>
              <button type="button" data-action="home-go-extract">Nhập ảnh hoặc PDF</button>
              <button type="button" data-action="home-school-resources">Tài liệu trường học</button>
            </div>
          </div>
          <div class="home-start">
            <p class="home-start-label">Đi tới</p>
            <section class="home-kpi-strip" aria-label="Các khu làm việc">
              <button type="button" class="home-kpi-card" data-action="library" data-kpi-card="exams" aria-label="Kho đề — Mở kho đề của tôi">
                <span class="home-kpi-head"><span class="home-kpi-label">Kho đề</span>${arrow}</span>
                <strong class="home-kpi-val" data-home-kpi="exams">${kpi.examCount}</strong>
                <span class="home-kpi-sub">đề đã lưu · mở, nhân bản hoặc khôi phục</span>
              </button>
              <button type="button" class="home-kpi-card" data-action="question-bank" data-kpi-card="bank" aria-label="Ngân hàng câu hỏi — Mở ngân hàng câu hỏi">
                <span class="home-kpi-head"><span class="home-kpi-label">Ngân hàng câu hỏi</span>${arrow}</span>
                <strong class="home-kpi-val" data-home-kpi="bank">${kpi.bankCount != null ? kpi.bankCount : '—'}</strong>
                <span class="home-kpi-sub">câu hỏi · tìm và chèn vào đề</span>
              </button>
              <button type="button" class="home-kpi-card" data-action="open-proactive-center" data-kpi-card="reminders" aria-label="Nhắc việc — Mở Trợ lý Chủ động">
                <span class="home-kpi-head"><span class="home-kpi-label">Nhắc việc</span>${arrow}</span>
                <strong class="home-kpi-val" data-home-kpi="reminders">${kpi.reminderCount}</strong>
                <span class="home-kpi-sub">việc sắp tới · rà soát và hạn nộp</span>
              </button>
            </section>
          </div>
        </header>

        <section class="home-tools-section" aria-label="Các công cụ">
          <div class="home-section-head"><div><h2>Các công cụ</h2></div></div>
          <div class="home-tool-grid">${toolCards}</div>
          <nav class="home-tools-strip" aria-label="Lối tắt công cụ">
            <button type="button" data-action="open-gdpt-presets">Ma trận CV 7991 / THPT 2025</button>
            <button type="button" data-action="home-go-lessons">SGK Kết nối tri thức</button>
            <button type="button" data-action="open-new-campaign">Chiến dịch nhiều đề</button>
            <button type="button" data-action="shortcuts-help">Phím tắt</button>
          </nav>
        </section>

        ${recentSectionHTML}

        <section class="home-bento-row" aria-label="Thư viện mẫu đề">
          <div class="home-bento-card home-subject-panel">
            <div class="home-section-head">
              <div>
                <h2>Thư viện mẫu đề</h2>
                <p>Chọn môn để xem cấu trúc đề và ma trận có sẵn</p>
              </div>
            </div>
            <div class="home-quick-subjects">${quickSubjectCards}</div><div class="home-subject-tools"><button type="button" class="tiny-btn" data-action="open-gdpt-presets">Ma trận GDPT 2018</button><button type="button" class="tiny-btn" data-action="new">Tùy chọn môn khác</button></div>
          </div>

          <div class="home-bento-card home-workshop-card">
            <span class="home-sample-eyebrow">ExaMaker / Thư viện mẫu</span>
            <div>
              <div class="home-section-head" style="margin-bottom:6px">
                <div>
                  <h2>Có một bộ đề<br>để bắt đầu ngay</h2>
                  <p>Xem đề mẫu, cấu trúc câu hỏi và ma trận trước khi tự soạn.</p>
                </div>
              </div>
            </div>
            <div class="home-workshop-actions">
              <button type="button" id="btn-seed-workshop" class="primary home-sample-link" data-seed-workshop data-action="home-seed-workshop">Khám phá đề mẫu <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12"/></svg></button>
            </div>
          </div>
        </section>

        <div class="home-main-grid">
          <section class="home-guide-panel" aria-label="Hướng dẫn sử dụng">
            <div class="home-section-head"><div><h2>Hướng dẫn sử dụng</h2><p>Cách dùng từng khu của ứng dụng.</p></div><button type="button" class="home-guide-all" data-action="open-guide">Xem tất cả →</button></div>
            <ul class="home-guide-list">${guideRows}
            </ul>
          </section>

          <section class="home-proactive-panel${proactiveEmpty ? ' is-empty' : ''}" aria-label="Trợ lý Chủ động">
            <div class="home-section-head">
              <div>
                <h2>Việc cần làm</h2>
                <p>Trợ lý Chủ động: chiến dịch nhiều đề, nhắc rà soát và hạn nộp.</p>
              </div>
              <div class="buttons">
                <button type="button" class="tiny-btn primary proactive-campaign-btn" data-action="open-new-campaign"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h10l-1.5 3L14 10H4"/><path d="M4 4v17"/></svg>Chiến dịch mới</button>
                <button type="button" class="tiny-btn primary proactive-remind-btn" data-action="open-new-reminder"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>Nhắc lịch</button>
              </div>
            </div>
            <div class="home-proactive-body" data-home-proactive-body>${proactiveHTML}</div>
          </section>
        </div>

        <section class="home-ai-panel" aria-label="Nhờ AI soạn bản nháp">

          <div class="home-section-head"><div><h2>Nhờ AI soạn nháp</h2><p>Mô tả đề cần tạo; bản nháp mở trong bàn soạn để thầy cô duyệt.</p></div></div>
          <div class="home-prompt-card" data-home-demo aria-label="Minh họa nhập yêu cầu và soạn đề">
            <div class="home-demo-shell" aria-hidden="true">
              <div class="home-demo-paper">
                <div class="home-demo-paper-head"><div><b>ĐỀ KIỂM TRA</b><small data-demo-subject></small></div></div>
                <div class="home-demo-placeholder" data-demo-placeholder>Đề trống. Nhờ trợ lý soạn giúp bạn…</div>
                <div data-demo-question hidden></div>
                <div class="home-demo-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
              </div>
            </div>
            <form id="home-prompt-form" class="home-floating-composer">
              <div class="home-demo-chat" aria-hidden="true">
                <div class="home-demo-bubble" data-demo-bubble hidden><span data-demo-prompt></span></div>
                <div class="home-demo-status"><span data-demo-status></span></div>
              </div>
              <label for="home-prompt-input" class="home-prompt-label">Nhờ AI soạn bản nháp</label>
              <div class="home-composer-input">
                <textarea id="home-prompt-input" rows="2" placeholder="Ví dụ: Soạn đề Toán lớp 5 cuối kỳ" aria-label="Mô tả đề thi cần tạo"></textarea>
                <div class="home-demo-input-overlay" aria-hidden="true"><span data-demo-input-text></span><i class="home-demo-caret"></i></div>
              </div>
              <div class="home-prompt-bar">
                <div class="home-prompt-left-actions">
                  <button type="button" class="tiny-btn" data-action="home-go-sources" title="Đính kèm tài liệu nguồn" aria-label="Đính kèm tài liệu nguồn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 13 7-7a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2m-8 14 10-10"/></svg></button>
                  <button type="button" class="tiny-btn" data-action="home-go-lessons" title="Chọn bài học SGK" aria-label="Chọn bài học SGK"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v16M12 5C8 2 4 3 2 4v15c3-1 6-1 10 2 4-3 7-3 10-2V4c-2-1-6-2-10 1Z"/></svg></button>
                </div>
                <div class="home-prompt-right-actions" id="home-prompt-voice-slot">
                  <button type="submit" id="home-prompt-submit" class="primary" aria-label="Tạo đề ngay" title="Tạo đề ngay"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button>
                </div>
              </div>
            </form>
          </div>
        </section>
      </div>
    </section>
  `;
}

export function renderTeachingToolsHTML(state) {
  const exams = [...(state?.exams || [])].sort((a,b)=>Number(b.updated||0)-Number(a.updated||0));
  const cards = exams.map((exam) => {
    const rows = Array.isArray(exam.matrix) ? exam.matrix : [];
    const previewRows = rows.slice(0,6).map((row) => {
      const targets = Array.isArray(row.targets) ? row.targets : [];
      return `<div class="teaching-matrix-preview-row"><span>${esc(row.topic||'Chủ đề')}</span>${[0,1,2,3].map(i=>`<span>${Number(targets[i]||0)||'·'}</span>`).join('')}</div>`;
    }).join('');
    const requested = rows.reduce((sum,row)=>sum+(Array.isArray(row.targets)?row.targets.reduce((a,n)=>a+(Number(n)||0),0):0),0);
    return `<button type="button" class="teaching-matrix-card" data-action="teaching-matrix-open" data-id="${esc(exam.id)}" aria-label="Mở ma trận ${esc(exam.title||'đề chưa đặt tên')}"><span class="teaching-matrix-preview"><b>MA TRẬN ĐỀ KIỂM TRA</b>${previewRows||'<span>Chưa có chủ đề trong ma trận</span>'}</span><span class="teaching-matrix-card-title">${esc(exam.matrixTitle||`Ma trận ${exam.subject||'đề'}${exam.grade?` ${exam.grade}`:''} · ${exam.title||''}`)}</span><span class="teaching-matrix-card-meta">${esc(exam.subject||'Môn học')} · Lớp ${esc(exam.grade||'—')} · ${rows.length} chủ đề · ${requested} câu</span></button>`;
  }).join('');
  return `<section class="teaching-tools-view" aria-label="Công cụ giảng dạy"><div class="teaching-tools-shell"><div class="teaching-tools-tabs" role="tablist" aria-label="Công cụ giảng dạy"><button type="button" role="tab" aria-selected="true">Soạn ma trận</button></div><header class="teaching-matrix-heading"><div><h1>Ma trận &amp; đặc tả</h1><p>Lập ma trận và bản đặc tả đề kiểm tra theo chương trình học.</p></div><button type="button" class="teaching-matrix-create" data-action="teaching-matrix-new">＋ Tạo ma trận mới</button></header><div class="teaching-matrix-grid">${cards||'<div class="teaching-matrix-empty">Chưa có đề để hiển thị ma trận. Tạo đề trước hoặc bắt đầu soạn đề mới.</div>'}</div></div></section>`;
}

export function mountTeachingToolsView() {
  ensureHomeStyles();
}

export function mountHomeView(ctx) {
  homeRefreshCtx = ctx;
  ensureHomeStyles();
  mountPromptDemo();
  const slot = document.getElementById('home-prompt-voice-slot');
  const submitBtn = document.getElementById('home-prompt-submit');
  const input = document.getElementById('home-prompt-input');
  if (slot && input) {
    mountVoiceButton(slot, {
      targetInput: input,
      insertBefore: submitBtn,
      lang: 'vi-VN',
      onNotify: (msg) => ctx.toast?.(msg),
    });
  }
  if (input && !input.dataset?.ctrlEnterBound) {
    if (input.dataset) input.dataset.ctrlEnterBound = '1';
    input.addEventListener?.('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        const form = input.form || document.getElementById('home-prompt-form');
        if (typeof form?.requestSubmit === 'function') form.requestSubmit();
        else form?.dispatchEvent?.(new Event('submit', {bubbles: true, cancelable: true}));
      }
    });
  }
  if (typeof document !== 'undefined') {
    const dlg = document.getElementById('dialog');
    if (dlg && !dlg.dataset?.homeKpiRefreshBound) {
      if (dlg.dataset) dlg.dataset.homeKpiRefreshBound = '1';
      dlg.addEventListener('close', () => {
        if (!document.getElementById('home-view')?.isConnected) return;
        const active = homeRefreshCtx || ctx;
        const hdrs = active?.workspaceHeaders?.() || {};
        void Promise.all([
          refreshProactiveUI(active),
          fetchWorkshopSeedStatus(hdrs),
          fetchHomeRoomsList(hdrs),
        ]).then(([, st, rms]) => {
          updateHomeKpiDom(active?.getState?.(), getCachedProactiveDigest(), st, rms);
        });
      });
    }
  }
  const headers = ctx?.workspaceHeaders?.() || {};
  void refreshProactiveUI(ctx);
  void Promise.all([fetchWorkshopSeedStatus(headers), fetchHomeRoomsList(headers)]).then(([st, rms]) => {
    updateHomeKpiDom(ctx?.getState?.(), getCachedProactiveDigest(), st, rms);
  });
}

function mountPromptDemo() {
  homeDemoCleanup();
  const root=document.querySelector('[data-home-demo]');
  if(!root)return;
  const input=root.querySelector('#home-prompt-input'),form=input.form,overlay=root.querySelector('.home-demo-input-overlay'),typed=root.querySelector('[data-demo-input-text]'),bubble=root.querySelector('[data-demo-bubble]'),prompt=root.querySelector('[data-demo-prompt]'),status=root.querySelector('[data-demo-status]'),questions=root.querySelector('[data-demo-question]'),placeholder=root.querySelector('[data-demo-placeholder]');
  const examples=[
    {subject:'Toán 12',prompt:'Tạo đề kiểm tra Toán 12 về hàm số, gồm câu trắc nghiệm và tự luận.',questions:[{text:'Cho hàm số $y=\\dfrac{2x+1}{x-3}$. Đường tiệm cận ngang của đồ thị hàm số là',options:['$y=2$','$x=3$','$y=3$','$x=2$']},{text:'Giá trị của $\\int_0^1 (2x+1)\\,dx$ bằng',options:['1','2','3','4']}]},
    {subject:'Sinh học 10',prompt:'Soạn câu hỏi Sinh học 10 về vận chuyển các chất qua màng, có bốn lựa chọn.',questions:[{text:'Nước di chuyển qua màng bán thấm theo chiều nào?',options:['Từ nơi loãng sang nơi đậm đặc','Từ nơi đậm đặc sang nơi loãng','Chỉ di chuyển khi có ATP','Không di chuyển qua màng']},{text:'Hình thức vận chuyển nào cần năng lượng của tế bào?',options:['Khuếch tán đơn giản','Thẩm thấu','Vận chuyển chủ động','Khuếch tán qua kênh']}]},
    {subject:'Địa lí 10',prompt:'Tạo câu hỏi Địa lí 10 về địa hình và khí hậu, kèm các phương án trả lời.',questions:[{text:'Sườn đón gió thường có đặc điểm nào sau đây?',options:['Mưa nhiều hơn sườn khuất gió','Khô hạn quanh năm','Nhiệt độ luôn cao hơn','Không chịu ảnh hưởng của gió']},{text:'Trong tầng đối lưu, nhiệt độ không khí nhìn chung thay đổi thế nào theo độ cao?',options:['Giảm khi độ cao tăng','Tăng khi độ cao tăng','Luôn không đổi','Chỉ phụ thuộc kinh độ']}]},
  ];
  let frame=0,stopped=false,visible=true,index=0,phase='typing',elapsed=0,last=0,characters=-1;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const render=example=>{root.querySelector('[data-demo-subject]').textContent='Môn: '+example.subject;questions.innerHTML=example.questions.map((q,i)=>`<div class="home-demo-question" data-demo-question-index="${i}"><b>Câu ${i+1}.</b> ${richTextHTML(q.text.normalize('NFC'))}<div class="home-demo-options">${q.options.map((text,k)=>`<span><b>${'ABCD'[k]}.</b> ${richTextHTML(text.normalize('NFC'))}</span>`).join('')}</div>`).join('');};
  const begin=()=>{const example=examples[index%examples.length];phase='typing';elapsed=0;characters=-1;root.dataset.demoPhase=phase;root.dataset.demoCycle=String(index);root.classList.remove('demo-fading');typed.textContent='';prompt.textContent='';status.textContent='';bubble.hidden=true;placeholder.hidden=false;questions.hidden=true;render(example);questions.querySelectorAll('.home-demo-question').forEach(n=>n.classList.remove('is-revealed'));};
  const stop=()=>{if(stopped)return;stopped=true;cancelAnimationFrame(frame);observer?.disconnect();root.dataset.demoPhase='paused';root.classList.remove('demo-fading');overlay.hidden=true;input.placeholder='Nhắn cho trợ lý…';bubble.hidden=true;status.textContent='';};
  form.addEventListener('click',stop,{capture:true});input.addEventListener('focus',stop);input.addEventListener('input',stop);
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;}):null;observer?.observe(root);
  const cleanup=()=>{stopped=true;cancelAnimationFrame(frame);observer?.disconnect();form.removeEventListener('click',stop,true);input.removeEventListener('focus',stop);input.removeEventListener('input',stop);};homeDemoCleanup=cleanup;
  const transition=next=>{phase=next;elapsed=0;root.dataset.demoPhase=next;};
  const tick=time=>{if(!root.isConnected){cleanup();return;}if(stopped)return;const delta=last?Math.min(time-last,64):0;last=time;if(!document.hidden&&visible){elapsed+=delta;const example=examples[index%examples.length];
    if(phase==='typing'){const count=Math.min(example.prompt.length,Math.floor(elapsed/27));if(count!==characters){characters=count;typed.textContent=example.prompt.slice(0,count);}if(count===example.prompt.length&&elapsed>example.prompt.length*27+420)transition('sending');}
    else if(phase==='sending'){if(elapsed>260){prompt.textContent=example.prompt;bubble.hidden=false;typed.textContent='';status.textContent='Đang soạn câu hỏi…';transition('generating');}}
    else if(phase==='generating'){placeholder.hidden=true;questions.hidden=false;questions.querySelectorAll('.home-demo-question').forEach((n,i)=>{if(elapsed>200+i*700)n.classList.add('is-revealed');});if(elapsed>1800){status.textContent='✓ Bản xem trước đã sẵn sàng. Bạn có thể chỉnh tiếp.';transition('complete');}}
    else if(phase==='complete'&&elapsed>3600){root.classList.add('demo-fading');transition('resetting');}
    else if(phase==='resetting'&&elapsed>450){index++;begin();}
  }frame=requestAnimationFrame(tick);};
  input.placeholder='';begin();
  if(motion.matches){root.dataset.demoPhase='static';typed.textContent=examples[0].prompt;placeholder.hidden=true;questions.hidden=false;questions.querySelectorAll('.home-demo-question').forEach(n=>n.classList.add('is-revealed'));status.textContent='Bản xem trước';}
  else frame=requestAnimationFrame(tick);
}

export async function refreshProactiveUI(ctx) {
  const digest = await fetchProactiveDigest(ctx?.workspaceHeaders?.() || {});
  if (typeof document === 'undefined') return digest;
  const body = document.querySelector('[data-home-proactive-body]') || document.getElementById('home-proactive-body');
  if (body) {
    const active = document.activeElement;
    const focusedAction = active && body.contains?.(active) ? active.dataset?.action : '';
    const focusedId = active && body.contains?.(active) ? active.dataset?.id : '';
    body.innerHTML = renderProactiveCardsHTML(digest, ctx?.getState?.());
    const panel = body.closest?.('.home-proactive-panel');
    if (panel) panel.classList.toggle('is-empty', Boolean(body.querySelector?.('.home-proactive-empty-note')));
    if (focusedAction) {
      const target = [...body.querySelectorAll?.('[data-action]') || []].find(
        (el) => el.dataset?.action === focusedAction && (!focusedId || el.dataset?.id === focusedId),
      );
      if (typeof target?.focus === 'function') target.focus();
    }
  }
  const bell = document.querySelector('[data-action="open-proactive-center"]');
  if (bell) {
    let badge = bell.querySelector('.proactive-bell-badge');
    const count = Number(digest.badgeCount || 0);
    bell.setAttribute(
      'aria-label',
      count > 0 ? `Thông báo Trợ lý Chủ động (${count} mục cần chú ý)` : 'Thông báo Trợ lý Chủ động',
    );
    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'proactive-bell-badge';
        badge.setAttribute('aria-hidden', 'true');
        bell.appendChild(badge);
      }
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = false;
    } else if (badge) {
      badge.hidden = true;
    }
  }
  updateHomeKpiDom(ctx?.getState?.(), digest, cachedSeedStatus);
  return digest;
}

export async function openProactiveCenterModal(ctx) {
  ensureHomeStyles();
  const digest = await refreshProactiveUI(ctx);
  ctx.modal(
    'Trợ lý Chủ động · Lịch & Tiến độ',
    `<div style="display:flex;flex-direction:column;gap:12px">
      <div class="proactive-center-head">
        <p class="hint" style="margin:0">${esc(digest.greeting)} · ${digest.badgeCount} mục cần chú ý</p>
        <div class="buttons">
          <button type="button" class="tiny-btn primary proactive-campaign-btn" data-action="open-new-campaign"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h10l-1.5 3L14 10H4"/><path d="M4 4v17"/></svg>Chiến dịch mới</button>
          <button type="button" class="tiny-btn primary proactive-remind-btn" data-action="open-new-reminder"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>Nhắc lịch</button>
        </div>
      </div>
      ${renderProactiveCardsHTML(digest, ctx?.getState?.())}
    </div>`,
    'Chiến dịch nhiều đề, nhắc rà soát đề hôm sau và hạn nộp sắp tới',
  );
}

function openNewCampaignModal(ctx) {
  const cur = ctx.exam?.() || {};
  const returnProactive =
    typeof document !== 'undefined' &&
    Boolean(document.getElementById('dialog')?.open && document.querySelector('#dialog .proactive-center-head'));
  ctx.modal(
    'Tạo chiến dịch soạn nhiều đề',
    `<form id="new-campaign-form" data-return-proactive="${returnProactive ? '1' : '0'}" style="display:flex;flex-direction:column;gap:10px">
      <label>Tên chiến dịch<input name="title" required maxlength="200" placeholder="Ví dụ: Bộ 10 đề ôn tập Toán 9"></label>
      <div class="grid3">
        <label>Môn học<input name="subject" maxlength="80" value="${esc(cur.subject || 'Toán')}"></label>
        <label>Lớp<input name="grade" maxlength="40" value="${esc(cur.grade || '9')}"></label>
        <label>Số đề mục tiêu<input name="targetCount" type="number" min="1" max="200" value="10" required></label>
      </div>
      <label>Hạn hoàn thành (tùy chọn)<input name="dueAtLocal" type="datetime-local"></label>
      <label>Ghi chú (tùy chọn)<textarea name="note" rows="2" maxlength="1000" placeholder="Ví dụ: Bám sát cấu trúc đề Sở GD&ĐT"></textarea></label>
      <div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="submit" class="primary">Tạo chiến dịch</button></div>
    </form>`,
  );
}

export function openNewReminderModal(ctx) {
  const cur = ctx.exam?.() || {};
  const returnProactive =
    typeof document !== 'undefined' &&
    Boolean(document.getElementById('dialog')?.open && document.querySelector('#dialog .proactive-center-head'));
  const stateExams = Array.isArray(ctx?.getState?.()?.exams) ? ctx.getState().exams : [];
  const examsList = stateExams.length ? stateExams : cur?.id ? [cur] : [];
  const examOptions = examsList
    .filter((ex) => ex && ex.id)
    .map(
      (ex) =>
        `<option value="${esc(ex.id)}" ${ex.id === cur.id ? 'selected' : ''}>${esc(ex.title || 'Đề chưa đặt tên')}</option>`,
    )
    .join('');
  const nowMs = Date.now();
  const minRemindAt = formatLocalDateTimeInput(nowMs);
  const defaultRemindAt = formatLocalDateTimeInput(nowMs + 24 * 3600 * 1000);
  ctx.modal(
    'Tạo nhắc lịch giáo viên',
    `<form id="new-reminder-form" data-return-proactive="${returnProactive ? '1' : '0'}" style="display:flex;flex-direction:column;gap:10px">
      <label>Nội dung nhắc<input name="title" required maxlength="240" placeholder="Ví dụ: Rà lại đáp án đề Toán 11 trước khi in"></label>
      <div class="grid2">
        <label>Loại nhắc<select name="kind"><option value="review">Rà soát đề</option><option value="deadline">Hạn nộp / in đề</option><option value="grading">Chấm bài</option><option value="general">Khác</option></select></label>
        <label>Thời điểm nhắc<input name="remindAtLocal" type="datetime-local" min="${esc(minRemindAt)}" value="${esc(defaultRemindAt)}"></label>
      </div>
      <p class="alert" data-reminder-warning role="alert" hidden></p>
      <label>Gắn với đề thi (tùy chọn)<select name="targetId"><option value="">— Không gắn đề cụ thể —</option>${examOptions}</select></label>
      <input type="hidden" name="targetType" value="exam">
      <div class="modal-foot"><button type="button" data-action="close">Hủy</button><button type="submit" class="primary">Lưu nhắc lịch</button></div>
    </form>`,
  );
  if (typeof document !== 'undefined') {
    const form = document.getElementById('new-reminder-form');
    const remindInput = form?.querySelector?.('input[name="remindAtLocal"]');
    const warnEl = form?.querySelector?.('[data-reminder-warning]');
    const syncReminderValidity = () => {
      if (!remindInput) return true;
      const raw = String(remindInput.value || '').trim();
      if (!raw) {
        remindInput.setCustomValidity?.('');
        if (warnEl) {
          warnEl.textContent = '';
          warnEl.hidden = true;
        }
        return true;
      }
      const ts = new Date(raw).getTime();
      if (!Number.isFinite(ts) || ts <= Date.now()) {
        const msg = 'Thời điểm nhắc phải ở tương lai, không thể chọn ngày trong quá khứ.';
        remindInput.setCustomValidity?.(msg);
        if (warnEl) {
          warnEl.textContent = msg;
          warnEl.hidden = false;
        }
        return false;
      }
      remindInput.setCustomValidity?.('');
      if (warnEl) {
        warnEl.textContent = '';
        warnEl.hidden = true;
      }
      return true;
    };
    remindInput?.addEventListener?.('input', syncReminderValidity);
    remindInput?.addEventListener?.('change', syncReminderValidity);
    form?.addEventListener?.(
      'invalid',
      (ev) => {
        if (ev.target === remindInput) {
          syncReminderValidity();
          const msg =
            remindInput.validationMessage || 'Thời điểm nhắc phải ở tương lai, không thể chọn ngày trong quá khứ.';
          if (warnEl) {
            warnEl.textContent = msg;
            warnEl.hidden = false;
          }
          ctx?.toast?.(msg);
        } else if (ev.target?.name === 'title') {
          ctx?.toast?.('Nhập nội dung nhắc lịch.');
        }
      },
      true,
    );
  }
}

async function patchCampaignAction(cid, payload, successMessage, ctx) {
  if (!cid) return;
  let res;
  try {
    res = await fetch(`/api/campaigns/${encodeURIComponent(cid)}`, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json', ...(ctx?.workspaceHeaders?.() || {})},
      body: JSON.stringify(payload),
    });
  } catch {
    ctx?.toast?.('Không thể kết nối máy chủ để cập nhật chiến dịch. Thầy cô vui lòng thử lại.');
    return;
  }
  if (!res || !res.ok) {
    let detailMsg = '';
    try {
      const errData = await res.json();
      detailMsg = errData?.detail || errData?.error || '';
    } catch {}
    ctx?.toast?.(
      detailMsg
        ? `Không thể cập nhật chiến dịch: ${detailMsg}`
        : 'Không thể cập nhật chiến dịch. Vui lòng thử lại.',
    );
    return;
  }
  await refreshProactiveUI(ctx);
  if (typeof document !== 'undefined' && document.getElementById('dialog')?.open) {
    await openProactiveCenterModal(ctx);
  }
  ctx?.toast?.(successMessage);
}

async function patchReminderAction(rid, payload, successMessage, ctx) {
  if (!rid) return;
  let res;
  try {
    res = await fetch(`/api/reminders/${encodeURIComponent(rid)}`, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json', ...(ctx?.workspaceHeaders?.() || {})},
      body: JSON.stringify(payload),
    });
  } catch {
    ctx?.toast?.('Không thể kết nối máy chủ để cập nhật nhắc lịch. Thầy cô vui lòng thử lại.');
    return;
  }
  if (!res || !res.ok) {
    let detailMsg = '';
    try {
      const errData = await res.json();
      detailMsg = errData?.detail || errData?.error || '';
    } catch {}
    ctx?.toast?.(
      detailMsg
        ? `Không thể cập nhật nhắc lịch: ${detailMsg} (mã ${res.status})`
        : `Không thể cập nhật nhắc lịch (mã ${res?.status || 'mạng'}). Vui lòng thử lại.`,
    );
    return;
  }
  await refreshProactiveUI(ctx);
  if (typeof document !== 'undefined' && document.getElementById('dialog')?.open) {
    await openProactiveCenterModal(ctx);
  }
  ctx?.toast?.(successMessage);
}

export async function handleHomeAction(action, node, ctx) {
  if (action === 'open-guide') {
    ctx.modal('Hướng dẫn sử dụng', renderGuideHTML(node?.dataset?.guide || ''));
    return true;
  }
  if (action === 'open-proactive-center') {
    await openProactiveCenterModal(ctx);
    return true;
  }
  if (action === 'open-new-campaign') {
    openNewCampaignModal(ctx);
    return true;
  }
  if (action === 'open-new-reminder') {
    openNewReminderModal(ctx);
    return true;
  }
  if (action === 'home-quick-subject') {
    const subjectId = node.dataset.subjectId || '';
    const subject = node.dataset.subject || 'Toán';
    const grade = node.dataset.grade || '12';
    const label = node.dataset.label || `${subject} ${grade}`;
    const st = ctx.getState?.();
    let sampleMod = null;
    try {
      sampleMod = await import('./assets/workshop-samples.js');
    } catch {
      sampleMod = null;
    }
    let matched = null;
    if (sampleMod) {
      if (typeof sampleMod.buildWorkshopExam === 'function') {
        const bySub =
          typeof sampleMod.findWorkshopTemplatesBySubject === 'function'
            ? sampleMod.findWorkshopTemplatesBySubject(subject)
            : [];
        const tpl =
          (Array.isArray(bySub) && bySub.find((t) => String(t.grade || '') === String(grade))) ||
          (Array.isArray(bySub) && bySub[0]) ||
          (typeof sampleMod.getWorkshopTemplateById === 'function' ? sampleMod.getWorkshopTemplateById(subjectId) : null);
        if (tpl) {
          matched = sampleMod.buildWorkshopExam(tpl, st?.prefs || [], st?.teacherProfile || null);
        }
      }
      if (!matched) {
        const finder =
          sampleMod.getWorkshopSample ||
          sampleMod.getWorkshopSampleById ||
          sampleMod.buildWorkshopSample;
        if (typeof finder === 'function') {
          matched = finder(subjectId || subject, grade);
        }
      }
    }
    if (matched && st && Array.isArray(st.exams)) {
      const built = typeof matched === 'function' ? matched(st.prefs || []) : clone(matched);
      built.id = uid();
      built.updated = Date.now();
      built.revision = built.revision || 1;
      built.history = Array.isArray(built.history) ? built.history : [];
      built.undo = Array.isArray(built.undo) ? built.undo : [];
      built.redo = Array.isArray(built.redo) ? built.redo : [];
      built.docs = Array.isArray(built.docs) ? built.docs : [];
      built.data = Array.isArray(built.data) ? built.data : [];
      built.appliedPrefs = Array.isArray(built.appliedPrefs) ? built.appliedPrefs : [];
      built.chat = Array.isArray(built.chat) ? built.chat : [];
      built.quote = built.quote || {text: '', chosen: null, versions: []};
      built.questions = (built.questions || []).map((q) => {
        const nextQ = {v: 1, options: [], explanation: '', ...q, id: uid()};
        check(built, nextQ);
        return nextQ;
      });
      st.exams.push(built);
      ctx.openExamInWorkspace?.(built.id);
      ctx.toast?.(`Đã tạo đề mẫu ${label}.`);
      return true;
    }
    const created = ctx.createBlankExamForHome?.({
      subject,
      grade,
      title: `Đề kiểm tra ${label} (GDPT 2018)`,
    });
    if (created?.id) {
      ctx.openExamInWorkspace?.(created.id);
      ctx.toast?.(`Đã mở đề ${label} trên Bàn soạn.`);
    }
    return true;
  }
  if (action === 'home-seed-workshop') {
    const btn = node instanceof HTMLElement ? node : document.getElementById('btn-seed-workshop');
    if (btn) {
      btn.disabled = true;
      btn.dataset.origLabel = btn.textContent || 'Mở bộ đề mẫu các môn';
      btn.textContent = 'Đang mở bộ đề mẫu…';
    }
    try {
      await ctx.persist?.().catch(() => {});
      const res = await fetch('/api/workshop/seed-demo', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...(ctx.workspaceHeaders?.() || {})},
      });
      if (!res.ok) {
        let errMsg = '';
        try {
          const errJson = await res.json();
          errMsg = errJson?.detail || errJson?.error || '';
        } catch {}
        throw new Error(errMsg || 'Chưa mở được bộ đề mẫu các môn. Vui lòng thử lại.');
      }
      const data = await res.json().catch(() => ({ok: true}));
      cachedSeedStatus = data;
      const s = data?.seeded || {};
      const parts = [
        s.exams ? `${s.exams} đề thi` : '',
        s.question_bank ? `${s.question_bank} câu ngân hàng` : '',
      ].filter(Boolean);
      ctx.toast?.(
        data?.already_present
          ? `Bộ đề mẫu các môn đã có sẵn${parts.length ? ` (${parts.join(', ')})` : ''}.`
          : `Đã mở bộ đề mẫu các môn thành công${parts.length ? `: ${parts.join(', ')}` : ''}!`,
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mach:workshop-seeded', {detail: data}));
      }
      void refreshProactiveUI(ctx);
      void Promise.all([
        fetchWorkshopSeedStatus(ctx.workspaceHeaders?.() || {}),
        fetchHomeRoomsList(ctx.workspaceHeaders?.() || {}),
      ]).then(([st, rms]) => {
        updateHomeKpiDom(ctx.getState?.(), getCachedProactiveDigest(), st, rms);
      });
    } catch (err) {
      ctx.toast?.(err?.message || 'Chưa mở được bộ đề mẫu các môn.');
    } finally {
      if (btn?.isConnected) {
        btn.disabled = false;
        btn.textContent = btn.dataset.origLabel || 'Mở bộ đề mẫu các môn';
      }
    }
    return true;
  }
  if (action === 'home-pick-chip') {
    const input = document.getElementById('home-prompt-input');
    if (input) {
      input.value = node.dataset.prompt || '';
      input.dispatchEvent(new Event('input', {bubbles: true}));
      input.focus();
    }
    return true;
  }
  if (action === 'home-open-exam') {
    const examId = node.dataset.id;
    if (examId && ctx.openExamInWorkspace) {
      const exams = ctx.getState?.()?.exams;
      if (Array.isArray(exams) && !exams.some((x) => x && x.id === examId)) {
        ctx.toast?.('Đề gắn kèm không còn trong kho đề hiện tại.');
        return true;
      }
      ctx.openExamInWorkspace(examId);
    }
    return true;
  }
  if (action === 'home-school-resources') {
    openSchoolResources(ctx);
    return true;
  }
  if (action === 'home-school-matrix-preset') {
    const id = node.dataset.id;
    if (!Object.hasOwn(SCHOOL_MATRIX_PRESETS, id)) return true;
    const {title, rows} = SCHOOL_MATRIX_PRESETS[id];
    const exam = ctx.createBlankExamForHome({subject: 'Toán', grade: '9', title});
    ctx.change('Dùng cơ cấu ' + title, (draft) => {
      draft.matrix = clone(rows);
      draft.matrixConfirmed = false;
      draft.minutes = 120;
    }, {renderPage: false});
    await ctx.persist();
    ctx.openExamInWorkspace(exam.id);
    await ctx.act('matrix');
    return true;
  }
  if (action === 'home-school-import' || action === 'home-school-matrix') {
    ctx.createBlankExamForHome?.();
    ctx.setViewMode?.('workspace');
    await ctx.act?.(action === 'home-school-matrix' ? 'open-matrix-file' : 'import-doc');
    return true;
  }
  if (action === 'home-go-extract') {
    if (!ctx?.exam?.()) {
      ctx?.createBlankExamForHome?.({subject: 'Toán', grade: '10', title: 'Đề mới (Rút trích PDF / OCR)'});
    }
    ctx.setViewMode?.('workspace');
    await ctx.act?.('extract');
    return true;
  }
  if (action === 'home-go-sources') {
    if (!ctx?.exam?.()) {
      ctx?.createBlankExamForHome?.({subject: 'Toán', grade: '10', title: 'Đề mới (Tài liệu nguồn)'});
    }
    ctx.setViewMode?.('workspace');
    await ctx.act?.('assistant-sources');
    return true;
  }
  if (action === 'home-go-lessons') {
    if (node instanceof HTMLElement && node.isConnected) node.focus?.();
    const {openLessonPicker} = await import('./lesson-picker.js');
    await openLessonPicker(ctx);
    return true;
  }
  if (action === 'home-open-campaign') {
    const cid = node?.dataset?.id || '';
    const headers = ctx.workspaceHeaders?.() || {};
    const digest = await fetchProactiveDigest(headers);
    let campaign = digest.activeCampaigns?.find((item) => item.id === cid) || null;
    if (!campaign && cid) {
      try {
        const res = await fetch('/api/campaigns', {headers});
        if (!res.ok) throw new Error(String(res.status));
        const {campaigns} = await res.json();
        campaign = campaigns.find((item) => item.id === cid);
      } catch {
        ctx.toast?.('Không tải được danh sách chiến dịch. Vui lòng thử lại.');
        return true;
      }
    }
    if (campaign) {
      ensureHomeStyles();
      ctx.modal('Chi tiết chiến dịch', renderProactiveCardsHTML({activeCampaigns: [campaign]}, ctx.getState?.()));
    } else {
      ctx.toast?.('Không tìm thấy chiến dịch tương ứng. Vui lòng mở Trung tâm Trợ lý Chủ động để làm mới.');
    }
    return true;
  }
  if (action === 'home-continue-campaign') {
    const cid = node.dataset.id;
    const cTitle = node.dataset.title || 'Chiến dịch ôn tập';
    const subject = node.dataset.subject || 'Toán';
    const grade = node.dataset.grade || '10';
    const ordinal = Number(node.dataset.ordinal || 1);
    const examTitle = `${cTitle} · Đề số ${ordinal}`;
    const createdExam = ctx.createBlankExamForHome?.({subject, grade, title: examTitle});
    if (createdExam && cid) {
      try {
        await fetch(`/api/campaigns/${encodeURIComponent(cid)}/link-exam`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', ...(ctx.workspaceHeaders?.() || {})},
          body: JSON.stringify({examId: createdExam.id}),
        });
      } catch {}
    }
    const prompt = `Soạn đề số ${ordinal} cho chiến dịch "${cTitle}" môn ${subject} lớp ${grade}, bám sát chuẩn GDPT 2018.`;
    const detail = {prompt, examId: createdExam?.id || null, campaignId: cid || null, subject, grade};
    ctx.onAutoCreateExam?.(detail);
    void refreshProactiveUI(ctx);
    return true;
  }
  if (action === 'proactive-complete-campaign') {
    await patchCampaignAction(
      node.dataset.id,
      {status: 'completed'},
      'Đã đánh dấu hoàn thành chiến dịch.',
      ctx,
    );
    return true;
  }
  if (action === 'proactive-archive-campaign') {
    await patchCampaignAction(
      node.dataset.id,
      {status: 'archived'},
      'Đã lưu trữ chiến dịch.',
      ctx,
    );
    return true;
  }
  if (action === 'proactive-done-reminder') {
    await patchReminderAction(
      node.dataset.id,
      {done: true},
      'Đã đánh dấu hoàn thành nhắc lịch.',
      ctx,
    );
    return true;
  }
  if (action === 'proactive-snooze-reminder') {
    const hours = Number(node.dataset.hours || 4);
    await patchReminderAction(
      node.dataset.id,
      {snoozeHours: hours},
      `Đã hoãn nhắc lịch thêm ${hours} giờ.`,
      ctx,
    );
    return true;
  }
  return false;
}

async function finishProactiveFormSubmit(form, ctx, toastMsg) {
  if (form?.dataset?.returnProactive === '1') {
    await openProactiveCenterModal(ctx);
  } else {
    document.getElementById('dialog')?.close();
    await refreshProactiveUI(ctx);
  }
  ctx.toast?.(toastMsg);
}

export async function handleHomeSubmit(form, ctx) {
  if (form.id === 'home-search-form') {
    const query = String(form.querySelector('#home-search-input')?.value || '').trim();
    const palette = await import('./assets/command-palette.js');
    palette.openCommandPalette();
    const input = document.getElementById('mach-command-palette-input');
    if (input && query) {
      input.value = query;
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }
    return true;
  }
  if (form.id === 'home-prompt-form') {
    const input = form.querySelector('#home-prompt-input');
    const prompt = String(input?.value || '').trim();
    if (!prompt) {
      ctx.toast?.('Hãy nhập mô tả đề thi hoặc chọn một gợi ý nhanh.');
      input?.focus();
      return true;
    }
    const intent = parsePromptIntent(prompt);
    const createdExam = ctx.createBlankExamForHome?.({
      subject: intent.subject,
      grade: intent.grade,
      title: intent.campaignTarget > 0 ? `${intent.title} · Đề số 1` : intent.title,
    });
    let campaignId = null;
    if (intent.campaignTarget >= 2) {
      try {
        const res = await fetch('/api/campaigns', {
          method: 'POST',
          headers: {'Content-Type': 'application/json', ...(ctx.workspaceHeaders?.() || {})},
          body: JSON.stringify({
            title: intent.title,
            subject: intent.subject,
            grade: intent.grade,
            targetCount: intent.campaignTarget,
            examIds: createdExam ? [createdExam.id] : [],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          campaignId = data?.campaign?.id || null;
        }
      } catch {}
    }
    const detail = {prompt, examId: createdExam?.id || null, campaignId, subject: intent.subject, grade: intent.grade};
    ctx.onAutoCreateExam?.(detail);
    void refreshProactiveUI(ctx);
    return true;
  }

  if (form.id === 'new-campaign-form') {
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    if (!title) throw Error('Nhập tên chiến dịch.');
    const dueStr = String(fd.get('dueAtLocal') || '').trim();
    const dueAt = dueStr ? new Date(dueStr).getTime() : null;
    if (dueStr && !Number.isFinite(dueAt)) throw Error('Thời điểm hạn hoàn thành chưa hợp lệ.');
    let res;
    try {
      res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...(ctx.workspaceHeaders?.() || {})},
        body: JSON.stringify({
          title,
          subject: String(fd.get('subject') || '').trim(),
          grade: String(fd.get('grade') || '').trim(),
          targetCount: Math.max(1, Number(fd.get('targetCount') || 5)),
          dueAt: Number.isFinite(dueAt) ? dueAt : null,
          note: String(fd.get('note') || '').trim(),
        }),
      });
    } catch {
      throw Error('Không thể kết nối máy chủ để tạo chiến dịch mới. Vui lòng thử lại.');
    }
    if (!res.ok) {
      let detailMsg = '';
      try {
        const errData = await res.json();
        detailMsg = errData?.detail || errData?.error || '';
      } catch {}
      throw Error(detailMsg ? `Chưa tạo được chiến dịch: ${detailMsg}` : 'Chưa tạo được chiến dịch mới. Vui lòng thử lại.');
    }
    await finishProactiveFormSubmit(form, ctx, 'Đã tạo chiến dịch soạn đề mới.');
    return true;
  }

  if (form.id === 'new-reminder-form') {
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    if (!title) throw Error('Nhập nội dung nhắc lịch.');
    const remindStr = String(fd.get('remindAtLocal') || '').trim();
    const remindAt = remindStr ? new Date(remindStr).getTime() : Date.now() + 24 * 3600 * 1000;
    if (remindStr && !Number.isFinite(remindAt)) throw Error('Thời điểm nhắc chưa hợp lệ.');
    if (remindStr && remindAt <= Date.now()) {
      throw Error('Thời điểm nhắc phải ở tương lai, không thể chọn ngày trong quá khứ.');
    }
    const targetId = String(fd.get('targetId') || '').trim();
    const targetType = targetId ? String(fd.get('targetType') || 'exam').trim() || 'exam' : '';
    let res;
    try {
      res = await fetch('/api/reminders', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', ...(ctx.workspaceHeaders?.() || {})},
        body: JSON.stringify({
          title,
          kind: String(fd.get('kind') || 'general'),
          targetType,
          targetId,
          remindAt: Number.isFinite(remindAt) ? remindAt : null,
        }),
      });
    } catch {
      throw Error('Không thể kết nối máy chủ để lưu nhắc lịch. Vui lòng thử lại.');
    }
    if (!res.ok) {
      let detailMsg = '';
      try {
        const errData = await res.json();
        detailMsg = errData?.detail || errData?.error || '';
      } catch {}
      throw Error(detailMsg ? `Chưa lưu được nhắc lịch: ${detailMsg}` : 'Chưa lưu được nhắc lịch. Vui lòng thử lại.');
    }
    await finishProactiveFormSubmit(form, ctx, 'Đã lưu nhắc lịch giáo viên.');
    return true;
  }

  return false;
}

/* Khung trò chuyện với trợ lý ngay trên màn Ma trận. Dùng chung đường /api/assistant/chat
   của bàn soạn (streamAssistantChat), gửi kèm nội dung ma trận đang mở làm ngữ cảnh.
   Lịch sử chỉ giữ trong phiên, không ghi vào đề. */
import { esc } from '../core.js';
import { streamAssistantChat } from '../workbench.js';

const threads = new Map();
let consentGiven = false;
let busy = false;
let ctxRef = null;

const LEVELS = ['Biết', 'Hiểu', 'Vận dụng', 'Vận dụng cao'];
const TYPES = { mcq: 'Trắc nghiệm', truefalse: 'Đúng/Sai', short: 'Trả lời ngắn', essay: 'Tự luận' };

export function matrixContextText(m) {
  if (!m) return '';
  const head = `Ma trận: ${m.title || 'Chưa đặt tên'} · ${m.subject || ''} lớp ${m.grade || ''} · ${m.term || ''} · ${m.minutes || ''} phút`;
  const rows = (m.rows || []).slice(0, 80).map(r => {
    const counts = (r.targets || []).map((n, i) => Number(n) ? `${LEVELS[i] || 'Mức ' + (i + 1)} ${n}` : '').filter(Boolean).join(', ') || 'chưa có câu';
    return `${r.chapter || ''} | ${r.topic || ''} | ${TYPES[r.type] || r.type || ''} | ${counts} | ${r.points ?? ''} điểm/câu`;
  });
  return [head, 'Chương | Nội dung | Dạng | Số câu theo mức | Điểm', ...rows].join('\n').slice(0, 12000);
}

function threadKey(m) { return m?.id || 'chung'; }

function messagesHTML(list) {
  if (!list.length) return '<p class="tm-assistant-empty">Hỏi về ma trận đang mở, ví dụ: "Tỉ lệ Biết/Hiểu/Vận dụng đã hợp lý chưa?" hoặc "Gợi ý nội dung cho chương II".</p>';
  return list.map(msg => `<div class="tm-assistant-msg is-${msg.role}"><p>${esc(msg.text).replace(/\n/g, '<br>')}</p></div>`).join('');
}

export function refreshMatrixAssistant() { paint(); }
function paint() {
  const panel = document.querySelector('[data-tm-assistant]');
  if (!panel || !ctxRef) return;
  const m = ctxRef.getMatrix();
  panel.querySelector('[data-tm-assistant-title]').textContent = m ? `Đang xem: ${m.title || 'Ma trận chưa đặt tên'}` : 'Chưa mở ma trận nào';
  const body = panel.querySelector('[data-tm-assistant-body]');
  body.innerHTML = messagesHTML(threads.get(threadKey(m)) || []) + (busy ? '<div class="tm-assistant-msg is-assistant is-busy"><p>Đang trả lời…</p></div>' : '');
  body.scrollTop = body.scrollHeight;
  panel.querySelector('[data-tm-assistant-send]').disabled = busy;
}

export function closeMatrixAssistant() {
  document.querySelector('[data-tm-assistant]')?.remove();
  document.documentElement.classList.remove('tm-assistant-open');
}

export function isMatrixAssistantOpen() { return Boolean(document.querySelector('[data-tm-assistant]')); }

export function openMatrixAssistant(ctx) {
  ctxRef = ctx;
  if (isMatrixAssistantOpen()) { closeMatrixAssistant(); return; }
  const panel = document.createElement('aside');
  panel.className = 'tm-assistant';
  panel.dataset.tmAssistant = '';
  panel.setAttribute('aria-label', 'Trợ lý AI cho ma trận');
  panel.innerHTML = `<div class="tm-assistant-head"><div><b>Trợ lý AI · Ma trận</b><small data-tm-assistant-title></small></div><button type="button" class="tm-assistant-close" data-tm-assistant-close aria-label="Đóng trợ lý">×</button></div>
    <div class="tm-assistant-body" data-tm-assistant-body></div>
    <form class="tm-assistant-form" data-tm-assistant-form><textarea rows="3" data-tm-assistant-input placeholder="Hỏi về ma trận đang mở…" aria-label="Nhắn với trợ lý về ma trận"></textarea>
    <label class="tm-assistant-consent"><input type="checkbox" data-tm-assistant-consent ${consentGiven ? 'checked' : ''}> Cho phép gửi nội dung ma trận tới kết nối AI đã chọn</label>
    <div class="tm-assistant-actions"><small>Trợ lý chỉ gợi ý; ma trận không tự thay đổi.</small><button type="submit" class="primary" data-tm-assistant-send>Gửi</button></div></form>`;
  document.body.append(panel);
  document.documentElement.classList.add('tm-assistant-open');
  panel.querySelector('[data-tm-assistant-close]').addEventListener('click', closeMatrixAssistant);
  panel.querySelector('[data-tm-assistant-consent]').addEventListener('change', ev => { consentGiven = ev.target.checked; });
  const input = panel.querySelector('[data-tm-assistant-input]');
  input.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); panel.querySelector('[data-tm-assistant-form]').requestSubmit(); } });
  panel.querySelector('[data-tm-assistant-form]').addEventListener('submit', async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const text = input.value.trim();
    if (!text || busy) return;
    if (!consentGiven) { ctx.toast?.('Tick "Cho phép gửi nội dung ma trận" trước khi gửi.'); return; }
    const m = ctx.getMatrix(), key = threadKey(m);
    const list = threads.get(key) || [];
    threads.set(key, list);
    const history = list.slice(-8).map(msg => ({ role: msg.role, text: msg.text.slice(0, 1200) }));
    list.push({ role: 'user', text });
    input.value = ''; busy = true; paint();
    try {
      const context = [{ kind: 'conversation', messages: history }];
      if (m) context.push({ kind: 'exam-table', text: matrixContextText(m) });
      const res = await streamAssistantChat({ text, context, consent: true, examId: ctx.examId?.() || undefined });
      list.push({ role: 'assistant', text: String(res?.message || res?.text || 'Trợ lý chưa có câu trả lời.') });
    } catch (error) {
      list.push({ role: 'assistant', text: 'Chưa trả lời được: ' + String(error?.message || error) });
    } finally {
      busy = false; paint();
    }
  });
  paint();
  input.focus();
}

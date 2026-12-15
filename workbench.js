import {generatedSourceFields} from './generated-source.js';
import {bindInlineTitles} from './inline-title.js';
import {menuIcon as libraryMenuIcon} from './menu-icons.js';
import {mountProcessingDetails,processingDetailsHTML,processingLogHTML} from './assets/processing-details.js';
import {openAuthModal,formatRoleLabel,readCsrfCookie} from './auth-ui.js';
import {mountChatFeedback} from './assets/chat-feedback.js';
import {syncComposeSourceSummary} from './reference.js';
import {openSharing,createSharing,openCommunity,attachCommunitySource,cloneCommunityExam,prepareClonedSharedExam} from './sharing.js';
import {solutionTaskHTML,solutionTaskRunning} from './solution-progress.js';
import {documentPages,selectedDocumentPages,sourcePageLabel} from './assistant-sources.js';
import {openMatrixChat,mountMatrixChat,isMatrixRequest,matrixChatRunning,runAutoCreateExam,isAutoPilotEnabled,setAutoPilotEnabled,syncAlignmentSelectedQuestion} from './matrix-chat.js';
import {sanitizeChatDisplayText, renderThoughtsHTML} from './matrix-synthesis.js';
let libraryViewMode = 'grid';
const validationError = message => Object.assign(Error(message), { isValidation: true });
import {refreshUsability} from './assets/usability.js';
import {closeFloating,contextualSuggestionsHTML,CHAT_TIME_PRESETS,formatProviderName,formatLatencyLabel,chatMetaBadgeText,captureAssistantSourceDraft,renderMarkdownKatexHTML} from './reference.js';
import {stripVietnameseDiacritics} from './vip-tools.js';
import {aiRequestError} from './ai-providers.js';
import {assistantText} from './studio.js';
import {esc,uid,clone,snapshot,touch,check,blank,linkedDataLabels,duplicateExam,separateMarking,workshopSample,extractApiErrorMessage,examPointsTotalP100,rebalanceExamPointsToTen,LEVELS,QUESTION_TYPES} from './core.js';
import {ensureBlocks,blocksOf,applyEdits,validateEdits,refreshScope,requestScopes,contextForScopes,scopeInstructions,scopeValue,FIELD_LABELS,contentEqual} from './blocks.js';
import {intentOf,profileFor} from './subject-profiles.js';
import {renderFigure,solveFigure,triangleFigure,FIGURE_PRESET_ITEMS,buildFigurePresetSpec,formatFigureCaptionForKatex} from './geometry.js';
import {richTextHTML,validateMath,diffContentHTML} from './math-content.js';
import {flushEditor,setEditorsLocked,scopeForFormula,reconcileEditorRich} from './editor.js';
import {get as getWorkspace,hasStateConflict,put as putStorage,setIdentity,syncLatestRemoteStateIfClean,workspaceHeaders} from './storage.js';
let c,accountInfo=null,statusInfo=null,readinessInfo=null,scopes=[],busy=false,stage='',stageStartedAt=0,stageTimer=null,consentPulseTimer=null,proposal=null,initialized=false,recovery=null,mountedExam=null,watchedJob=null,jobTimer=null,streamingState=null,libraryTab='active',pendingChatAction=null;let writeController=null,patchController=null,chatController=null,activeJobId=null,cancelRequested=false,writtenCount=0;let contextMuted=false;let mobileChatOpenState=false,lastViewportWidth=typeof globalThis.innerWidth==='number'?globalThis.innerWidth:0,lastViewportHeight=typeof globalThis.innerHeight==='number'?globalThis.innerHeight:0;let stageEvents=[];const drafts=new Map(),autoTimers=new Map(),librarySelectedIds=new Set();
export {FIGURE_PRESET_ITEMS,buildFigurePresetSpec};
const $=s=>document.querySelector(s),b=(a,t,attrs='')=>`<button type="button" data-action="${a}" ${attrs}>${t}</button>`;
const api=async(path,data,headers={},signal)=>{
 const r=await fetch(path,{signal,headers:{...workspaceHeaders(),...headers,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})});
 const value=await r.json().catch(()=>({}));
 if(!r.ok)throw await aiRequestError(path,extractApiErrorMessage(value,'Mình chưa thực hiện được tác vụ. Hãy thử lại.'),()=>api('/api/status'));
 return value;
};
export function parseSseRecords(chunkBuffer) {
    const records = [];
    let buffer = String(chunkBuffer || '').replace(/\r\n/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const type = raw.match(/^event:\s*(.+)$/m)?.[1]?.trim() || 'message';
        const dataLines = raw.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim());
        if (!dataLines.length) continue;
        try { records.push({ type, data: JSON.parse(dataLines.join('\n')) }); } catch { }
    }
    return { records, rest: buffer };
}
function normalizeChatTurnResponse(payload, accText = '', metaPayload = null) {
    const base = payload && typeof payload === 'object' ? payload : {};
    const citations = Array.isArray(base.citations)
        ? base.citations
        : (Array.isArray(metaPayload?.citations) ? metaPayload.citations : []);
    const selectedSources = Array.isArray(base.selectedSources)
        ? base.selectedSources
        : (Array.isArray(metaPayload?.selectedSources) ? metaPayload.selectedSources : undefined);
    const missingEvidence = typeof base.missingEvidence === 'boolean'
        ? base.missingEvidence
        : Boolean(metaPayload?.missingEvidence);
    const turnId = String(base.turnId || metaPayload?.turnId || '').trim() || undefined;
    return {
        ...base,
        message: base.message || accText,
        citations,
        missingEvidence,
        ...(selectedSources ? { selectedSources } : {}),
        ...(turnId ? { turnId } : {}),
    };
}
export async function streamAssistantChat(payload, { signal, fetchImpl = fetch, onMeta, onStatus, onThought, onDelta, headers = {} } = {}) {
    const response = await fetchImpl('/api/assistant/chat/stream', {
        signal,
        method: 'POST',
        headers: { ...headers, ...workspaceHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    const ct = String(response.headers?.get?.('content-type') || '');
    if ([404, 405, 501].includes(response.status)) {
        const fallbackRes = await fetchImpl('/api/assistant/chat', {
            signal,
            method: 'POST',
            headers: { ...headers, ...workspaceHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const val = await fallbackRes.json().catch(() => ({}));
        if (!fallbackRes.ok) throw await aiRequestError('/api/assistant/chat', extractApiErrorMessage(val, 'Mình chưa trả lời được.'), () => api('/api/status'));
        return normalizeChatTurnResponse(val);
    }
    if (!response.ok) {
        let errVal = {};
        try { errVal = await response.json(); } catch { }
        if (response.status === 503 && (errVal?.code === 'not_migrated' || errVal?.error === 'not_migrated')) {
            const fallbackRes = await fetchImpl('/api/assistant/chat', {
                signal,
                method: 'POST',
                headers: { ...headers, ...workspaceHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const val = await fallbackRes.json().catch(() => ({}));
            if (!fallbackRes.ok) throw await aiRequestError('/api/assistant/chat', extractApiErrorMessage(val, 'Mình chưa trả lời được.'), () => api('/api/status'));
            return normalizeChatTurnResponse(val);
        }
        throw await aiRequestError('/api/assistant/chat/stream', extractApiErrorMessage(errVal, 'Mình chưa trả lời được.'), () => api('/api/status'));
    }
    if (!ct.includes('text/event-stream') || !response.body?.getReader) {
        return normalizeChatTurnResponse(await response.json());
    }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '', donePayload = null, metaPayload = null, accText = '';
    const handleRecords = records => {
        for (const rec of records) {
            if (rec.type === 'meta') { metaPayload = rec.data; onMeta?.(rec.data); }
            else if (rec.type === 'status') { onStatus?.(rec.data); }
            else if (rec.type === 'thought') { onThought?.(rec.data); }
            else if (rec.type === 'delta') { const chunk = String(rec.data?.text || ''); accText += chunk; onDelta?.(chunk, accText, rec.data); }
            else if (rec.type === 'error') {
                const err = Error(rec.data?.error || rec.data?.message || 'Chưa nhận được phản hồi.');
                err.code = rec.data?.code;
                throw err;
            }
            else if (rec.type === 'done') { donePayload = rec.data; }
        }
    };
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parsed = parseSseRecords(buffer);
            buffer = parsed.rest;
            handleRecords(parsed.records);
        }
        if (buffer.trim()) {
            const parsed = parseSseRecords(buffer + '\n\n');
            handleRecords(parsed.records);
        }
        return normalizeChatTurnResponse(donePayload, accText, metaPayload);
    } finally {
        try { await reader?.cancel?.(); } catch {}
    }
}
export function setReadinessState(next) { readinessInfo = next && typeof next === 'object' ? next : null; }
export function resolveAssistantStatusSubtitle(status = statusInfo, readiness = readinessInfo) {
    if (readiness?.aiMode?.ready === false) return 'Công cụ tại máy sẵn sàng · Chưa kết nối AI';
    if (!status) return '';
    const cfg = status.config || {};
    return cfg.fixedRouter?.agyAvailable
        ? 'AGY CLI sẵn sàng'
        : cfg.gemini?.hasKey
            ? 'Gemini sẵn sàng'
            : cfg.deepseek?.hasKey
                ? 'DeepSeek sẵn sàng'
                : status.model
                    ? `AI cục bộ · ${status.model}`
                    : 'Chỉnh đúng câu · đối chiếu nguồn';
}
async function fetchReadinessJson(url, timeoutMs = 1500) {
    if (typeof fetch !== 'function') return null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const res = await fetch(url, {
            headers: { ...workspaceHeaders() },
            ...(controller ? { signal: controller.signal } : {}),
        });
        const text = typeof res?.text === 'function' ? await res.text().catch(() => '') : '';
        if (!res?.ok) return null;
        const data = text ? JSON.parse(text) : (typeof res?.json === 'function' ? await res.json().catch(() => null) : null);
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}
function inferReadinessFromHealth(health, status) {
    if (!health || typeof health !== 'object') return null;
    const cfg = status?.config || {};
    const agyReady = Boolean(health.agy?.available || health.agy?.detected || cfg.fixedRouter?.agyAvailable);
    const gemReady = Boolean(
        (health.gemini?.configured && ((health.gemini?.activeKeys ?? health.gemini?.validKeys ?? 0) > 0))
        || (cfg.gemini?.hasKey && cfg.gemini?.freeTierConfirmed !== false),
    );
    const dsReady = Boolean((health.deepseek?.configured && health.deepseek?.ok !== false) || cfg.deepseek?.hasKey);
    const ollReady = Boolean(health.ollama?.reachable);
    const ready = Boolean(agyReady || gemReady || dsReady || ollReady);
    return {
        offlineMode: { ready: true, status: 'always_ready' },
        aiMode: { ready, status: ready ? 'ready' : 'needs_setup' },
    };
}
async function fetchAiReadiness(status) {
    if (status?.aiReadiness === true) {
        return await fetchReadinessJson('/api/ai/readiness', 1200);
    }
    if (status?.matrixPython && !status?.aiReadiness) {
        const health = await fetchReadinessJson('/api/providers/health', 2500);
        return inferReadinessFromHealth(health, status);
    }
    return null;
}
export async function bootstrapWorkbench() { accountInfo = await api('/api/account'); try { statusInfo = await api('/api/status'); readinessInfo = await fetchAiReadiness(statusInfo); if (statusInfo?.config?.fixedRouter?.autoPilot !== undefined && globalThis.localStorage?.getItem('mach:autoPilot') === null) setAutoPilotEnabled(statusInfo.config.fixedRouter.autoPilot); } catch { statusInfo = null; readinessInfo = null; } setIdentity(accountInfo.workspace || accountInfo.user?.id); document.body.classList.toggle('online-member', !!accountInfo.online && !accountInfo.admin); return statusInfo; }
async function refreshAccount() { try { const [nextAccount, nextStatus] = await Promise.all([api('/api/account'), api('/api/status').catch(() => statusInfo)]); accountInfo = nextAccount; statusInfo = nextStatus; const nextReadiness = await fetchAiReadiness(nextStatus); if (nextReadiness !== null) readinessInfo = nextReadiness; paintAccount(); if ($('.assistant-body .assistant-welcome')) refreshWorkbench(); } catch { } }
export function mountAccountControl(context){c=context;paintAccount();}
export function paintAccount() { const actions = $('.header-actions, .tm-header-actions'); if (actions) { const user = accountInfo?.user || null; const role = user ? formatRoleLabel(user.rbacRole || accountInfo?.rbacRole || user.role) : ''; const name = user?.name || (accountInfo?.localPoC ? 'Máy này' : 'Tài khoản'); const creditsHTML = accountInfo?.localPoC ? '' : b('credits', '⌄', 'class="credits-button" title="Hạn mức sử dụng trợ lý cục bộ"'); let markup = ''; if (user) { const roleBadge = `<span class="auth-role-badge" data-role="${esc(role)}">${esc(role)}</span>`; const logoutHTML = b('logout', 'Đăng xuất', 'class="auth-header-logout" title="Đăng xuất khỏi tài khoản"'); markup = `<div class="account-control">${b('account', `<span class="auth-header-avatar">${esc(name[0].toUpperCase())}</span><span class="auth-header-name">${esc(name)}</span>${roleBadge}`, `class="auth-header-user" title="Tài khoản & phân quyền" aria-label="Tài khoản: ${esc(name)}"`)}${logoutHTML}${creditsHTML}</div>`; } else if (accountInfo?.authEnabled) { markup = `<div class="account-control">${b('account', 'Đăng nhập', 'class="auth-header-btn" title="Đăng nhập tài khoản" aria-label="Đăng nhập tài khoản"')}${b('account-register', 'Đăng ký', 'class="auth-header-btn auth-header-btn--primary" title="Tạo tài khoản mới" aria-label="Tạo tài khoản mới"')}</div>`; } else { const balance = accountInfo?.credits?.balance ?? '…'; markup = `<div class="account-control">${b('account', `<span class="studio-avatar">${esc(name[0].toUpperCase())}</span><span class="studio-account-text">${esc(name)}<small>${accountInfo?.teamMode ? 'Kho riêng · tại máy' : accountInfo?.localPoC ? 'Làm việc tại máy' : (balance.toLocaleString?.('vi-VN') || balance) + ' điểm trợ lý'}</small></span>`, `class="account-button" title="Tài khoản cục bộ" aria-label="Tài khoản: ${esc(name)}"`)}${creditsHTML}</div>`; } const old = actions.querySelector('.account-control'); if (old?.outerHTML !== markup) { actions.querySelectorAll('.avatar,.account-control').forEach(n => n.remove()); actions.insertAdjacentHTML('beforeend', markup); } } const head = $('.assistant-head'); const aiNotReady = readinessInfo?.aiMode?.ready === false; const aiNeedsAttention = Boolean(aiNotReady || readinessInfo?.aiMode?.status === 'error' || readinessInfo?.aiMode?.status === 'needs_setup' || readinessInfo?.aiMode?.status === 'busy' || readinessInfo?.aiMode?.error); head?.classList?.toggle('is-ai-unconfigured', aiNotReady); if (statusInfo || readinessInfo) { const engineLabel = resolveAssistantStatusSubtitle(statusInfo, readinessInfo); if (engineLabel) { const headSub = $('.assistant-head .assistant-title small'); if (headSub) { if (headSub.textContent !== engineLabel) headSub.textContent = engineLabel; } else if (head?.insertAdjacentHTML && typeof document?.createElement === 'function') { let bar = $('.assistant .assistant-status-bar'); if (!bar) { head.insertAdjacentHTML('afterend', '<div class="assistant-status-bar" role="status"><span class="assistant-status-dot" aria-hidden="true"></span><small class="assistant-readiness-subtitle"></small></div>'); bar = $('.assistant .assistant-status-bar'); } if (bar) { bar.classList?.toggle('is-unconfigured', aiNotReady); bar.classList?.toggle('is-ready', !aiNotReady); bar.hidden = !aiNotReady && !aiNeedsAttention; const sub = bar.querySelector('small'); if (sub && sub.textContent !== engineLabel) sub.textContent = engineLabel; } } } } }

function stageElapsedSeconds() {
    return stageStartedAt ? Math.max(0, Math.floor((Date.now() - stageStartedAt) / 1000)) : 0;
}
function updateStageClockDOM() {
    const el = typeof document !== 'undefined' ? document.querySelector('.ai-stage-timer') : null;
    if (!el) return;
    el.textContent = `${stageElapsedSeconds()}s`;
}
function startStageTimer(label) {
    c?.setAssistantOpen?.(true);
    stopStageTimer();
    stageEvents = [];
    stage = label;
    stageStartedAt = Date.now();
    busy = true;
    refreshWorkbench();
    stageTimer = setInterval(updateStageClockDOM, 1000);
}
function stopStageTimer() {
    if (stageTimer) { clearInterval(stageTimer); stageTimer = null; }
    stageStartedAt = 0;
}
function statusHTML() {
    if (!busy) return '';
    const sec = stageElapsedSeconds();
    const earlyHTML = writeController ? `<div class="ai-stage-actions">${b('early-stop-ai', 'Dừng &amp; Lấy câu đã xong', 'class="early-stop-ai-button" aria-label="Dừng & Lấy câu đã xong" title="Dừng & Lấy câu đã xong"')}</div>` : '';
    const label = stage || streamingState?.stage || 'Đang trả lời AI…';
    if (stageEvents.at(-1) !== label) stageEvents = [...stageEvents, label].slice(-40);
    const thoughts = (streamingState?.thoughts || []).map(item => [item.title, item.detail].filter(Boolean).join(': '));
    const count = writeController ? `Đã nhận ${writtenCount} câu` : '';
    const content = processingLogHTML([...stageEvents, ...thoughts]);
    return `<div class="ai-stage" role="status">${processingDetailsHTML({ key: `chat-${c.exam().id}-${stageStartedAt}`, label, running: true, meta: count, content })}<span class="ai-stage-timer" aria-live="off">${sec}s</span>${earlyHTML}</div>`;
}
function planHTML(plan) { return `<div class="plan-card"><b>Phương án đề · ${esc(plan.subject)} ${esc(plan.grade)}</b><p>${esc(plan.period)} · ${plan.minutes} phút · Tổng ${plan.totalPoints} điểm</p><ol>${plan.slots.map(s => `<li>${esc(s.topic)} <small>${{ essay: 'Tự luận', mcq: 'Trắc nghiệm', truefalse: 'Đúng–sai', short: 'Trả lời ngắn' }[s.type]}</small> <strong>${s.points.toLocaleString('vi-VN')} điểm</strong>${s.figure ? ' · có hình dựng từ tọa độ' : ''}</li>`).join('')}</ol><label class="plan-consent"><input type="checkbox" id="plan-consent" ${c.exam().aiConsent ? 'checked' : ''}> Cho phép gửi yêu cầu và các nguồn đã chọn đến kết nối AI hiện tại.</label><div class="plan-decisions">${b('approve-plan', 'Có · Bắt đầu soạn', 'class="primary"')}${b('reject-plan', 'Không · Chỉnh cấu trúc')}</div><small>Ước tính tối đa ${Math.ceil(plan.slots.length * 27 * (1 + (c.exam().aiEffort ?? 1) * .5))} điểm trợ lý; cập nhật theo độ dài kết quả.</small></div>`; }
function contextPlanHTML(e) {
    const active = activeScopes();
    const { plan, buttons, contextHeaderHTML } = contextualSuggestionsHTML(e, { selectedId: c.getSelected?.(), scope: active[0] || null, matrixOpen: matrixChatRunning(c) });
    return { plan, buttons, contextHeaderHTML };
}
function coldStartOnboardingHTML() {
    if (readinessInfo?.aiMode?.ready !== false) return '';
    return `<section class="assistant-onboarding-card" role="region" aria-label="Hướng dẫn bắt đầu khi chưa kết nối AI"><div class="assistant-onboarding-head"><b>Chế độ tại máy đang sẵn sàng 100%</b><span class="assistant-onboarding-badge">Chưa kết nối AI</span></div><p class="assistant-onboarding-desc">Thầy cô vẫn lập ma trận, tách đề từ PDF/Word, tạo học liệu Studio và xuất Word/PDF hoàn chỉnh mà <b>không cần khóa AI</b>. Khi muốn AI hỗ trợ sinh hoặc sửa câu, chỉ mất 30 giây kết nối:</p><div class="assistant-onboarding-actions">${b('connections', '⚙ Thiết lập kết nối AI (30 giây)', 'class="primary"')}${b('local-matrix', '📐 Soạn đề ngay không cần AI (Ma trận · Nguồn)')}</div></section>`;
}
function welcomeHTML() {
    const e = c.exam();
    const { plan, buttons } = contextPlanHTML(e);
    const subtitle = plan.mode === 'empty'
        ? 'Chọn câu hoặc bôi đen để sửa đúng phần cần đổi, hoặc kéo–thả tệp nguồn vào khung này.'
        : plan.summary;
    return `<div class="assistant-welcome"><span class="ctx-badge assistant-context-badge">${esc(plan.badge)}</span><h2>${plan.mode === 'empty' ? 'Thầy cô muốn soạn đề<br>cho lớp nào trước?' : 'Gợi ý thao tác tiếp theo'}</h2><p class="ctx-summary">${esc(subtitle)}</p></div>${coldStartOnboardingHTML()}<div class="welcome-prompts contextual-prompts">${buttons}</div>`;
}
export function chatMetaDisplay(m) {
    const providerUsed = String(m?.providerUsed || '').trim();
    const rawModel = String(m?.modelUsed || '').trim();
    const modelUsed = providerUsed === 'agy' && rawModel === 'agy-cli' ? '' : rawModel;
    return chatMetaBadgeText({ ...m, modelUsed });
}
export function lastAssistantChatIndex(messages) {
    const list = Array.isArray(messages) ? messages : [];
    for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (m?.role === 'assistant' && !m?.needsAIConsent) return i;
    }
    return -1;
}
export { formatProviderName, formatLatencyLabel, chatMetaBadgeText };

const chatBodyCache = new WeakMap();
function renderChatBodyHTML(m) {
    const cached = chatBodyCache.get(m);
    if (cached && cached.text === m.text && cached.role === m.role) return cached.html;
    const cleaned = sanitizeChatDisplayText(m.text || '');
    const raw = cleaned.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => '$$' + tex.replace(/\r?\n/g, ' ') + '$$').replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => '$$' + tex.replace(/\r?\n/g, ' ') + '$$');
    const html = m.role === 'assistant' ? assistantText(raw) : richTextHTML(raw);
    chatBodyCache.set(m, { text: m.text, role: m.role, html });
    return html;
}
export function stabilizeStreamingMarkdown(raw) {
    let text = String(raw || '');
    const fenceCount = (text.match(/```/g) || []).length;
    if (fenceCount % 2 === 1) text += '\n```';
    const blockMathCount = (text.match(/\$\$/g) || []).length;
    if (blockMathCount % 2 === 1) text += '\n$$';
    return text;
}
function renderStreamingBodyHTML(raw) {
    const cleaned = sanitizeChatDisplayText(raw);
    if (!cleaned.trim()) return '<span class="hint">Đang tổng hợp câu trả lời…</span>';
    return renderChatBodyHTML({ role: 'assistant', text: stabilizeStreamingMarkdown(cleaned) });
}
function streamingMetaText(st) {
    if (!st) return '';
    return st.provider || st.model ? 'Đang nhận câu trả lời…' : '';
}
export function buildSuggestedActionPreview(act, exam) {
    if (!act || typeof act !== 'object') return { kind: '', summary: '' };
    const kind = act.kind || '';
    if (kind === 'propose_questions') {
        const rawList = Array.isArray(act.questions) && act.questions.length ? act.questions : Array.isArray(act.data?.questions) && act.data.questions.length ? act.data.questions : act.stem ? [act] : [];
        return { kind, count: rawList.length, questions: rawList, summary: `${rawList.length || 1} câu hỏi mới (chưa tự lưu vào đề)` };
    }
    if (kind === 'propose_patch') {
        const patch = act.patch || act.question || act.data || act;
        const ord = Number(act.questionNumber || act.ordinal || patch.questionNumber || patch.ordinal || 0);
        const targetQ = (act.questionId && exam?.questions?.find(q => q.id === act.questionId)) || (ord >= 1 && exam?.questions?.[ord - 1]) || exam?.questions?.[0] || null;
        return { kind, targetQ, patch, ordinal: targetQ ? exam.questions.indexOf(targetQ) + 1 : (ord || 1), summary: `Đề xuất sửa Câu ${targetQ ? exam.questions.indexOf(targetQ) + 1 : (ord || 1)} (cần bấm xác nhận)` };
    }
    if (kind === 'propose_matrix') {
        const rows = Array.isArray(act.matrix) && act.matrix.length ? act.matrix : Array.isArray(act.rows) && act.rows.length ? act.rows : Array.isArray(act.data?.matrix) ? act.data.matrix : (exam?.matrix || []);
        return { kind, rows, summary: `Ma trận ${rows.length} dòng (cần bấm xác nhận để nạp)` };
    }
    return { kind, summary: String(act.summary || act.description || '') };
}
function chatActionCardsHTML(m, msgIndex, e) {
    if (!Array.isArray(m.suggestedActions) || !m.suggestedActions.length) return '';
    return `<div class="chat-action-cards">${m.suggestedActions.map((act, actIndex) => {
        if (!act || typeof act !== 'object') return '';
        const kind = act.kind || '';
        let btnHTML = '';
        if (kind === 'propose_questions') {
            btnHTML = b('apply-chat-questions', 'Xem câu để chèn vào đề', `class="primary" data-msg-index="${msgIndex}" data-action-index="${actIndex}"`);
        } else if (kind === 'propose_patch') {
            const qNum = act.questionNumber || act.ordinal || (act.questionId ? e.questions.findIndex(q => q.id === act.questionId) + 1 : 0) || (c.getSelected?.() ? e.questions.findIndex(q => q.id === c.getSelected()) + 1 : 0) || 1;
            btnHTML = b('apply-chat-patch', `Xem &amp; xác nhận sửa Câu ${qNum}`, `class="primary" data-msg-index="${msgIndex}" data-action-index="${actIndex}"`);
        } else if (kind === 'propose_matrix') {
            btnHTML = b('apply-chat-matrix', 'Xem &amp; xác nhận nạp ma trận', `class="primary" data-msg-index="${msgIndex}" data-action-index="${actIndex}"`);
        } else return '';
        const defaultTitle = kind === 'propose_questions' ? 'Đề xuất câu hỏi mới' : kind === 'propose_patch' ? 'Đề xuất sửa câu hỏi' : 'Đề xuất cấu trúc ma trận';
        const prev = buildSuggestedActionPreview(act, e);
        const desc = act.summary || act.description || prev.summary || '';
        return `<div class="chat-action-card" data-action-kind="${esc(kind)}"><b>${esc(act.title || defaultTitle)}</b>${desc ? `<p>${richTextHTML(String(desc))}</p>` : ''}<div class="chat-action-buttons">${btnHTML}${act.appliedRevision ? `<span class="pill ok">Đã xác nhận (v${act.appliedRevision})</span>` : ''}</div></div>`;
    }).join('')}</div>`;
}
function chatFollowUpsHTML(m) {
    if (!Array.isArray(m.followUps) || !m.followUps.length) return '';
    const chips = m.followUps.map(item => {
        const prompt = typeof item === 'string' ? item : (item?.prompt || item?.text || item?.label || '');
        return prompt ? b('chat-followup', esc(prompt), `class="chat-followup-chip" data-prompt="${esc(prompt)}"`) : '';
    }).filter(Boolean).join('');
    return chips ? `<div class="chat-followup-list">${chips}</div>` : '';
}
function streamingBubbleHTML() {
    if (!streamingState || streamingState.examId !== c?.exam()?.id) return '';
    const metaText = streamingMetaText(streamingState);
    return `<div class="assistant-message role-assistant streaming-reply"><span class="chat-spark">✧</span><div><div class="streaming-content">${renderStreamingBodyHTML(streamingState.text)}</div><span class="streaming-caret" aria-hidden="true"></span><div class="chat-msg-tools"${metaText ? '' : ' hidden'}><span class="chat-provider-meta">${esc(metaText)}</span></div></div></div>`;
}
function paintStreamingReplyInPlace(examId) {
    if (!streamingState || streamingState.examId !== examId) return;
    const body = typeof document !== 'undefined' ? $('.assistant-body') : null;
    const reply = body?.querySelector?.('.streaming-reply');
    if (!reply) {
        refreshWorkbench();
        return;
    }
    const bottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 80;
    if (streamingState.stage && stage !== streamingState.stage) stage = streamingState.stage;
    const stageCard = body.querySelector('.ai-stage');
    if (stageCard) {
        if (stageCard.querySelector('details')) mountProcessingDetails(body.closest('.assistant'));
        const holder = document.createElement('div');
        holder.innerHTML = statusHTML();
        const next = holder.querySelector('.ai-stage');
        if (next && stageCard.innerHTML !== next.innerHTML) stageCard.innerHTML = next.innerHTML;
    }
    const contentEl = reply.querySelector('.streaming-content');
    if (contentEl && contentEl._streamText !== streamingState.text) {
        contentEl.innerHTML = renderStreamingBodyHTML(streamingState.text);
        contentEl._streamText = streamingState.text;
    }
    const metaText = streamingMetaText(streamingState);
    const metaEl = reply.querySelector('.chat-provider-meta');
    const toolsEl = metaEl?.closest?.('.chat-msg-tools');
    if (metaEl && metaEl.textContent !== metaText) metaEl.textContent = metaText;
    if (toolsEl) toolsEl.hidden = !metaText;
    if (bottom) body.scrollTop = body.scrollHeight;
}
function chatHTML() {
    const e = c.exam(), messageIndices = new Map(e.chat.map((m, i) => [m, i])), messages = e.chat.filter((m, i) => !(m.needsAIConsent && e.aiConsent) && !(i === 0 && m.role === 'assistant' && /^(Đây là ví dụ Toán|Thầy cô đang mở ví dụ|Đề mới đã áp dụng|Đề mẫu Workshop)/.test(m.text)));
    const lastAstIdx = lastAssistantChatIndex(messages);
    const listHTML = messages.length ? messages.map((m, idx) => {
        const msgIndex = messageIndices.get(m);
        if (m.needsAIConsent && !e.aiConsent) {
            return `<div class="assistant-message role-assistant is-consent"><span class="chat-spark">✧</span><div class="chat-consent-card" tabindex="-1"><strong class="chat-consent-title">Cho phép bật Trợ lý AI cho đề này</strong><p class="chat-consent-text">${esc(m.text)}</p><div class="chat-consent-request">${b('chat-consent-send', '✓ Cho phép và gửi ngay', 'class="primary"')}</div></div></div>`;
        }
        const isErr = Boolean(m.isError || m.aborted);
        const metaBadge = m.role === 'assistant' ? chatMetaDisplay(m) : '';
        const retryHTML = m.retryPrompt
            ? b('retry-chat-msg', 'Thử lại', `class="chat-retry-btn tiny-btn" data-msg-index="${msgIndex}" title="Gửi lại yêu cầu này"`)
            : '';
        const connectHTML = isErr
            ? b('connections', '⚙ Thiết lập kết nối AI', 'class="chat-retry-btn chat-connect-btn tiny-btn" title="Mở thiết lập kết nối AI"')
            : '';
        const retryDeep = isErr && m.retryPrompt
            ? b('retry-chat-deep', 'Thử lại với chế độ Kỹ sâu', `class="chat-retry-btn tiny-btn" data-msg-index="${msgIndex}"`)
            : '';
        const processingDetails = metaBadge || retryDeep
            ? `<details class="chat-processing-details"><summary>Chi tiết xử lý</summary>${metaBadge ? `<span class="chat-provider-meta">${esc(metaBadge)}</span>` : ''}${m.fallbackReason ? `<p>${esc(m.fallbackReason)}</p>` : ''}${retryDeep}</details>`
            : '';
        const msgTools = m.role === 'assistant' && !m.needsAIConsent
            ? `<div class="chat-msg-footer"><div class="chat-msg-tools">${b('copy-chat-msg', 'Sao chép', `class="chat-copy-btn" data-msg-index="${msgIndex}" title="Sao chép nội dung trả lời" aria-label="Sao chép phản hồi trợ lý"`)}${retryHTML}${connectHTML}</div>${processingDetails}</div>`
            : '';
        const followUpsHTML = m.role === 'assistant' && idx === lastAstIdx && !busy && !streamingState ? chatFollowUpsHTML(m) : '';
        const thoughtsHTML = m.role === 'assistant' && Array.isArray(m.thoughts) && m.thoughts.length ? renderThoughtsHTML(m.thoughts, { open: false }) : '';
        const missingEvidenceHTML = m.role === 'assistant' && m.missingEvidence === true
            ? '<p class="chat-missing-evidence" role="status" data-missing-evidence="1">Chưa tìm thấy bằng chứng trực tiếp trong các nguồn đang chọn cho lượt hỏi này.</p>'
            : '';
        return `<div class="assistant-message ${m.role === 'user' ? 'user' : 'role-assistant'}${isErr ? ' is-error' : ''}"${m.turnId ? ` data-turn-id="${esc(m.turnId)}"` : ''}>${m.role === 'assistant' ? '<span class="chat-spark">✧</span>' : ''}<div>${thoughtsHTML}${renderChatBodyHTML(m)}${missingEvidenceHTML}${m.role === 'assistant' ? chatActionCardsHTML(m, msgIndex, e) + followUpsHTML : ''}${msgTools}${m.undoRevision ? b('undo-ai', '↶ Hoàn tác lần AI vừa sửa', `class="chat-undo" data-revision="${m.undoRevision}"`) : ''}</div></div>`;
    }).join('') : welcomeHTML();
    return `${listHTML}${streamingBubbleHTML()}${e.aiPlan && !busy ? planHTML(e.aiPlan) : ''}${statusHTML()}${proposal && !busy ? `<div class="proposal-card"><b>Đề xuất sửa ${proposal.edits.length} phần</b><p>${esc(proposal.message)}</p>${proposal.checks?.length ? '<p class=hint>Đã qua: ' + proposal.checks.map(esc).join(' · ') + '. Vẫn cần thầy cô rà lại.</p>' : ''}${b('apply-block-patch', '✓ Chấp nhận', 'class=primary')}${b('discard-block-patch', '✕ Bỏ đề xuất')}${b('show-block-diff', 'Xem thay đổi xanh/đỏ', 'class="proposal-diff"')}</div>` : ''}${recovery && !busy ? (recovery.status === 'running' ? `<div class="recovery-card" role="status">AI vẫn đang soạn trên máy chủ. Hệ thống sẽ kiểm tra kết quả để thầy cô khôi phục; không cần gửi lại yêu cầu.</div>` : `<div class="recovery-card"><b>Có kết quả AI đã hoàn tất trên máy chủ</b><p>Khôi phục thành một đề riêng để giữ nội dung đang mở.</p>${b('recover-ai', 'Khôi phục đề đã soạn', 'class="primary"')}</div>`) : ''}`;
}
function activeScopes() { return scopes.length ? clone(scopes) : !contextMuted && c.currentScope() ? [c.currentScope()] : []; }
function syncTimePresetSelect() {
    const select = $('#chat-time-preset');
    if (!select || !c) return;
    const current = c.exam().aiTimePreset;
    select.value = CHAT_TIME_PRESETS.some(([id]) => id === current) ? current : 'standard';
}
function applyTimePreset(preset) {
    const meta = CHAT_TIME_PRESETS.find(([id]) => id === preset) || CHAT_TIME_PRESETS[1];
    c.exam().aiTimePreset = meta[0];
    syncTimePresetSelect();
    void c.persist();
    if (!accountInfo?.teamMode || accountInfo?.admin === true) {
        void api('/api/config', { fixedRouter: { enabled: true, timePreset: meta[0], timeoutSeconds: meta[2] } }).catch(() => { });
    }
}
export function isTeacherOwnedDoc(d) {
    if (!d || typeof d !== 'object') return false;
    if (d.sample === true || d.catalog === true) return false;
    const origin = String(d.sourceOrigin || '').trim().toLowerCase();
    if (origin === 'lesson_catalog' || origin === 'community') return false;
    if (d.communityToken) return false;
    return true;
}
export function buildTurnSelectedSources(e) {
    const docs = Array.isArray(e?.docs) ? e.docs : [];
    const ids = Array.isArray(e?.assistantSources) ? e.assistantSources : [];
    if (!ids.length) return [];
    const basePool = e?.strictTeacherOnly ? docs.filter(isTeacherOwnedDoc) : docs;
    const chosen = basePool.filter(d => ids.includes(d.id));
    return chosen.map(doc => {
        const pages = selectedDocumentPages(e, doc)
            .map(p => ({
                number: Number(p?.number) || 1,
                ...(p?.title ? { title: String(p.title) } : {}),
                text: String(p?.text || ''),
            }))
            .filter(p => p.text.trim());
        const fallbackText = String(doc.text || '').trim();
        const effectivePages = pages.length ? pages : (fallbackText ? [{ number: 1, text: fallbackText }] : []);
        const content = effectivePages.map(p => p.text).join('\n\n').slice(0, 12000);
        return {
            id: doc.id,
            sourceId: doc.id,
            name: String(doc.name || 'Nguồn'),
            version: Number(doc.version) || 1,
            kind: doc.notebookNote ? 'note' : String(doc.kind || 'text'),
            pages: effectivePages.map(p => ({ ...p, text: p.text.slice(0, 4000) })),
            content,
            ...(doc.catalog ? { catalog: true } : {}),
            ...(doc.sample ? { sample: true } : {}),
            ...(doc.personalLesson ? { personalLesson: true } : {}),
            ...(doc.sourceOrigin ? { sourceOrigin: doc.sourceOrigin } : {}),
            ...(doc.communityToken ? { communityToken: doc.communityToken } : {}),
        };
    }).filter(item => item.pages.length > 0 || item.content.length > 0);
}
export function normalizeTurnSourceRefs(list) {
    if (!Array.isArray(list)) return [];
    return list
        .filter(item => item && typeof item === 'object')
        .map(item => {
            const id = String(item.id || item.sourceId || item.docId || '').trim();
            const name = String(item.name || item.sourceName || item.title || 'Nguồn').trim();
            const version = Math.max(1, Number(item.version ?? item.sourceVersion) || 1);
            const kind = String(item.kind || 'text').trim() || 'text';
            return { id, sourceId: id, name, sourceName: name, version, sourceVersion: version, kind };
        })
        .filter(item => item.id);
}
export function sanitizeLibraryThumbnailSchool(school) {
    const cleaned = String(school || '')
        .replace(/\s*[•·\-–—|]*\s*BẢN\s+DEMO\b/giu, '')
        .replace(/\s*[•·\-–—|]+\s*$/u, '')
        .trim();
    if (!cleaned || /^TRƯỜNG\s+HỌC$/iu.test(cleaned)) return 'ĐỀ KIỂM TRA';
    return cleaned;
}
export function buildFlexibleChatContext(e,selected,history){
 const ctx=[
  {kind:'conversation',messages:history},
  {kind:'exam-summary',subject:e.subject,grade:e.grade,questionCount:(e.questions||[]).length},
  ...selected,
 ];
 const MAX_JSON=54000;
 const linkedRows=Array.isArray(e.data)?e.data.filter(row=>row&&typeof row.label==='string'&&Number.isFinite(row.value)):[];
 if(linkedRows.length){
  const labels=linkedDataLabels(e);
  const heading=labels.title+'\n'+labels.headers.join(' | ');
  const rows=linkedRows.slice(0,100).map(({label,value})=>String(label).slice(0,60)+' | '+value);
  const room=MAX_JSON-14000-JSON.stringify(ctx).length;
  const table={kind:'exam-table',text:[heading,...rows].join('\n')};
  if(linkedRows.length>rows.length)table.text+='\nBảng còn dòng chưa gửi.';
  if(JSON.stringify(table).length<=room)ctx.push(table);
 }
 const qSummaries=(e.questions||[]).map((q,i)=>({
  number:i+1,
  id:q.id,
  type:q.type||'mcq',
  points:q.points||0,
  topic:String(q.topic||'').slice(0,80),
  stem:String(q.stem||'').slice(0,260),
  ...(Array.isArray(q.options)&&q.options.length?{options:q.options.slice(0,6).map(o=>String(o||'').slice(0,90))}:{}),
  ...(q.type==='mcq'&&Number.isInteger(q.answer)?{answer:q.answer}:{}),
  ...(q.answerText?{answerText:String(q.answerText).slice(0,80)}:{}),
 }));
 if(qSummaries.length){
  const kept=[];
  for(const item of qSummaries){
   kept.push(item);
   if(JSON.stringify([...ctx,{kind:'exam-questions-summary',total:e.questions.length,questions:kept}]).length>MAX_JSON-14000){
    kept.pop();
    break;
   }
  }
  if(kept.length)ctx.push({kind:'exam-questions-summary',total:e.questions.length,questions:kept});
 }
 const hasExplicitSources=Array.isArray(e.assistantSources);
 const attachedIds=hasExplicitSources?e.assistantSources:null;
 const basePool=e.strictTeacherOnly?(e.docs||[]).filter(isTeacherOwnedDoc):(e.docs||[]);
 const docPool=attachedIds?basePool.filter(d=>attachedIds.includes(d.id)):basePool;
 const docs=docPool.slice(0,4);
 for(const doc of docs){
  const pages=selectedDocumentPages(e,doc);
  for(const p of pages){
   const rawText=String(p?.text||'');
   if(!rawText.trim())continue;
   const remaining=MAX_JSON-JSON.stringify(ctx).length-260;
   if(remaining<=200)break;
   const excerpt=rawText.slice(0,Math.min(4000,remaining));
   ctx.push({
    kind:'attached-source',
    id:doc.id,
    sourceId:doc.id,
    name:doc.name,
    version:doc.version||1,
    pageNumber:p?.number??1,
    catalog:Boolean(doc.catalog),
    sample:Boolean(doc.sample),
    personalLesson:Boolean(doc.personalLesson),
    ...(doc.communityToken?{communityToken:doc.communityToken}:{}),
    ...(doc.sourceOrigin?{sourceOrigin:doc.sourceOrigin}:{}),
    excerpt,
   });
  }
  if(MAX_JSON-JSON.stringify(ctx).length-260<=200)break;
 }
 return ctx;
}
export function describeSelectedQuestionContext(exam, selectedId = null) {
    const questions = Array.isArray(exam?.questions) ? exam.questions : [];
    if (!questions.length) {
        return {
            ordinal: 0,
            total: 0,
            questionId: '',
            topic: '',
            type: '',
            typeLabel: '',
            level: null,
            levelLabel: '',
            points: 0,
            badgeText: 'Chưa có câu hỏi',
            metaParts: [],
        };
    }
    const idx = selectedId ? questions.findIndex(q => q?.id === selectedId) : -1;
    const resolvedIdx = idx >= 0 ? idx : 0;
    const q = questions[resolvedIdx] || {};
    const ordinal = resolvedIdx + 1;
    const topic = String(q.topic || '').trim();
    const type = String(q.type || 'mcq').trim() || 'mcq';
    const typeLabel = QUESTION_TYPES[type] || type;
    const level = Number.isInteger(q.level) ? q.level : null;
    const levelLabel = level !== null && LEVELS[level] ? LEVELS[level] : '';
    const points = Number(q.points) || 0;
    const hasMeta = Boolean(topic || q.type || levelLabel);
    const metaParts = hasMeta ? [topic, q.type ? typeLabel : '', levelLabel].filter(Boolean) : [];
    const badgeText = metaParts.length ? `Câu ${ordinal} · ${metaParts.join(' · ')}` : `Câu ${ordinal}`;
    return {
        ordinal,
        total: questions.length,
        questionId: String(q.id || ''),
        topic,
        type,
        typeLabel: q.type ? typeLabel : '',
        level,
        levelLabel,
        points,
        badgeText,
        metaParts,
    };
}
export function buildDynamicQuickChips(exam, selectedId = null) {
    const questions = Array.isArray(exam?.questions) ? exam.questions : [];
    if (questions.length > 0) {
        const info = describeSelectedQuestionContext(exam, selectedId);
        const n = info.ordinal || 1;
        const ctxSuffix = info.metaParts.length ? ` (${info.metaParts.join(' · ')})` : '';
        const answerAction = info.type === 'essay'
            ? `Cập nhật lời giải và thang điểm câu ${n}${ctxSuffix} cho đầy đủ, chặt chẽ.`
            : `Sửa đáp án và lời giải câu ${n}${ctxSuffix} cho chính xác.`;
        const nextLevelLabel = info.level !== null && LEVELS[info.level + 1] ? ` lên mức ${LEVELS[info.level + 1]}` : ' lên một mức nhận thức';
        return [
            {
                label: `Viết lại câu ${n}`,
                prompt: `Viết lại câu ${n}${ctxSuffix} cho rõ ràng, chuẩn mực và giữ nguyên ý chính.`,
                questionId: info.questionId,
                ordinal: n,
                topic: info.topic,
                type: info.type,
                typeLabel: info.typeLabel,
                levelLabel: info.levelLabel,
                contextBadge: info.badgeText,
            },
            {
                label: `Giải độc lập kiểm tra câu ${n}`,
                prompt: `Giải độc lập kiểm tra câu ${n}${ctxSuffix} từ đầu và đối chiếu đáp án đang lưu.`,
                questionId: info.questionId,
                ordinal: n,
                topic: info.topic,
                type: info.type,
                typeLabel: info.typeLabel,
                levelLabel: info.levelLabel,
                contextBadge: info.badgeText,
            },
            {
                label: `Tăng độ khó câu ${n}`,
                prompt: `Tăng độ khó câu ${n}${ctxSuffix}${nextLevelLabel} và cập nhật lời giải.`,
                questionId: info.questionId,
                ordinal: n,
                topic: info.topic,
                type: info.type,
                typeLabel: info.typeLabel,
                levelLabel: info.levelLabel,
                contextBadge: info.badgeText,
            },
            {
                label: `Sửa đáp án câu ${n}`,
                prompt: answerAction,
                questionId: info.questionId,
                ordinal: n,
                topic: info.topic,
                type: info.type,
                typeLabel: info.typeLabel,
                levelLabel: info.levelLabel,
                contextBadge: info.badgeText,
            },
        ];
    }
    return [
        { label: 'Lập ma trận đề mới', prompt: 'Lập ma trận đề 45 phút bám sát GDPT 2018 cho môn và lớp hiện tại.' },
        { label: 'Tạo câu hỏi từ nguồn', prompt: 'Tạo 5 câu hỏi trắc nghiệm từ các tài liệu nguồn đã chọn kèm lời giải.' },
        { label: 'Viết lại câu 1', prompt: 'Hướng dẫn soạn và kiểm tra đáp án câu 1.' },
        { label: 'Tóm tắt tài liệu nguồn', prompt: 'Tóm tắt nội dung trọng tâm từ tài liệu đã đính kèm.' },
    ];
}
function paintScopes() { const box = $('.compose-box'); if (!box) return; box.querySelectorAll('.selection-chip').forEach(n => n.remove()); box.querySelector('#workbench-selected-context')?.remove(); document.querySelectorAll('.time-preset-bar').forEach(n => n.remove()); const e = c.exam(); const strictEl = $('#toggle-strict-teacher-only'); if (strictEl) strictEl.checked = Boolean(e?.strictTeacherOnly); const customEl = $('#toggle-custom-source'); if (customEl) customEl.checked = e?.curriculumMode === 'custom_source'; const visible = activeScopes(), mode = e.aiChatMode || 'auto'; let quickHost = box.querySelector('#workbench-quick-chips'); if (!quickHost) { quickHost = document.createElement('div'); quickHost.id = 'workbench-quick-chips'; quickHost.className = 'workbench-quick-chips'; quickHost.setAttribute('role', 'group'); quickHost.setAttribute('aria-label', 'Gợi ý thao tác nhanh theo câu đang chọn'); box.prepend(quickHost); } const selectedForChip = visible[0]?.id || c.getSelected?.() || null; const selectedCtx = describeSelectedQuestionContext(e, selectedForChip); quickHost.hidden = true; if (quickHost.childElementCount) quickHost.replaceChildren(); const composeSmall = box.querySelector('.compose-bottom small'); if (composeSmall) composeSmall.textContent = selectedCtx.ordinal > 0 ? `Đang chọn ${selectedCtx.badgeText}` : 'Chưa chọn câu'; if (selectedCtx.questionId) { document.querySelectorAll('.outline-item[data-id]').forEach(btn => btn.classList.toggle('active', btn.dataset.id === selectedCtx.questionId)); } syncAlignmentSelectedQuestion(e, selectedForChip); let chips = box.querySelector('#context-chips'); if (!chips) { chips = document.createElement('div'); chips.id = 'context-chips'; quickHost.after(chips); } let modeControl = document.querySelector('.chat-context-mode'); if (!modeControl) { modeControl = document.createElement('div'); modeControl.innerHTML = `<div class="chat-context-mode"><label for="chat-mode">Khi gửi</label><select id="chat-mode" aria-label="Chế độ chat"><option value="auto" >Tự hiểu yêu cầu</option><option value="ask" >Chỉ hỏi / giải thích</option><option value="edit" >Đề xuất sửa</option></select></div>`; modeControl = modeControl.firstElementChild; box.prepend(modeControl); } modeControl.querySelector('select').value = mode; const markup = visible.map((s, i) => { if (s.wholeField) return ''; let stale = false, current = s; try { current = refreshScope(c.exam(), s); } catch { stale = true; } if (current?.wholeField) return ''; const index = c.exam().questions.findIndex(q => q.id === s.id), qItem = c.exam().questions[index], itemWord = qItem?.type === 'essay' ? 'Bài' : 'Câu', field = FIELD_LABELS[s.field] || 'Đề bài', part = Number.isInteger(s.index) ? ` · ${s.field === 'rubric' ? 'bước' : 'mục'} ${s.index + 1}` : ''; return `<div class="context-chip ${stale ? 'context-stale' : ''}"><span title="${esc(current.text)}"><b>${itemWord} ${index + 1} · ${esc(field)}${part}</b><small>${stale ? 'Đã đổi · bôi đen lại' : esc(current.text.slice(0, 95))}</small></span>${b('remove-context', '×', `data-index="${i}" aria-label="Gỡ ngữ cảnh ${i + 1}"`)}</div>`; }).filter(Boolean).join(''); chips.hidden = !markup; if (chips._markup !== markup) { chips.innerHTML = markup; chips._markup = markup; } syncTimePresetSelect(); }
function clearContext() { scopes = []; contextMuted = true; c.setSelection(null); getSelection()?.removeAllRanges(); $('.selection-ask')?.remove(); paintScopes(); }
function advanceScopes(previous) { scopes = previous.map(old => { const q = c.qget(old.id); if (!q) return null; if (old.wholeField) return refreshScope(c.exam(), old); const value = scopeValue(q, old), oldValue = old.fieldValue ?? old.text; const suffixLength = oldValue.length - old.end, end = value.length - suffixLength; return { ...old, version: q.v, end, text: value.slice(old.start, end), fieldValue: value }; }).filter(Boolean); contextMuted = false; if (scopes[0]) c.setSelected(scopes[0].id); c.setSelection(scopes[0] || null); }
function scrollConsentCardIntoView(body) {
    const card = body?.querySelector?.('.chat-consent-card');
    if (!card) return false;
    body.scrollTop = body.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            if (!body.isConnected) return;
            body.scrollTop = body.scrollHeight;
            card.scrollIntoView?.({ block: 'end', behavior: 'smooth' });
        });
    }
    return true;
}
function focusConsentCard() {
    openAI();
    const body = $('.assistant-body');
    const card = body?.querySelector?.('.chat-consent-card');
    if (card) {
        card.classList.remove('is-attention');
        void card.offsetWidth;
        card.classList.add('is-attention');
        clearTimeout(consentPulseTimer);
        consentPulseTimer = setTimeout(() => card.classList.remove('is-attention'), 1400);
        if (body) body.scrollTop = body.scrollHeight;
        card.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        (card.querySelector('[data-action="chat-consent-send"]') || card).focus?.();
    }
    c.toast('Bấm "Cho phép và gửi ngay" phía trên để bật AI cho đề này.');
}
export function formatAssistantSourceChipLabel(exam, doc) {
    if (!doc) return { text: '', fullTitle: '' };
    const docName = String(doc.name || 'Tài liệu').trim() || 'Tài liệu';
    const selectedNums = Array.isArray(exam?.assistantSourcePages?.[doc.id]) ? exam.assistantSourcePages[doc.id] : null;
    if (!selectedNums || !selectedNums.length) return { text: docName, fullTitle: docName };
    const selectedPages = selectedDocumentPages(exam, doc);
    const allPages = documentPages(doc);
    const titles = [];
    for (const page of selectedPages) {
        if (!page) continue;
        let lessonTitle = String(page.title || page.lesson || page.lessonTitle || page.label || '').trim();
        if (!lessonTitle && doc.catalog && typeof page.text === 'string') {
            const firstLine = page.text.split('\n')[0]?.trim() || '';
            if (/^Bài\s+\d+/i.test(firstLine)) lessonTitle = firstLine;
        }
        if (lessonTitle) titles.push(lessonTitle);
    }
    if (!titles.length) return { text: docName, fullTitle: docName };
    const isSpecificSelection = Boolean(doc.catalog || doc.personalLesson || selectedPages.length < allPages.length || titles[0] !== docName);
    if (!isSpecificSelection) return { text: docName, fullTitle: docName };
    const primary = titles.length === 1 ? titles[0] : `${titles[0]} (+${titles.length - 1} bài)`;
    const text = docName && !primary.includes(docName) ? `${primary} · ${docName}` : primary;
    const fullTitle = docName && !titles.join(', ').includes(docName) ? `${docName} · ${titles.join(', ')}` : titles.join(', ');
    return { text, fullTitle };
}
export function syncAssistantSourceChips(exam, root = typeof document !== 'undefined' ? document : null) {
    if (!root || !exam) return 0;
    syncComposeSourceSummary(exam,root);
    const docs = Array.isArray(exam.docs) ? exam.docs : [];
    let updated = 0;
    root.querySelectorAll('.assistant-sources .source-chip[data-doc]').forEach(chip => {
        const docId = chip.dataset?.doc;
        const doc = docs.find(d => d && d.id === docId);
        if (!doc) return;
        const label = formatAssistantSourceChipLabel(exam, doc);
        const badge = chip.querySelector('.source-channel-badge');
        if (badge) {
            const badgeHTML = badge.outerHTML;
            chip.innerHTML = `${badgeHTML} ${esc(label.text)}`;
        } else {
            chip.textContent = label.text;
        }
        chip.title = 'Mở xem nguồn: ' + label.fullTitle;
        updated++;
    });
    return updated;
}
function applyMobileKeyboardChatLayout(assistant, height) {
    if (!assistant || typeof assistant.querySelector !== 'function') return;
    const bodyEl = assistant.querySelector('.assistant-body');
    const composeEl = assistant.querySelector('.chat-compose');
    const compact = height > 0 && height <= 640;
    if (bodyEl?.style) {
        bodyEl.style.minHeight = compact ? '96px' : '';
        bodyEl.style.flex = compact ? '1 1 0' : '';
    }
    if (composeEl?.style) {
        composeEl.style.maxHeight = compact ? `${Math.max(140, Math.floor(height * 0.44))}px` : '';
        composeEl.style.overflowY = compact ? 'auto' : '';
    }
}
function syncDesktopAssistantOpenState(open) {
    if (typeof document !== 'undefined') {
        document.querySelectorAll?.('[data-action="toggle-ai"]')?.forEach(button => {
            button.setAttribute?.('aria-expanded', String(Boolean(open)));
            button.classList?.toggle?.('active', Boolean(open));
        });
        document.querySelector?.('[data-action="show-editor"]')?.classList?.toggle?.('active', !open);
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('mach:assistant-open-sync', { detail: { open: Boolean(open) } }));
    }
}
export function preserveMobileChatOnResize({
    prevWidth = lastViewportWidth,
    width = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 0,
    prevHeight = lastViewportHeight,
    height = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 0,
    workspace = typeof document !== 'undefined' ? document.querySelector('.workspace') : null,
    assistant = typeof document !== 'undefined' ? document.querySelector('aside.assistant') : null,
    wasOpen,
} = {}) {
    const isMobile = width > 0 && width <= 760;
    const wasDesktop = prevWidth > 760;
    const widthUnchanged = prevWidth > 0 && Math.abs(width - prevWidth) <= 2;
    const heightOnlyResize = isMobile && widthUnchanged && height !== prevHeight;
    if (isMobile && wasOpen === undefined && wasDesktop) {
        mobileChatOpenState = false;
        assistant?.classList?.remove('open');
        workspace?.classList?.remove('mobile-ai-view');
        workspace?.classList?.add('chat-hidden');
        syncDesktopAssistantOpenState(false);
        applyMobileKeyboardChatLayout(assistant, 0);
        lastViewportWidth = width;
        lastViewportHeight = height;
        return { keptOpen: false, heightOnlyResize: false };
    }
    const domOpen = Boolean(assistant?.classList?.contains('open') || workspace?.classList?.contains('mobile-ai-view'));
    const shouldStayOpen = Boolean(wasOpen !== undefined ? wasOpen : (domOpen || mobileChatOpenState));
    if (isMobile && shouldStayOpen) {
        mobileChatOpenState = true;
        workspace?.classList?.remove('chat-hidden', 'focus-mode');
        workspace?.classList?.add('mobile-ai-view');
        assistant?.classList?.add('open');
        if (typeof document !== 'undefined') {
            document.querySelector('[data-ux-action="mobile-show-editor"]')?.classList.remove('active');
            document.querySelector('.ux-view-tabs [data-action="toggle-ai"]')?.classList.add('active');
        }
        applyMobileKeyboardChatLayout(assistant, height);
    } else {
        if (!isMobile) {
            mobileChatOpenState = false;
            const desktopOpen = Boolean(assistant?.classList?.contains('open'));
            if (desktopOpen) workspace?.classList?.remove('chat-hidden');
            else workspace?.classList?.add('chat-hidden');
            workspace?.classList?.remove('mobile-ai-view');
            syncDesktopAssistantOpenState(desktopOpen);
        }
        applyMobileKeyboardChatLayout(assistant, 0);
    }
    lastViewportWidth = width;
    lastViewportHeight = height;
    return { keptOpen: isMobile && shouldStayOpen, heightOnlyResize };
}
let figureSelectionBound = false;
function bindFigureSelection() {
 if (figureSelectionBound) return;
 figureSelectionBound = true;
 const select = target => {
  const figure = target?.closest?.('.paper .geometry-figure');
  document.querySelectorAll('.paper .geometry-figure.is-selected-figure').forEach(node => { if(node!==figure)node.classList.remove('is-selected-figure'); });
  figure?.classList.add('is-selected-figure');
 };
 document.addEventListener('pointerdown', event => select(event.target));
 document.addEventListener('focusin', event => select(event.target));
 document.addEventListener('keydown', event => { if(event.key==='Escape')select(null); });
}
export function refreshWorkbench() { if (!c) return; bindFigureSelection(); mountChatFeedback($('aside.assistant'), { busy: busy || solutionTaskRunning(c.exam().id) }); mountProcessingDetails($('aside.assistant')); const body = $('.assistant-body'); if (body) { const bottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 80; const html = solutionTaskHTML(c.exam().id) + chatHTML(); if (body._chatMarkup !== html) { const position = body.scrollTop; body.innerHTML = html; body._chatMarkup = html; const showingWelcome = Boolean(body.querySelector('.assistant-welcome')) && !body.querySelector('.assistant-message,.msg'); if (showingWelcome) { body.scrollTop = 0; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (body.isConnected && body.querySelector('.assistant-welcome') && !body.querySelector('.assistant-message,.msg')) body.scrollTop = 0; }); } else if (!scrollConsentCardIntoView(body)) body.scrollTop = bottom ? body.scrollHeight : position; } } paintScopes(); paintAccount(); lockEditors(); document.querySelectorAll('#chat-form button[type=submit],[data-action=approve-plan],[data-action=reject-plan]').forEach(n => n.disabled = busy); document.querySelectorAll('.stop-ai-button,.early-stop-ai-button').forEach(n => { if (!n.closest('.ai-stage-actions')) n.remove(); }); const send = $('#chat-form button[type=submit]'); if (patchController && send) { send.hidden = true; send.insertAdjacentHTML('afterend', b('stop-ai', '■', 'class="stop-ai-button" aria-label="Dừng chờ đề xuất" title="Dừng chờ đề xuất"')); } else if (writeController && send) { send.hidden = true; send.insertAdjacentHTML('afterend', b('stop-ai', '■', `class="stop-ai-button" aria-label="Dừng soạn đề" title="Dừng soạn đề" ${activeJobId ? '' : 'disabled'}`)); } else if (busy && send) { send.hidden = true; send.insertAdjacentHTML('afterend', b('stop-ai', '■', 'class="stop-ai-button" aria-label="Dừng tác vụ" title="Dừng tác vụ"')); } else if (send) send.hidden = false; mountMatrixChat(c); refreshUsability(); syncAssistantSourceChips(c.exam()); }
function lockEditors() { setEditorsLocked(busy); document.querySelectorAll('.paper input,.paper textarea').forEach(n => n.disabled = busy); $('.paper')?.classList.toggle('ai-writing', busy); $('.writing-chip')?.remove(); if (busy) $('.paper-scroll')?.insertAdjacentHTML('afterbegin', '<div class="writing-chip" role="status">✧ Trợ lý AI đang viết vào đề… Đã khóa chỉnh sửa</div>'); }
export function mountWorkbench(context) {
    c = context; if (mountedExam !== c.exam().id) { mountedExam = c.exam().id; scopes = []; contextMuted = false; proposal = null; recovery = null; watchedJob = null; streamingState = null; pendingChatAction = null; clearTimeout(jobTimer); if (c.exam().activeAIJob) setTimeout(() => watchJob(c.exam().activeAIJob), 0); } ensureBlocks(c.exam()); const title = $('.header-title'); if (title?.tagName === 'BUTTON') { const input = document.createElement('input'); input.className = 'header-title'; input.maxLength = 180; input.value = c.exam().title; input.dataset.examField = 'title'; input.setAttribute('aria-label', 'Tên tài liệu'); title.replaceWith(input); } paintAccount();
    document.querySelectorAll('.question').forEach(el => { const q = c.qget(el.dataset.q); el.dataset.blockId = q.blockIds.stem; el.querySelector('.stem-editor')?.setAttribute('data-block-id', q.blockIds.stem); if (q.figure && !el.querySelector('.geometry-figure')) { const figure = document.createElement('figure'); figure.className = 'geometry-figure'; figure.tabIndex = 0; figure.setAttribute('aria-label','Chọn hình để sửa hoặc xóa'); figure.style.width = Math.min(700, Math.max(180, Number(q.figure.width) || 480)) + 'px'; figure.dataset.blockId = q.blockIds.figure; let svgHtml = ''; try { svgHtml = renderFigure(q.figure); } catch { svgHtml = '<p class="hint">Hình minh họa chưa hiển thị được; bấm Sửa hình hoặc Xóa để điều chỉnh.</p>'; } const editLbl = q.figure.kind === 'chart' ? 'Sửa biểu đồ' : (q.figure.kind === 'graph2d' || q.figure.kind === 'graph3d' ? 'Sửa đồ thị' : 'Sửa hình'); const capHtml = q.figure.caption ? `<span class="figure-caption-text">${richTextHTML(formatFigureCaptionForKatex(q.figure.caption))}</span>` : ''; figure.innerHTML = svgHtml + `<figcaption>${capHtml}${b('edit-figure', editLbl, `class="tiny-btn" data-id="${q.id}"`)}${b('delete-figure', 'Xóa', `class="tiny-btn" data-id="${q.id}"`)}</figcaption>`; el.querySelector('.question-assets')?.append(figure); } });
    if (c.exam().questions.length && !$('.document-summary')) { $('.paper').classList.remove('empty-paper'); $('.paper-footer')?.before(Object.assign(document.createElement('div'), { className: 'document-summary', textContent: 'Tổng điểm: ' + c.exam().questions.reduce((n, q) => n + (q.points || 0), 0).toLocaleString('vi-VN') })); }
    if (separateMarking(c.exam()) && !$('#marking-guide')) { const sec = $('.paper-section'); if (sec?.firstChild) sec.firstChild.textContent = 'PHẦN ĐỀ THI'; document.querySelectorAll('.question .essay-answer').forEach(n => n.remove()); if (!c.isTeacher?.()) document.querySelectorAll('.answer-area').forEach(n => n.remove()); const guide = document.createElement('section'); guide.id = 'marking-guide'; guide.className = 'marking-guide'; guide.dataset.blockId = c.exam().blockIds.marking; guide.innerHTML = `<h2>HƯỚNG DẪN CHẤM VÀ BIỂU ĐIỂM</h2><h3 id="marking-general">A. HƯỚNG DẪN CHUNG</h3><p>${esc(c.exam().markingGuidance || 'Chấm theo các bước nêu trong đáp án. Học sinh có cách giải khác đúng được điểm tương ứng. Làm tròn và đơn vị theo yêu cầu của từng bài.')}</p><h3 id="marking-table">B. ĐÁP ÁN VÀ THANG ĐIỂM</h3><table class="full-rubric-table"><thead><tr><th>Bài</th><th>Nội dung / lời giải</th><th>Điểm</th></tr></thead><tbody>${c.exam().questions.map((q, i) => `<tr><td rowspan="${(q.rubric?.length || 0) + 1}"><b>Bài ${i + 1}</b><br>(${Number(q.points ?? 0).toLocaleString('vi-VN')} điểm)</td><td class="read-formula"><div class="read-formula">${renderMarkdownKatexHTML(q.explanation)}</div><div class="rubric-guide-actions" contenteditable="false">${b('rubric', 'Điều chỉnh barem', `class="tiny-btn essay-guide-rubric-btn" data-id="${q.id}"`)}</div></td><td></td></tr>${(q.rubric || []).map(r => `<tr><td class="read-formula">${renderMarkdownKatexHTML(r.text)}</td><td>${r.points.toLocaleString('vi-VN')}</td></tr>`).join('')}`).join('')}</tbody></table>`; $('.paper-footer').before(guide); }
    const compose = $('.chat-compose'); if (compose && !$('#ai-consent')) compose.insertAdjacentHTML('beforeend', `<label class="compose-consent"><input id="ai-consent" type="checkbox" ${c.exam().aiConsent ? 'checked' : ''}> Cho phép gửi nội dung đến kết nối AI đã chọn</label>`); if (c.exam().fullExam && !$('#auto-update-answers')) compose.insertAdjacentHTML('beforeend', `<label class="compose-consent"><input id="auto-update-answers" type="checkbox" ${c.exam().autoUpdate !== false ? 'checked' : ''}> Tự cập nhật lời giải / barem sau sửa tay</label>`); $('#chat-input').value = drafts.get(c.exam().id) || ''; syncAssistantSourceChips(c.exam()); if (mobileChatOpenState && typeof innerWidth === 'number' && innerWidth <= 760) { preserveMobileChatOnResize({ wasOpen: true }); } refreshWorkbench(); if (!document.body.classList.contains('studio')) paginate();
    if (!initialized) { const EDITABLE_FOCUS_SELECTOR = '.tiptap,input,textarea,[contenteditable="true"],[contenteditable=""],.stem-editor,.rich-field-editor,math-field,.composer-shell'; initialized = true; lastViewportWidth = typeof innerWidth === 'number' ? innerWidth : 0; lastViewportHeight = typeof innerHeight === 'number' ? innerHeight : 0; window.addEventListener('resize', () => { preserveMobileChatOnResize(); }); window.visualViewport?.addEventListener('resize', () => { const vv = window.visualViewport; preserveMobileChatOnResize({ height: vv ? Math.round(vv.height) : innerHeight }); }); window.addEventListener('mach:mobile-chat-state', ev => { mobileChatOpenState = Boolean(ev?.detail?.open); if (mobileChatOpenState && typeof innerWidth === 'number' && innerWidth <= 760) applyMobileKeyboardChatLayout($('aside.assistant'), innerHeight); else applyMobileKeyboardChatLayout($('aside.assistant'), 0); }); document.addEventListener('click', ev => { const actEl = ev.target.closest?.('[data-action="toggle-chat"],[data-action="toggle-ai"],[data-ux-action="mobile-show-editor"],[data-action="design-workspace"]'); if (!actEl) return; setTimeout(() => { if (typeof innerWidth === 'number' && innerWidth <= 760) { mobileChatOpenState = Boolean($('aside.assistant')?.classList?.contains('open') || $('.workspace')?.classList?.contains('mobile-ai-view')); if (mobileChatOpenState) applyMobileKeyboardChatLayout($('aside.assistant'), innerHeight); else applyMobileKeyboardChatLayout($('aside.assistant'), 0); } else { mobileChatOpenState = false; applyMobileKeyboardChatLayout($('aside.assistant'), 0); } }, 0); }); window.addEventListener('mach:workspace-consent-saved', () => { if (statusInfo?.config?.fixedRouter) statusInfo.config.fixedRouter.workspaceAiConsent = true; }); document.addEventListener('editor-selection-changed', ev => { if (ev.detail?.origin === 'selection' || document.activeElement?.closest('.stem-editor,.rich-field-editor')) { scopes = []; contextMuted = false; const activeScopeId = c.currentScope?.()?.id; if (activeScopeId && c.getSelected?.() !== activeScopeId) c.setSelected?.(activeScopeId); else paintScopes(); } }); document.addEventListener('question-selected', () => { scopes = []; contextMuted = false; if ($('.assistant-body .assistant-welcome')) refreshWorkbench(); else paintScopes(); }); document.addEventListener('click', ev => { const draftCard = ev.target.closest?.('.telemetry-live-card[data-draft-question-ordinal]'); if (draftCard) { draftCard.closest('.telemetry-live-list')?.querySelectorAll('.telemetry-live-card').forEach(card => card.classList.toggle('is-selected-draft', card === draftCard)); } }); document.addEventListener('change', ev => { if (ev.target.id === 'chat-mode') { c.exam().aiChatMode = ev.target.value; c.persist(); } if (ev.target.id==='chat-time-preset') { applyTimePreset(ev.target.value); } if (ev.target.id === 'toggle-strict-teacher-only') { c.exam().strictTeacherOnly = Boolean(ev.target.checked); c.persist(); } if (ev.target.id === 'toggle-custom-source') { c.exam().curriculumMode = ev.target.checked ? 'custom_source' : 'gdpt2018'; c.persist(); } }); window.addEventListener('online', () => { if (c?.exam().activeAIJob) watchJob(c.exam().activeAIJob); }); document.addEventListener('input', ev => { if (ev.target.id === 'chat-input') drafts.set(c.exam().id, ev.target.value); if (ev.target.id === 'figure-spec') { if (ev.target.closest('.visual-figure-form')) return; const errEl = $('#figure-error'); try { const parsed = JSON.parse(ev.target.value); $('#figure-preview').innerHTML = renderFigure(parsed); if (errEl) errEl.textContent = ''; } catch (e) { if (errEl) errEl.textContent = e instanceof SyntaxError ? 'Thông số tọa độ hình chưa đúng cú pháp JSON. Kiểm tra dấu ngoặc hoặc bấm Đặt lại.' : figureErrorMessage(e); } } }); document.addEventListener('click', ev => { const presetBtn = ev.target.closest?.('.figure-preset-btn[data-figure-preset]'); if (!presetBtn) return; const form = presetBtn.closest('#figure-form'); if (!form || form.closest('.visual-figure-form')) return; const widthInput = form.querySelector('input[name="width"]'); const nextSpec = buildFigurePresetSpec(presetBtn.dataset.figurePreset, widthInput ? widthInput.value : 480); const specEl = form.querySelector('#figure-spec'); const previewEl = form.querySelector('#figure-preview'); const errEl = form.querySelector('#figure-error'); if (specEl) specEl.value = JSON.stringify(nextSpec, null, 2); if (previewEl) previewEl.innerHTML = renderFigure(nextSpec); if (errEl) errEl.textContent = ''; form.querySelectorAll('.figure-preset-btn').forEach(btn => btn.classList.toggle('is-active', btn === presetBtn)); }); document.addEventListener('change', ev => { if (ev.target.id === 'auto-update-answers') { c.exam().autoUpdate = ev.target.checked; c.persist(); } if (ev.target.id === 'ai-consent') { c.exam().aiConsent = ev.target.checked; c.persist(); } if (ev.target.id === 'doc-alignment') import('./editor.js').then(m => m.format(ev.target.value)); }); document.addEventListener('keydown', ev => { if (ev.defaultPrevented) return; if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !ev.target.closest?.(EDITABLE_FOCUS_SELECTOR) && !document.activeElement?.closest?.(EDITABLE_FOCUS_SELECTOR)) { ev.preventDefault(); if (!busy) c.act(ev.shiftKey ? 'redo' : 'undo'); } }); document.addEventListener('click', ev => { const section = ev.target.closest('.question'); if (section && !ev.target.closest('button,textarea,input,[contenteditable]')) c.setSelected(section.dataset.q); }); }
}
function paginate() { const paper = $('.paper'); if (!paper) return; paper.querySelectorAll('.page-separator').forEach(n => n.remove()); const max = 1123 * paper.offsetWidth / 794, children = [...paper.querySelectorAll(':scope>.question,:scope>.marking-guide')]; let next = max - 80; for (const child of children) { const top = child.offsetTop - paper.offsetTop; if (top + Math.min(child.offsetHeight, 180) > next) { const gap = document.createElement('div'); gap.className = 'page-separator'; gap.setAttribute('aria-label', 'Ngắt trang'); child.before(gap); next = top + max - 80; } } }
export async function initWorkbench(context) { c = context; await refreshAccount(); const copy = new URLSearchParams(location.search).get('copy'); if (copy) { try { const result = await api('/api/share/read/' + encodeURIComponent(copy)); if (!result?.allowCopy || !result?.exam) throw Error('Liên kết chỉ cho xem.'); const { exam: e, files } = prepareClonedSharedExam(result.exam, result.files, { answersIncluded: result.answersIncluded }); for (const [fid, dataUri] of Object.entries(files)) { if (typeof dataUri === 'string' && dataUri) await putStorage('file:' + fid, dataUri); } c.getState().exams.push(e); c.getState().current = e.id; await c.persist(); const targetPath = location.pathname.replace(/\/+$/, '') === '/home' ? '/' : location.pathname; const navState = { ...(history.state && typeof history.state === 'object' ? history.state : {}), examakerNavigation: { mode: 'workspace', examId: e.id } }; history.replaceState(navState, '', targetPath); if (c.getViewMode?.() === 'home' && typeof c.setViewMode === 'function') c.setViewMode('workspace'); else c.render(); } catch (e) { c.toast(e.message); } } await watchJob(c.exam().activeAIJob || null); }

function selectedSources(e) { const ids = e.assistantSources || []; return e.docs.filter(d => ids.includes(d.id)).flatMap(d => selectedDocumentPages(e, d).filter(p => p.text).map(p => ({ docId: d.id, page: p.number, location: d.name + ' · ' + sourcePageLabel(d, p.number), text: p.text }))); }
function findTargetExam(targetExamId = null) {
    const current = c?.exam?.();
    if (!targetExamId || current?.id === targetExamId) return current || null;
    return c?.getState?.()?.exams?.find(ex => ex?.id === targetExamId) || null;
}
function addMessage(role, text, extra = {}, targetExamId = null) {
    const target = findTargetExam(targetExamId);
    if (!target) return false;
    target.chat = Array.isArray(target.chat) ? target.chat : [];
    target.chat.push({ role, text, at: Date.now(), ...extra });
    c.persist?.();
    if (!targetExamId || c.exam?.()?.id === target.id) refreshWorkbench();
    return true;
}
function openAI() { document.querySelector('.workspace')?.classList.remove('chat-hidden', 'focus-mode'); document.querySelector('.assistant')?.classList.add('open'); if (typeof innerWidth === 'number' && innerWidth <= 760) { mobileChatOpenState = true; preserveMobileChatOnResize({ wasOpen: true }); } }
async function planRequest(text) { if (accountInfo?.localPoC) { await openMatrixChat(c, { request: text }); return; } startStageTimer('Hệ thống đang phân tích yêu cầu của bạn…'); try { const e = c.exam(), examId = e.id, result = await api('/api/assistant/plan', { text, exam: { subject: e.subject, grade: e.grade }, pending: e.aiClarification || null, sources: selectedSources(e), strictTeacherOnly: Boolean(e.strictTeacherOnly), curriculumMode: e.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018', matrix: e.matrixConfirmed ? e.matrix : null, consent: e.aiConsent }); if (result.kind === 'clarify') { e.aiClarification = result; addMessage('assistant', result.message, {}, examId); } else { e.aiClarification = null; e.aiPlan = result; addMessage('assistant', result.message, {}, examId); } await c.persist(); } finally { stopStageTimer(); busy = false; stage = ''; refreshWorkbench(); } }
async function writePlan() { const e = c.exam(), examId = e.id, plan = e.aiPlan; if (!plan) return; const planConsent = $('#plan-consent'); const consent = planConsent ? planConsent.checked : e.aiConsent; e.aiConsent = consent; if (!consent) { c.toast('Đánh dấu cho phép gửi nội dung đến kết nối AI trước khi soạn.'); return; } flushEditor(); await c.persist(); const original = snapshot(e); writeController = new AbortController(); activeJobId = null; cancelRequested = false; writtenCount = 0; stopStageTimer(); stageStartedAt = Date.now(); stageEvents = []; busy = true; stage = 'Đang soạn thảo nội dung đề thi…'; e.aiPlan = null; e.questions = []; e.fullExam = true; e.title = plan.title; e.subject = plan.subject; e.grade = plan.grade; e.minutes = plan.minutes; e.instructions = 'Thí sinh thực hiện theo yêu cầu của từng phần. Đề gồm ' + plan.slots.length + ' bài, tổng 10 điểm.'; c.render(); stageTimer = setInterval(updateStageClockDOM, 1000); let completed = false; try { const response = await fetch('/api/assistant/stream', { signal: writeController.signal, method: 'POST', headers: { 'Content-Type': 'application/json', ...workspaceHeaders() }, body: JSON.stringify({ plan, effort: e.aiEffort ?? 1, examId: e.id, revision: original.revision, sources: selectedSources(original), strictTeacherOnly: Boolean(e.strictTeacherOnly), curriculumMode: e.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018', consent }) }); if (!response.ok) { const result = await response.json(); throw await aiRequestError('/api/assistant/stream', result.error || 'Chưa bắt đầu được lần soạn.'); } const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = ''; try { while (true) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); let end; while ((end = buffer.indexOf('\n\n')) >= 0) { const record = buffer.slice(0, end); buffer = buffer.slice(end + 2); const type = record.match(/^event: (.+)$/m)?.[1], dataText = record.match(/^data: (.+)$/m)?.[1]; if (!type || !dataText) continue; const data = JSON.parse(dataText); if (type === 'job') { activeJobId = data.id; if (data.credits) { accountInfo = { ...accountInfo, credits: data.credits }; paintAccount(); } original.activeAIJob = data.id; e.activeAIJob = data.id; const working = snapshot(e); Object.assign(e, clone(original)); await c.persist(); Object.assign(e, working); } if (type === 'stage') { stage = data.text; refreshWorkbench(); } if (type === 'block') { writtenCount++; e.questions.push(data.question); ensureBlocks(e); if (c.exam().id === examId) { c.render(); document.getElementById('q-' + data.question.id)?.scrollIntoView({ block: 'nearest' }); } } if (type === 'error') { const err = await aiRequestError('/api/assistant/stream', data.message); if (data?.code !== undefined) err.code = data.code; throw err; } if (type === 'done') { completed = true; (c.getState().seenAIJobs ??= []).push(data.id); original.activeAIJob = null; Object.assign(e, clone(original)); stopStageTimer(); busy = false; const applyDone = target => { target.questions = data.questions; target.sample = false; target.fullExam = true; target.title = plan.title; target.subject = plan.subject; target.grade = plan.grade; target.minutes = plan.minutes; target.instructions = 'Đề gồm ' + data.questions.length + ' bài. Thí sinh thực hiện theo yêu cầu của từng phần.'; target.aiPlan = null; target.aiClarification = null; target.activeAIJob = null; }; if (c.exam().id === examId) { c.change('AI soạn toàn bộ đề theo cấu trúc đã duyệt', applyDone); addMessage('assistant', data.message, { undoRevision: c.exam().revision }, examId); accountInfo = { ...accountInfo, credits: data.credits }; c.render(); } else { applyDone(e); await c.persist(); addMessage('assistant', data.message, { undoRevision: e.revision }, examId); accountInfo = { ...accountInfo, credits: data.credits }; } } } } } finally { try { await reader?.cancel?.(); } catch {} } if (!completed) throw Error('Kết nối bị ngắt trước khi nhận đủ đề. Kết quả trên server có thể khôi phục khi tải lại.'); } catch (error) { Object.assign(e, clone(original)); if (cancelRequested) e.activeAIJob = null; stopStageTimer(); busy = false; stage = ''; if (c.exam().id === examId) c.render(); addMessage('assistant', cancelRequested ? 'Mình đã dừng lần soạn này và giữ nguyên bản đề trước đó. Tác vụ hiện tại trên máy chủ sẽ kết thúc rồi hoàn điểm.' : friendlyClientMessage(error), {}, examId); if (e.activeAIJob && !cancelRequested) try { const job = await api('/api/assistant/job?id=' + encodeURIComponent(e.activeAIJob)); if (job.status === 'complete') recovery = job; } catch { } } finally { stopStageTimer(); writeController = null; activeJobId = null; busy = false; stage = ''; refreshWorkbench(); await refreshAccount(); } }
async function requestEdit(text, intent, overrideScopes = null, autoApply = false) {
    if (accountInfo?.localPoC) autoApply = false; if (!flushEditor()) throw Error('Gõ xong chữ đang nhập rồi thử lại.'); await c.persist(); const e = ensureBlocks(c.exam()), selected = requestScopes(e, text, { scopes: overrideScopes || activeScopes(), fallback: null, muted: contextMuted, intent }).map(s => ({ ...s, fieldValue: scopeValue(e.questions.find(q => q.id === s.id), s) })); if (accountInfo?.localPoC && selected.some(s => { const type = e.questions.find(q => q.id === s.id)?.type; return !({ mcq: ['stem', 'options', 'answer', 'explanation', 'rubric'], essay: ['stem', 'explanation', 'rubric'], short: ['stem', 'answerText', 'explanation', 'rubric'], truefalse: ['stem', 'options', 'truthValues', 'explanation', 'rubric'] }[type] || []).includes(s.field); })) throw Error('Chọn đề bài, lời giải hoặc trường đáp án/barem phù hợp với dạng câu. Lượt này chưa sửa khối hình vẽ.'); scopes = clone(selected); contextMuted = false; const examId = e.id, revision = e.revision; const recent = e.chat.slice(0, e.chat.at(-1)?.role === 'user' && e.chat.at(-1)?.text === text ? -1 : undefined).slice(-6).map(m => ({ role: m.role, text: String(m.text).slice(0, 1800) })); const conversation = '\nMôn ' + e.subject + ' · Lớp ' + e.grade + '. Hội thoại gần đây chỉ để hiểu các từ như “câu vừa gợi ý”, không mở rộng phạm vi sửa: ' + JSON.stringify(recent); const controller = new AbortController(); patchController = controller; proposal = null; startStageTimer('Mình đang sửa đúng phần đã chọn và kiểm tra phần liên quan…'); try {
        const patchHeaders = accountInfo?.localPoC ? { 'X-PoC-Config': (await api('/api/config', undefined, {}, controller.signal)).fingerprint } : {}; let result, validated, feedback = ''; for (let attempt = 0; attempt < 2; attempt++) { result = await api('/api/assistant/patch', { exam: clone(e), effort: e.aiEffort ?? 1, scopes: selected, strictTeacherOnly: Boolean(e.strictTeacherOnly), curriculumMode: e.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018', request: text + conversation + '\nPhạm vi bắt buộc:\n' + scopeInstructions(e, selected) + (intent === 'verify' ? '\nChỉ thay lời giải, barem, đáp án hoặc hình khi cần; giữ nguyên đề và phương án.' : '') + feedback, consent: e.aiConsent }, patchHeaders, controller.signal); controller.signal.throwIfAborted(); if (c.exam().id !== examId || c.exam().revision !== revision) throw Error('Nội dung đã đổi trong lúc AI xử lý. Kết quả chưa được áp dụng.'); try { validated = validateEdits(e, result, selected, validateMath); break; } catch (error) { if (attempt === 1) throw error; feedback = '\nĐề xuất trước sai phạm vi: ' + error.message + '. Giữ nguyên các chữ, ô và bước ngoài phạm vi, trả lại đầy đủ các trường cần thay.'; stage = 'Mình đang điều chỉnh đề xuất để giữ nguyên phần ngoài vùng chọn…'; refreshWorkbench(); } }
        const current = blocksOf(e); const edits = validated.edits.filter(edit => !contentEqual(edit.field, current.find(b => b.id === edit.blockId)?.content, edit.content)); if (!edits.length) { addMessage('assistant', 'Không có thay đổi nội dung cần áp dụng trong phần đang chọn.', {}, examId); return; } proposal = { ...result, edits, message: validated.message, examId, revision, scopes: clone(selected) }; accountInfo = { ...accountInfo, credits: result.credits }; if (autoApply) { const pending = proposal; applyEdits(clone(e), pending.edits, { richTransform: reconcileEditorRich }); proposal = null; stopStageTimer(); busy = false; c.change('Tự đồng bộ lời giải và barem sau sửa tay', target => applyEdits(target, pending.edits, { richTransform: reconcileEditorRich })); advanceScopes(pending.scopes); addMessage('assistant', 'Mình đã cập nhật lời giải và barem theo nội dung bạn vừa sửa.', { undoRevision: c.exam().revision }, examId); c.render(); }
    } finally { stopStageTimer(); patchController = null; busy = false; stage = ''; refreshWorkbench(); if (!controller.signal.aborted) await refreshAccount(); }
}
function currentProposal() { if (!proposal || proposal.examId !== c.exam().id || proposal.revision !== c.exam().revision) throw Error('Nội dung đã đổi. Hãy yêu cầu một đề xuất mới.'); return proposal; }
async function confirmOnServer(result) {
    startStageTimer('Đang lưu đề xuất sửa…');
    try {
        await api('/api/exams/' + encodeURIComponent(result.examId) + '/edits/' + encodeURIComponent(result.confirmationId) + '/confirm', {});
        const fresh = await getWorkspace('state', { requireRemote: true });
        Object.assign(c.getState(), fresh); proposal = null;
        $('#dialog').close(); advanceScopes(result.scopes); c.render(); c.toast('Đã chấp nhận đề xuất · có thể bấm Hoàn tác để quay lại.');
    } catch (error) { c.toast('Chưa đồng bộ đề xuất sửa. ' + friendlyClientMessage(error)); }
    finally { stopStageTimer(); busy = false; stage = ''; refreshWorkbench(); }
}
function showDiff() {
    const result = currentProposal(), e = c.exam(), current = blocksOf(e);
    const fieldNames = { stem: 'Đề bài', data: 'Dữ kiện', explanation: 'Lời giải', rubric: 'Thang điểm', figure: 'Hình vẽ', options: 'Phương án', answer: 'Đáp án trắc nghiệm', answerText: 'Đáp án ngắn', truthValues: 'Đáp án đúng–sai' };
    const touchedIds = new Set(result.edits.map(edit => edit.questionId).filter(Boolean));
    const affectedLabels = [...new Set(result.edits.map(edit => fieldNames[edit.field] || 'Nội dung'))];
    const untouched = Math.max(0, e.questions.length - touchedIds.size);
    const summaryHTML = `<div class="diff-impact-summary" role="status"><b>Sửa ${touchedIds.size || result.edits.length} câu · Giữ nguyên ${untouched} câu còn lại</b><div class="diff-impact-pills">${affectedLabels.map(label => `<span class="pill">${esc(label)}</span>`).join('')}</div></div>`;
    c.modal('Xem thay đổi trước khi áp dụng', `${summaryHTML}<div class="block-diffs">${result.edits.map(edit => { const old = current.find(b => b.id === edit.blockId); return `<article><b>Bài ${e.questions.findIndex(q => q.id === edit.questionId) + 1} · ${esc(fieldNames[edit.field] || 'Nội dung')}</b><div class="diff diff-side-by-side"><div class="diff-col"><span class="diff-col-label">Bản gốc hiện tại</span><del>${diffContentHTML(edit.field, old?.content)}</del></div><div class="diff-col"><span class="diff-col-label">Đề xuất thay đổi</span><ins>${diffContentHTML(edit.field, edit.content)}</ins></div></div></article>`; }).join('')}</div><div class="modal-foot">${b('discard-block-patch', '✕ Bỏ đề xuất')}${b('undo-from-diff', '↶ Hoàn tác bước trước', `class="ghost"${e.undo?.length ? '' : ' disabled'}`)}${b('apply-block-patch', '✓ Chấp nhận đề xuất', 'class="primary"')}</div>`);
}
const WORKFLOW_LABELS = { draft: 'Dự thảo', reviewed: 'Đã rà soát', approved: 'Bản duyệt', printed: 'Bản đã in' };
const librarySearchCache = new WeakMap();
export function examLibrarySearchText(e) {
    if (!e || typeof e !== 'object') return '';
    const sig = `${e.revision || 0}\0${e.updated || 0}\0${e.title || ''}\0${e.subject || ''}\0${e.grade || ''}\0${e.school || ''}\0${(e.questions || []).map(q => `${q?.id || ''}:${q?.v || 0}:${(q?.stem || '').length}:${(q?.explanation || '').length}`).join(',')}`;
    const hit = librarySearchCache.get(e);
    if (hit && hit.sig === sig) return hit.text;
    const text = stripVietnameseDiacritics([
        e.title, e.subject, e.grade ? 'lop ' + e.grade : '', e.school, e.department, e.instructions,
        ...(e.questions || []).flatMap(q => [q?.stem, q?.topic, q?.explanation, ...(q?.options || []), ...(q?.rubric || []).map(r => r?.text)]),
    ].filter(Boolean).join(' '));
    librarySearchCache.set(e, { sig, text });
    return text;
}
export function filterAndSortLibraryExams(exams, filters = {}) {
    const list = Array.isArray(exams) ? [...exams] : [];
    const qTokens = stripVietnameseDiacritics(filters.q || '').split(/\s+/).filter(Boolean);
    const subj = stripVietnameseDiacritics(filters.subject || '');
    const grade = String(filters.grade ?? '').trim();
    const status = String(filters.status ?? '').trim();
    const filtered = list.filter(e => {
        if (!e || typeof e !== 'object') return false;
        if (subj && stripVietnameseDiacritics(e.subject || '') !== subj) return false;
        if (grade && String(e.grade ?? '').trim() !== grade) return false;
        if (status && (e.workflowStatus || 'draft') !== status) return false;
        if (qTokens.length) {
            const hay = examLibrarySearchText(e);
            if (!qTokens.every(tok => hay.includes(tok))) return false;
        }
        return true;
    });
    const sortBy = filters.sort || 'updated';
    filtered.sort((a, b) => {
        if (sortBy === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'vi-VN');
        if (sortBy === 'questions') return (b.questions?.length || 0) - (a.questions?.length || 0);
        return (Number(b.updated) || 0) - (Number(a.updated) || 0);
    });
    return filtered;
}
export function moveExamsToTrash(state, ids) {
    const targetIds = new Set((ids || []).filter(Boolean));
    if (!state || !targetIds.size) return 0;
    state.exams = Array.isArray(state.exams) ? state.exams : [];
    state.trash = Array.isArray(state.trash) ? state.trash : [];
    const moved = [];
    const kept = [];
    for (const item of state.exams) {
        if (targetIds.has(item.id)) {
            moved.push({ ...clone(item), deletedAt: Date.now() });
        } else kept.push(item);
    }
    if (!moved.length) return 0;
    state.exams = kept;
    if (!state.exams.length) {
        const fallback = blank(moved[0]?.subject || 'Toán', state.prefs || [], state.teacherProfile || null);
        state.exams.push(fallback);
        state.current = fallback.id;
    } else if (!state.exams.some(e => e.id === state.current)) {
        state.current = state.exams[0].id;
    }
    const seen = new Set(state.trash.map(t => t.id));
    for (const m of moved) {
        if (!seen.has(m.id)) { state.trash.unshift(m); seen.add(m.id); }
    }
    return moved.length;
}
export function restoreExamsFromTrash(state, ids) {
    const targetIds = new Set((ids || []).filter(Boolean));
    if (!state || !targetIds.size) return 0;
    state.exams = Array.isArray(state.exams) ? state.exams : [];
    state.trash = Array.isArray(state.trash) ? state.trash : [];
    const restored = [];
    const remaining = [];
    for (const item of state.trash) {
        if (targetIds.has(item.id)) {
            const copy = clone(item);
            delete copy.deletedAt;
            copy.updated = Date.now();
            restored.push(copy);
        } else remaining.push(item);
    }
    if (!restored.length) return 0;
    state.trash = remaining;
    const existingIds = new Set(state.exams.map(e => e.id));
    for (const item of restored) {
        if (existingIds.has(item.id)) item.id = uid();
        state.exams.push(item);
        existingIds.add(item.id);
    }
    return restored.length;
}
function selectedLibraryIds() {
    const state = c?.getState?.();
    const validList = libraryTab === 'trash' ? (state?.trash || []) : (state?.exams || []);
    const validSet = new Set(validList.map(x => x.id));
    return [...librarySelectedIds].filter(id => validSet.has(id));
}
function updateLibraryBatchBar() {
    const count = selectedLibraryIds().length;
    const master = $('#library-select-all');
    const boxes = [...document.querySelectorAll('.wb-library-select')];
    const checked = boxes.filter(box => box.checked).length;
    if (master) { master.checked = boxes.length > 0 && checked === boxes.length; master.indeterminate = checked > 0 && checked < boxes.length; master.disabled = !boxes.length; }
    document.querySelectorAll('[data-action="library-batch-duplicate"],[data-action="library-batch-export"],[data-action="library-batch-delete"],[data-action="library-batch-restore"],[data-action="library-batch-purge"]').forEach(btn => {
        btn.disabled = !count;
        btn.hidden = !count;
    });
}
let libraryFilterTimer = null;
function renderLibraryCards() {
    clearTimeout(libraryFilterTimer);
    const container = $('.wb-library'); if (!container) return;
    container.dataset.view = libraryViewMode;
    container.classList.toggle('is-trash', libraryTab === 'trash');
    document.querySelectorAll('[data-library-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.libraryView === libraryViewMode)));
    const state = c.getState();
    const curId = c.exam()?.id;
    const filters = {
        q: $('#library-filter')?.value || '',
        subject: $('#library-subject-filter')?.value || '',
        grade: $('#library-grade-filter')?.value || '',
        status: $('#library-status-filter')?.value || '',
        sort: $('#library-sort')?.value || 'updated',
    };
    const activeList = state.exams || [];
    const trashList = state.trash || [];
    const activeBadge = $('#library-tab-active-count'); if (activeBadge) activeBadge.textContent = String(activeList.length);
    const trashBadge = $('#library-tab-trash-count'); if (trashBadge) trashBadge.textContent = String(trashList.length);
    const sourceList = libraryTab === 'trash' ? trashList : activeList;
    const shown = filterAndSortLibraryExams(sourceList, filters);
    container.innerHTML = (libraryViewMode === 'list' ? '<div class="wb-list-heading"><span aria-hidden="true"></span><span>Tên đề</span><span>Môn</span><span>Lớp</span><span aria-hidden="true"></span></div>' : '') + shown.map(e => {
        const wf = e.workflowStatus || 'draft';
        const wfLabel = WORKFLOW_LABELS[wf] || WORKFLOW_LABELS.draft;
        const actionButtons = libraryTab === 'trash'
            ? `${b('restore-trashed-exam', 'Khôi phục', `class="primary" data-id="${esc(e.id)}"`)}${b('purge-trashed-exam', 'Xóa hẳn', `class="danger" data-id="${esc(e.id)}"`)}`
            : `<details class="library-card-menu q-more-actions"><summary aria-label="Thao tác đề ${esc(e.title)}" title="Thao tác đề">⋮</summary><div class="library-card-menu-items" popover="auto">${b('open-exam',libraryMenuIcon('open-exam')+'<span>Mở</span>',`data-id="${esc(e.id)}"`)}${b('library-rename',libraryMenuIcon('library-rename')+'<span>Đổi tên</span>',`data-id="${esc(e.id)}"`)}${b('library-share',libraryMenuIcon('library-share')+'<span>Chia sẻ lên cộng đồng</span>',`data-id="${esc(e.id)}"`)}${b('delete-exam',libraryMenuIcon('delete-exam')+'<span>Xóa</span>',`data-id="${esc(e.id)}" class="danger"`)}</div></details>`;
        const dateLabel = libraryTab === 'trash' && e.deletedAt ? 'Đã xóa ' + new Date(e.deletedAt).toLocaleDateString('vi-VN') : new Date(e.updated || Date.now()).toLocaleDateString('vi-VN');
        const preview = `<span data-preview-exam="${esc(e.id)}" aria-hidden="true"><span>Đang tải bản xem trước…</span></span>`;
        return `<article class="wb-library-card ${libraryTab === 'trash' ? 'is-trash' : ''} ${e.id === curId && libraryTab !== 'trash' ? 'is-current' : ''}" data-exam-id="${esc(e.id)}">
   ${libraryTab === 'trash' ? `<div class="wb-exam-preview" aria-label="Bản xem trước ${esc(e.title)}">${preview}</div>` : `<button type="button" class="wb-exam-preview" data-action="library-open-preview" data-id="${esc(e.id)}" aria-label="Mở bản xem trước ${esc(e.title)}">${preview}</button>`}
   <label class="wb-library-check"><input type="checkbox" class="wb-library-select" data-id="${esc(e.id)}" aria-label="Chọn đề ${esc(e.title)}" ${librarySelectedIds.has(e.id) ? 'checked' : ''}></label>
   <div class="wb-library-info"><b><span data-inline-title="${esc(e.id)}" contenteditable="plaintext-only" role="textbox" tabindex="0" aria-label="Đổi tên đề" title="Bấm để đổi tên">${esc(e.title)}</span>${e.id === curId && libraryTab !== 'trash' ? ' <span class="pill wb-current-pill">Đang mở</span>' : ''} <span class="pill wb-wf-pill" data-wf="${esc(wf)}">${esc(wfLabel)}</span></b><small>${esc(e.subject)} ${esc(e.grade)} · ${e.questions.length} bài · ${dateLabel}</small></div>
   <span class="wb-list-subject">${esc(e.subject)}</span><span class="wb-list-grade">Lớp ${esc(e.grade)}</span><div class="buttons">${actionButtons}</div>
  </article>`;
    }).join('');
    const status = $('#library-status');
    const emptyAll = libraryTab === 'trash' ? 'Thùng rác hiện đang trống.' : 'Chưa có đề nào trong kho.';
    const message = shown.length ? '' : (sourceList.length ? 'Không tìm thấy đề phù hợp.' : emptyAll);
    if (status && status.textContent !== message) status.textContent = message;
    container.querySelectorAll('.library-card-menu').forEach(menu=>{
      const trigger=menu.querySelector('summary'),popup=menu.querySelector('[popover]');
      let closeOnClick=false;
      trigger.addEventListener('pointerdown',()=>{closeOnClick=popup.matches(':popover-open');});
      popup.addEventListener('toggle',()=>{const open=popup.matches(':popover-open');trigger.setAttribute('aria-expanded',String(open));if(!open)menu.open=false;});
      trigger.setAttribute('aria-expanded','false');
      trigger.onclick=event=>{
        event.preventDefault();event.stopPropagation();
        if(closeOnClick||popup.matches(':popover-open')){closeOnClick=false;if(popup.matches(':popover-open'))popup.hidePopover();menu.open=false;return;}
        closeOnClick=false;
        menu.open=true;popup.showPopover();
        const rect=trigger.getBoundingClientRect(),bounds=popup.getBoundingClientRect();
        popup.style.left=Math.max(8,Math.min(rect.right-bounds.width,innerWidth-bounds.width-8))+'px';
        popup.style.top=(rect.bottom+8+bounds.height<=innerHeight-8?rect.bottom+8:Math.max(8,rect.top-bounds.height-8))+'px';
      };
      popup.addEventListener('click',event=>{if(event.target.closest('[data-action]'))popup.hidePopover();});
    });
    if (libraryViewMode === 'list' && libraryTab !== 'trash') {
      container.querySelectorAll('.wb-library-card').forEach(card => {
        card.tabIndex = 0;
        card.setAttribute('aria-label', 'Mở đề ' + (sourceList.find(e => e.id === card.dataset.examId)?.title || ''));
        const open = () => { const trigger = document.createElement('button'); trigger.dataset.id = card.dataset.examId; void c.act('open-exam', trigger); };
        card.addEventListener('click', event => {
          if (event.target.closest('button,input,select,textarea,label,summary,details,a,[contenteditable]')) return;
          if (window.getSelection()?.toString()) return;
          open();
        });
        card.addEventListener('keydown', event => {
          if (event.target === card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); open(); }
        });
      });
    }
    updateLibraryBatchBar();
    bindInlineTitles(container, id => sourceList.find(e => e.id === id), () => c.persist(), c.toast);
    observeLibraryPreviews(container, shown);
}
function filterLibrary() { clearTimeout(libraryFilterTimer); libraryFilterTimer = setTimeout(() => { if (($('.wb-library')?.closest('#library-page') || $('.wb-library')?.closest('dialog')?.open)) renderLibraryCards(); }, 120); }
async function persistAndShowLibrary(tabName, toastMsg = '', afterPersist = null) {
    afterPersist?.();
    showLibrary(tabName);
    if (toastMsg) c.toast(toastMsg);
    try {
        await c.persist();
    } catch (err) {
        showLibrary(tabName);
        throw err;
    }
}
let libraryPreviewObserver = null, libraryPreviewGeneration = 0, libraryOpenGeneration = 0;
const libraryPreviewCache = new Map();
function libraryPreviewSignature(e) {
    const qs = (e?.questions || []).slice(0, 4);
    return `${e?.id || ''}\0${e?.revision || 0}\0${e?.updated || 0}\0${e?.title || ''}\0${e?.school || ''}\0${e?.subject || ''}\0${e?.grade || ''}\0${e?.minutes || ''}\0${(e?.instructions || '').length}\0${e?.questions?.length || 0}\0${qs.map(q => `${q?.id || ''}:${q?.v || 0}:${(q?.stem || '').length}:${(q?.options || []).join('|').length}`).join(',')}`;
}
export function libraryPreviewHTML(e, sig = libraryPreviewSignature(e)) {
    const cached = libraryPreviewCache.get(sig);
    if (cached !== undefined) return cached;
    const previewSchool = sanitizeLibraryThumbnailSchool(e.school);
    const html = `<div class="wb-exam-paper"><header><b>${esc(previewSchool)}</b><div><strong>${esc(e.title || 'Đề thi mới')}</strong><p>Môn: ${esc(e.subject)} · Lớp ${esc(e.grade)} · ${esc(e.minutes || 45)} phút</p></div></header><hr><p>${richTextHTML(e.instructions || '')}</p>${(e.questions || []).slice(0, 4).map((q, i) => `<section><b>Câu ${i + 1}.</b> ${richTextHTML(q.stem || '')}${q.options?.length ? `<div class="wb-preview-options">${q.options.map((o, j) => `<div><b>${String.fromCharCode(65 + j)}.</b> ${richTextHTML(o)}</div>`).join('')}</div>` : ''}</section>`).join('') || '<p>Đề chưa có câu hỏi.</p>'}</div>`;
    if (libraryPreviewCache.size >= 160) {
        const oldest = libraryPreviewCache.keys().next().value;
        if (oldest !== undefined) libraryPreviewCache.delete(oldest);
    }
    libraryPreviewCache.set(sig, html);
    return html;
}
function observeLibraryPreviews(container, exams) {
    libraryPreviewObserver?.disconnect();
    const generation = ++libraryPreviewGeneration;
    if (libraryViewMode === 'list') return;
    const byId = new Map(exams.map(e => [e.id, e]));
    const queue = []; let queued = false;
    const scheduleNext = (delayMs = 0) => {
        if (queued || !queue.length) return;
        queued = true;
        requestAnimationFrame(() => setTimeout(loadNext, delayMs));
    };
    const loadNext = () => {
        queued = false;
        if (generation !== libraryPreviewGeneration || !container.isConnected) return;
        let renderedUncached = 0, renderedCached = 0;
        while (queue.length && renderedUncached < 1 && renderedCached < 6) {
            const node = queue.shift();
            if (!node?.isConnected) continue;
            const e = byId.get(node.dataset.previewExam);
            if (!e) continue;
            const sig = libraryPreviewSignature(e);
            const wasCached = libraryPreviewCache.has(sig);
            node.innerHTML = libraryPreviewHTML(e, sig);
            if (wasCached) renderedCached++;
            else renderedUncached++;
        }
        if (queue.length) scheduleNext(renderedUncached ? 8 : 0);
    };
    libraryPreviewObserver = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) {
            libraryPreviewObserver.unobserve(entry.target); queue.push(entry.target);
        }
        scheduleNext(0);
    }, {root: container, rootMargin: '80px'});
    container.querySelectorAll('[data-preview-exam]').forEach(node => libraryPreviewObserver.observe(node));
}
function syncLibraryFilterSelectOptions(state) {
    const allKnown = [...(state?.exams || []), ...(state?.trash || [])];
    const subjects = [...new Set(allKnown.map(e => e?.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi-VN'));
    const grades = [...new Set(allKnown.map(e => String(e?.grade || '').trim()).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    const subjSel = document.getElementById('library-subject-filter');
    if (subjSel) {
        const prev = subjSel.value;
        subjSel.innerHTML = `<option value="">Tất cả môn</option>${subjects.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}`;
        if ([...subjSel.options].some(o => o.value === prev)) subjSel.value = prev;
    }
    const gradeSel = document.getElementById('library-grade-filter');
    if (gradeSel) {
        const prev = gradeSel.value;
        gradeSel.innerHTML = `<option value="">Tất cả lớp</option>${grades.map(g => `<option value="${esc(g)}">Lớp ${esc(g)}</option>`).join('')}`;
        if ([...gradeSel.options].some(o => o.value === prev)) gradeSel.value = prev;
    }
}
async function openLibraryWithoutWaitingForSync() {
    const generation = ++libraryOpenGeneration;
    librarySelectedIds.clear(); showLibrary('active');
    const root = $('.wb-library'), state = c.getState();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 60)));
    try { await c.whenWorkspaceSaved?.(); } catch { return; }
    const epoch = c.getSaveEpoch?.();
    const canApply = () => generation === libraryOpenGeneration && root?.isConnected && (root.closest('#library-page') || root.closest('dialog')?.open) && c.getState() === state && c.getSaveEpoch?.() === epoch;
    if (!canApply()) return;
    const res = await syncLatestRemoteStateIfClean({canApply});
    if (!res.updated || !canApply()) return;
    const prevCur = state.current;
    const prevCurRev = (state.exams || []).find(e => e?.id === prevCur)?.revision;
    Object.assign(state, res.value);
    if (!Array.isArray(res.value.trash)) state.trash = [];
    if (prevCur && state.exams.some(e => e.id === prevCur)) state.current = prevCur;
    const nextCurRev = (state.exams || []).find(e => e?.id === state.current)?.revision;
    if (prevCur !== state.current || prevCurRev !== nextCurRev) {
        c.render();
    }
    if (!root.isConnected) return;
    syncLibraryFilterSelectOptions(state);
    renderLibraryCards();
}
function showLibrary(tab = libraryTab || 'active') {
    libraryTab = tab === 'trash' ? 'trash' : 'active';
    const state = c.getState();
    const activeExams = state.exams || [];
    const trashExams = state.trash || [];
    const allKnown = [...activeExams, ...trashExams];
    const subjects = [...new Set(allKnown.map(e => e.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi-VN'));
    const grades = [...new Set(allKnown.map(e => String(e.grade || '').trim()).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    const conflictBanner = hasStateConflict()
        ? `<div class="alert" role="alert" data-library-conflict-banner>Kho đề vừa có thay đổi ở cửa sổ khác — hãy chọn bản để tiếp tục trước khi thao tác kho đề. <button type="button" class="primary tiny-btn" data-action="save-conflict">Chọn bản để tiếp tục</button></div>`
        : '';
    const viewControls = `<div class="wb-library-view library-inline-view" role="group" aria-label="Chế độ xem kho đề"><button type="button" data-library-view="grid" aria-label="Dạng thẻ" title="Dạng thẻ" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg></button><button type="button" data-library-view="list" aria-label="Dạng danh sách" title="Dạng danh sách" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/></svg></button></div>`;
    const batchButtons = libraryTab === 'trash'
        ? `${b('library-batch-restore', 'Khôi phục', 'class="primary" disabled hidden')}${b('library-batch-purge', 'Xóa vĩnh viễn', 'class="danger" disabled hidden')}`
        : `${b('library-batch-duplicate', libraryMenuIcon('duplicate-question'), 'class="library-batch-icon" title="Nhân bản bộ đã chọn" aria-label="Nhân bản bộ đã chọn" disabled hidden')}${b('library-batch-export', libraryMenuIcon('export'), 'class="library-batch-icon" title="Tải bản sao các đề đã chọn" aria-label="Tải bản sao các đề đã chọn" disabled hidden')}${b('library-batch-delete', libraryMenuIcon('delete-exam'), 'class="library-batch-icon danger" title="Chuyển vào thùng rác" aria-label="Chuyển vào thùng rác" disabled hidden')}`;
    c.modal('Kho đề của tôi', `${conflictBanner}<div class="wb-library-toolbar"><input id="library-filter" aria-label="Tìm trong kho đề" placeholder="Tìm tên đề, môn, lớp, lời giải, câu hỏi (không dấu)…"></div><div class="library-filter-row"><div class="wb-library-filters"><select id="library-subject-filter" aria-label="Lọc theo môn"><option value="">Tất cả môn</option>${subjects.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select><select id="library-grade-filter" aria-label="Lọc theo lớp"><option value="">Tất cả lớp</option>${grades.map(g => `<option value="${esc(g)}">Lớp ${esc(g)}</option>`).join('')}</select><select id="library-status-filter" aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option><option value="draft">Dự thảo</option><option value="reviewed">Đã rà soát</option><option value="approved">Bản duyệt</option><option value="printed">Bản đã in</option></select><select id="library-sort" aria-label="Sắp xếp đề"><option value="updated">Sửa gần đây</option><option value="title">Tên A–Z</option><option value="questions">Nhiều câu nhất</option></select></div>${viewControls}</div><div class="wb-library-tabs" role="tablist" aria-label="Phân loại kho đề"><button type="button" role="tab" aria-selected="${libraryTab === 'active'}" class="${libraryTab === 'active' ? 'active' : ''}" data-action="library-tab" data-tab="active"><span>Đang sử dụng (<span id="library-tab-active-count">${activeExams.length}</span>)</span></button><button type="button" role="tab" aria-selected="${libraryTab === 'trash'}" class="${libraryTab === 'trash' ? 'active' : ''}" data-action="library-tab" data-tab="trash">${libraryMenuIcon('delete-exam')}<span>Thùng rác (<span id="library-tab-trash-count">${trashExams.length}</span>)</span></button><div class="wb-library-batch"><input type="checkbox" id="library-select-all" aria-label="Chọn tất cả đề đang hiển thị" title="Chọn tất cả đề đang hiển thị">${batchButtons}</div></div><div class="wb-library"></div><div id="library-status" role="status"></div>`);
    renderLibraryCards();
    const root = $('#library-page .modal-body') || $('#dialog .modal-body');
    $('#library-filter')?.addEventListener('input', filterLibrary);
    root?.querySelectorAll('[data-library-view]').forEach(button => button.addEventListener('click', () => { libraryViewMode = button.dataset.libraryView === 'list' ? 'list' : 'grid'; renderLibraryCards(); }));
    root?.addEventListener('change', ev => {
        if (ev.target.id === 'library-select-all') {
            root.querySelectorAll('.wb-library-select').forEach(box => { box.checked = ev.target.checked; if (box.dataset.id) { if (box.checked) librarySelectedIds.add(box.dataset.id); else librarySelectedIds.delete(box.dataset.id); } });
            updateLibraryBatchBar();
        }
        else if (ev.target.classList.contains('wb-library-select')) { const id = ev.target.dataset.id; if (id) { if (ev.target.checked) librarySelectedIds.add(id); else librarySelectedIds.delete(id); } updateLibraryBatchBar(); }
        else if (['library-subject-filter', 'library-grade-filter', 'library-status-filter', 'library-sort'].includes(ev.target.id)) renderLibraryCards();
    });
}
function showAccount(initialMode='login'){if(!accountInfo?.user&&(accountInfo?.authEnabled||accountInfo?.teamMode)){const target=initialMode==='register'?'/login?mode=register':'/login';location.assign(target);return;}if(accountInfo?.user){openAuthModal(c,{accountInfo,onAuthChange:async()=>{await refreshAccount();}});return;}if(accountInfo?.localPoC&&!accountInfo?.user){c.modal('Dữ liệu trên máy',`<p>Các đề và tài liệu của thầy cô được lưu trực tiếp trên máy đang chạy ứng dụng.</p><p>Chọn Xuất đề → Sao lưu toàn bộ để giữ bản sao dự phòng.</p>`);return;}location.assign(initialMode==='register'?'/login?mode=register':'/login');}
export function confirmSuggestedActionModalHTML(act,e){
 const preview=buildSuggestedActionPreview(act,e);
 if(preview.kind==='propose_questions'){
  const items=(preview.questions.length?preview.questions:[{stem:act.summary||act.title||'Câu hỏi đề xuất từ Trợ lý',type:'mcq',options:['Phương án A','Phương án B','Phương án C','Phương án D'],answer:0}]);
  const willRebalance=Math.abs(examPointsTotalP100(e)-1000)<=1;
  return `<div class="chat-confirm-preview" data-kind="propose_questions"><p><b>Sẽ thêm ${items.length} câu hỏi mới vào cuối đề</b> (chưa lưu cho đến khi thầy cô bấm xác nhận bên dưới).${willRebalance?' Hệ thống sẽ tự cân lại tỉ lệ điểm toàn đề về tổng 10 điểm.':''}</p><div class="chat-preview-list">${items.slice(0,5).map((item,i)=>`<article class="choice-card"><b>Câu đề xuất ${i+1} (${esc(item.type||'mcq')})</b><p>${richTextHTML(String(item.stem||''))}</p>${Array.isArray(item.options)&&item.options.length?`<small>${item.options.slice(0,6).map((o,oi)=>`${String.fromCharCode(65+oi)}. ${richTextHTML(String(o??''))}`).join(' · ')}</small>`:''}</article>`).join('')}${items.length>5?`<p class="hint">Và ${items.length-5} câu hỏi khác…</p>`:''}</div><div class="modal-foot">${b('close-top-modal','Hủy')}${b('confirm-chat-action','✓ Xác nhận thêm vào đề','class="primary"')}</div></div>`;
 }
 if(preview.kind==='propose_patch'){
  const q=preview.targetQ,p=preview.patch||{};
  const beforeStem=q?.stem||'',afterStem=(typeof p.stem==='string'&&p.stem.trim())?p.stem:(typeof p.replacement==='string'&&p.replacement.trim()?p.replacement:beforeStem);
  const beforeExpl=q?.explanation||'',afterExpl=(typeof p.explanation==='string'&&p.explanation.trim())?p.explanation:beforeExpl;
  return `<div class="chat-confirm-preview" data-kind="propose_patch"><p><b>Đề xuất chỉnh sửa Câu ${preview.ordinal}</b> — xem trước thay đổi trước khi áp dụng:</p><div class="diff diff-side-by-side"><div class="diff-col"><span class="diff-col-label">Hiện tại</span><div>${richTextHTML(beforeStem)}${beforeExpl?`<p class="hint">${richTextHTML(beforeExpl.slice(0,220))}</p>`:''}</div></div><div class="diff-col"><span class="diff-col-label">Sau khi áp dụng</span><div>${richTextHTML(afterStem)}${afterExpl?`<p class="hint">${richTextHTML(afterExpl.slice(0,220))}</p>`:''}</div></div></div><div class="modal-foot">${b('close-top-modal','Hủy')}${b('confirm-chat-action','✓ Xác nhận áp dụng bản sửa','class="primary"')}</div></div>`;
 }
 if(preview.kind==='propose_matrix'){
  const rows=preview.rows||[];
  return `<div class="chat-confirm-preview" data-kind="propose_matrix"><p><b>Đề xuất cập nhật Ma trận đề (${rows.length} dòng)</b> — bấm xác nhận để nạp vào ma trận và mở trình chỉnh ma trận:</p><table class="full-rubric-table"><thead><tr><th>Chủ đề</th><th>Số câu / tỉ trọng</th></tr></thead><tbody>${rows.slice(0,8).map(r=>`<tr><td>${esc(r.topic||r.name||'Chủ đề')}</td><td>${esc(String(r.count??r.total??r.points??''))}</td></tr>`).join('')}</tbody></table><div class="modal-foot">${b('close-top-modal','Hủy')}${b('confirm-chat-action','✓ Xác nhận nạp ma trận','class="primary"')}</div></div>`;
 }
 return `<div class="chat-confirm-preview"><p>${esc(preview.summary||'Xác nhận áp dụng đề xuất từ Trợ lý AI?')}</p><div class="modal-foot">${b('close-top-modal','Hủy')}${b('confirm-chat-action','✓ Xác nhận áp dụng','class="primary"')}</div></div>`;
}
export async function handleWorkbenchAction(action,node){
 if(action==='library-share'){
  const state=c.getState(),target=state.exams.find(e=>e.id===node.dataset.id);if(!target)return true;
  if(c.exam?.()?.id===target.id&&!c.flushEditor())return true;
  await openSharing(c,api,{localPoC:accountInfo?.localPoC,sharedSnapshots:accountInfo?.sharedSnapshots,teamMode:accountInfo?.teamMode,examId:target.id,presetCommunity:true});
  return true;
 }
 if(action==='library-rename'){
  const id=node.dataset.id,target=c.getState().exams.find(e=>e.id===id);if(!target)return true;
  c.modal('Đổi tên đề',`<form id="library-rename-form"><label>Tên đề<input name="title" maxlength="300" required value="${esc(target.title)}"></label><div class="modal-foot"><button class="primary" type="submit">Lưu tên</button></div></form>`);
  document.querySelector('#library-rename-form').onsubmit=async event=>{event.preventDefault();event.stopPropagation();const title=event.currentTarget.elements.title.value.trim();if(!title)return;const current=c.getState().exams.find(e=>e.id===id);if(!current)return;current.title=title;current.updated=Date.now();current.revision=(Number(current.revision)||0)+1;await c.persist();showLibrary('active');};return true;
 }
if(busy&&!['toggle-ai','toggle-chat','credits','stop-ai','early-stop-ai','set-time-preset','copy-chat-msg'].includes(action)){c.toast('AI đang viết vào đề. Chờ hoàn tất để tránh xung đột.');return true;}switch(action){case 'copy-chat-msg':{const msg=c.exam().chat[Number(node.dataset.msgIndex)];const text=String(msg?.text||'');if(!text){c.toast('Không có nội dung để sao chép.');return true;}try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);else{const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.opacity='0';document.body.append(ta);ta.select();document.execCommand('copy');ta.remove();}const prev=node.textContent;node.textContent='✓ Đã chép';setTimeout(()=>{if(node.isConnected)node.textContent=prev;},1500);c.toast('Đã sao chép phản hồi trợ lý.');}catch{c.toast('Không thể tự sao chép. Hãy chọn văn bản và nhấn Ctrl+C.');}return true;}case 'set-time-preset':{applyTimePreset(node.dataset.preset||'standard');return true;}case 'early-stop-ai':{const jobId=activeJobId||c.exam()?.activeAIJob||'current';try{await api('/api/assistant/early-stop',{id:jobId});}catch{}c.toast('Đã yêu cầu chốt sớm các câu đã đạt kiểm tra');return true;}case 'apply-chat-questions':case 'apply-chat-patch':case 'apply-chat-matrix':{const e=c.exam(),msgIndex=Number(node.dataset.msgIndex),actionIndex=Number(node.dataset.actionIndex),msg=e.chat[msgIndex],act=msg?.suggestedActions?.[actionIndex];if(!act)return true;if(action==='apply-chat-patch'&&!e.questions?.length)throw validationError('Chưa có câu hỏi trong đề để áp dụng bản sửa.');pendingChatAction={examId:e.id,msgIndex,actionIndex,kind:act.kind||''};c.modal('Xác nhận thay đổi từ Trợ lý AI',confirmSuggestedActionModalHTML(act,e));return true;}case 'confirm-chat-action':{const pending=pendingChatAction;if(!pending||pending.examId!==c.exam().id)throw validationError('Đề xuất không còn hợp lệ.');const e=c.exam(),msg=e.chat[pending.msgIndex],act=msg?.suggestedActions?.[pending.actionIndex];if(!act)throw validationError('Không tìm thấy đề xuất cần xác nhận.');pendingChatAction=null;const kind=act.kind||(pending.kind);if(kind==='propose_questions'){const rawList=Array.isArray(act.questions)&&act.questions.length?act.questions:Array.isArray(act.data?.questions)&&act.data.questions.length?act.data.questions:act.stem?[act]:[{stem:act.summary||act.title||msg?.text||'Câu hỏi đề xuất từ Trợ lý',type:'mcq',options:['Phương án A','Phương án B','Phương án C','Phương án D'],answer:0,explanation:'Giáo viên rà soát lại nội dung câu hỏi và đáp án.'}];let rebalanced=false;c.change('Nhận câu hỏi từ Trợ lý chat',target=>{const beforeTotalP100=examPointsTotalP100(target);const addedIds=[];for(const item of rawList){const qType=['mcq','truefalse','short','essay'].includes(item.type)?item.type:'mcq';const rawOpts=Array.isArray(item.options)?item.options.map(String):[];const opts=qType==='mcq'?(rawOpts.length>=2?rawOpts.slice(0,6):['','','','']):qType==='truefalse'?Array.from({length:4},(_,k)=>rawOpts[k]??''):[];const tfVals=qType==='truefalse'?(Array.isArray(item.truthValues)&&item.truthValues.length===4?item.truthValues.map(v=>typeof v==='boolean'?v:null):[null,null,null,null]):[];const mcqAns=qType==='mcq'&&Number.isInteger(item.answer)&&item.answer>=0&&item.answer<opts.length?item.answer:null;const ansText=String(item.answerText||'');const ansKnown=qType==='essay'?false:qType==='short'?Boolean(ansText.trim()):qType==='truefalse'?tfVals.every(v=>typeof v==='boolean'):(item.answerKnown??(mcqAns!==null));const newQId=uid();addedIds.push(newQId);target.questions.push({id:newQId,v:1,type:qType,stem:String(item.stem||'Câu hỏi đề xuất từ Trợ lý'),options:opts,answer:qType==='mcq'?mcqAns:null,answerKnown:ansKnown,answerText:ansText,truthValues:tfVals,explanation:String(item.explanation||''),rubric:Array.isArray(item.rubric)?item.rubric:[],points:Number(item.points)||1,topic:String(item.topic||target.matrix?.[0]?.topic||'Chủ đề mới'),level:Number.isInteger(item.level)?item.level:1,...generatedSourceFields(item,target),solutionSteps:Array.isArray(item.solutionSteps)?item.solutionSteps:[],check:null});}rebalanced=rebalanceExamPointsToTen(target,{beforeTotalP100,addedIds});ensureBlocks(target);});act.appliedRevision=c.exam().revision;if(msg)msg.undoRevision=c.exam().revision;$('#dialog')?.close();await c.persist();c.render();c.toast(rebalanced?'Đã thêm câu hỏi và tự cân lại điểm về tổng 10 điểm · có thể bấm Hoàn tác.':'Đã xác nhận đưa câu hỏi vào đề · có thể bấm Hoàn tác.');return true;}if(kind==='propose_patch'){const patch=act.patch||act.question||act.data||act;const ord=Number(act.questionNumber||act.ordinal||patch.questionNumber||patch.ordinal||0);const targetQ=(act.questionId&&e.questions.find(q=>q.id===act.questionId))||(ord>=1&&e.questions[ord-1])||(c.getSelected?.()&&c.qget(c.getSelected()))||e.questions[0];if(!targetQ)throw validationError('Chưa có câu hỏi trong đề để áp dụng bản sửa.');const qIndex=e.questions.indexOf(targetQ)+1;c.change('Áp dụng bản sửa Câu '+qIndex+' từ Trợ lý chat',target=>{const q=target.questions.find(item=>item.id===targetQ.id);if(!q)return;if(typeof patch.stem==='string'&&patch.stem.trim()){q.stem=patch.stem;q.richDoc=null;q.runs=null;}else if(typeof patch.replacement==='string'&&patch.replacement.trim()){q.stem=patch.replacement;q.richDoc=null;q.runs=null;}if(Array.isArray(patch.options)&&patch.options.length){q.options=patch.options.map(String);q.optionDocs=null;}if(Number.isInteger(patch.answer))q.answer=patch.answer;if(typeof patch.answerText==='string')q.answerText=patch.answerText;if(Array.isArray(patch.truthValues))q.truthValues=patch.truthValues.map(Boolean);if(typeof patch.explanation==='string'&&patch.explanation.trim()){q.explanation=patch.explanation;q.explanationDoc=null;}if(Array.isArray(patch.rubric))q.rubric=patch.rubric;touch(q);ensureBlocks(target);});act.appliedRevision=c.exam().revision;if(msg)msg.undoRevision=c.exam().revision;$('#dialog')?.close();await c.persist();c.render();c.toast(`Đã áp dụng bản sửa Câu ${qIndex} · có thể bấm Hoàn tác.`);return true;}if(kind==='propose_matrix'){const rows=Array.isArray(act.matrix)&&act.matrix.length?act.matrix:Array.isArray(act.rows)&&act.rows.length?act.rows:Array.isArray(act.data?.matrix)&&act.data.matrix.length?act.data.matrix:e.matrix;c.change('Nạp ma trận đề xuất từ Trợ lý chat',target=>{if(Array.isArray(rows)&&rows.length)target.matrix=clone(rows);target.matrixConfirmed=false;});act.appliedRevision=c.exam().revision;if(msg)msg.undoRevision=c.exam().revision;$('#dialog')?.close();await c.persist();if(typeof c.showMatrix==='function')c.showMatrix();else await c.act('matrix');return true;}return true;}case 'chat-followup':{const prompt=node.dataset.prompt||'',input=$('#chat-input');if(input&&prompt){input.value=prompt;drafts.set(c.exam().id,prompt);input.dispatchEvent(new Event('input',{bubbles:true}));if(!busy&&!matrixChatRunning(c))$('#chat-form')?.requestSubmit();else input.focus();}return true;}case 'retry-chat-msg':case 'retry-chat-deep':{const msg=c.exam().chat[Number(node.dataset.msgIndex)];const prompt=String(msg?.retryPrompt||'').trim();if(!prompt){c.toast('Không có yêu cầu gốc để gửi lại.');return true;}if(action==='retry-chat-deep')applyTimePreset('deep');const input=$('#chat-input');if(input){input.value=prompt;drafts.set(c.exam().id,prompt);}openAI();$('#chat-form')?.requestSubmit();return true;}case 'chat-consent-send':{const e=c.exam();e.aiConsent=true;e.chat=(e.chat||[]).filter(m=>!m?.needsAIConsent);const consent=$('#ai-consent');if(consent)consent.checked=true;const input=$('#chat-input');if(input&&!input.value.trim()&&drafts.get(e.id))input.value=drafts.get(e.id);await c.persist();refreshWorkbench();$('#chat-form')?.requestSubmit();return true;}case 'stop-ai':{if(chatController){chatController.abort(Error('Đã dừng yêu cầu trả lời.'));return true;}if(patchController){patchController.abort(Error('Đã dừng chờ đề xuất sửa. Bạn có thể gửi lại yêu cầu.'));return true;}if(writeController){cancelRequested=true;if(activeJobId)await api('/api/assistant/cancel',{id:activeJobId});writeController.abort();}return true;}case 'load-workshop-sample':{const tplKey=node.dataset.templateId||node.dataset.subject||'';const e=workshopSample(tplKey,c.getState().prefs,c.getState().teacherProfile);ensureBlocks(e);c.getState().exams.push(e);c.getState().current=e.id;c.setTab('outline');if(e.questions[0]?.id)c.setSelected?.(e.questions[0].id);const dlg=$('#dialog');if(dlg?.open)dlg.close();await c.persist();c.render();c.toast('Đã mở mẫu đề: '+e.title);return true;}case 'load-reference-exam':case 'load-ai-demo':{const demo=await api(action==='load-reference-exam'?'/assets/reference-exam.json':'/assets/demo-ai-exam.json');const e=blank(demo.subject,c.getState().prefs);Object.assign(e,{title:demo.title,grade:demo.grade,minutes:demo.minutes,questions:demo.questions,instructions:demo.instructions||'Thí sinh trình bày lời giải cho từng bài. Các phương trình được xét trên tập số thực.',fullExam:true,sample:true,chat:[{role:'assistant',text:demo.note}],layout:{font:'Times New Roman',fontSize:15}});ensureBlocks(e);c.getState().exams.push(e);c.getState().current=e.id;c.setTab('outline');await c.persist();c.render();return true;}case 'template-frame':{const cur=c.exam();const subject=String(node.dataset.subject||cur?.subject||'Toán').trim()||'Toán';const profile=profileFor(subject);const baseProfile={...(c.getState().teacherProfile||{}),...(node.dataset.grade||cur?.grade?{grade:String(node.dataset.grade||cur?.grade)}:{})};const e=blank(subject,c.getState().prefs,baseProfile);const period=String(node.dataset.period||'Giữa học kỳ').trim();e.title=`Đề ${period} — ${subject}${e.grade?' '+e.grade:''}`;e.minutes=Number(node.dataset.minutes)||90;e.fullExam=true;e.instructions='Thí sinh trình bày lời giải cho từng bài.';e.layout={font:'Times New Roman',fontSize:15,...(e.layout||{})};e.chat=[];const topics=profile.topics?.length?profile.topics:['Kiến thức nền tảng','Hiểu và vận dụng','Bài tập tổng hợp'];e.questions=Array.from({length:5},(_,idx)=>{const topic=topics[idx%topics.length];return {id:uid(),v:1,type:'essay',stem:'',points:2,options:[],answer:null,answerKnown:false,truthValues:[],explanation:'',rubric:[],topic,level:1,source:null};});ensureBlocks(e);c.getState().exams.push(e);c.getState().current=e.id;c.setTab('outline');await c.persist();c.render();return true;}case 'local-poc-sample':{const sample=await api('/api/poc/sample');const e=blank(sample.subject,[]);e.title='Đề mẫu '+sample.subject+' · Ngữ liệu tự viết';e.aiInstructions=sample.instructions||'';e.grade=sample.grade;e.matrix=sample.matrix;e.matrixConfirmed=true;const id=uid();e.docs=[{id,name:'Ngữ liệu '+sample.subject+' · Nhóm tự viết',kind:'text',version:1,text:sample.text,pages:[{number:1,text:sample.text}]}];e.assistantSources=[id];c.getState().exams.push(e);c.getState().current=e.id;await c.persist();c.render();await openMatrixChat(c);return true;}case 'local-matrix':await openMatrixChat(c);return true;case 'generate':if(accountInfo?.localPoC){await openMatrixChat(c);return true;}openAI();$('#chat-input').value='Soạn đề Toán lớp 9 tuyển sinh, 5 bài tự luận, có hình và barem.';drafts.set(c.exam().id,$('#chat-input').value);$('#chat-input').focus();return true;case 'ask-selection':{const scope=c.currentScope();if(scope){scopes=[refreshScope(c.exam(),scope)];contextMuted=false;}$('.selection-ask')?.remove();openAI();paintScopes();$('#chat-input').focus();return true;}case 'ask-formula-ai':{const scope=scopeForFormula(node.dataset.editorKey||node.dataset.id,node.dataset.latex,node.dataset.pos);if(!scope)throw validationError('Chọn lại công thức trong nội dung để hỏi AI.');scopes=[scope];contextMuted=false;closeFloating();openAI();paintScopes();$('#chat-input').focus();return true;}case 'remove-context':{if(scopes.length)scopes.splice(Number(node.dataset.index),1);if(!scopes.length)clearContext();else paintScopes();return true;}case 'discard-block-patch':{const discarded=proposal;proposal=null;$('#dialog').close();refreshWorkbench();if(accountInfo?.localPoC&&discarded?.confirmationId)await api('/api/exams/'+encodeURIComponent(discarded.examId)+'/edits/'+encodeURIComponent(discarded.confirmationId)+'/discard',{});return true;}case 'approve-plan':await writePlan();return true;case 'reject-plan':{const plan=c.exam().aiPlan;c.modal('Chỉnh phương án đề',`<form id="revise-plan-form"><label>Yêu cầu cấu trúc mới</label><textarea name="text" rows="4">${esc(plan.request)}</textarea><div class="modal-foot"><button class="primary" type="submit">Đề xuất lại cấu trúc</button></div></form>`);return true;}case 'show-block-diff':showDiff();return true;case 'apply-block-patch':{const result=currentProposal(),exam=c.exam();if(accountInfo?.localPoC&&result.confirmationId){await confirmOnServer(result);return true;}applyEdits(clone(exam),result.edits,{richTransform:reconcileEditorRich});proposal=null;c.change('AI sửa các phần được chọn và nội dung phụ thuộc',e=>applyEdits(e,result.edits,{richTransform:reconcileEditorRich}));const revision=exam.revision;$('#dialog').close();advanceScopes(result.scopes);refreshWorkbench();c.toast('Đã chấp nhận đề xuất · có thể bấm Hoàn tác để quay lại.');try{await c.persist();}catch(error){c.toast('Chưa đồng bộ đề xuất sửa. '+friendlyClientMessage(error));return true;}if(c.exam()===exam)addMessage('assistant',result.message,{undoRevision:revision},exam.id);return true;}case 'undo-from-diff':proposal=null;$('#dialog').close();await c.act('undo');return true;case 'undo-ai':if(c.exam().revision!==Number(node.dataset.revision))throw validationError('Đề đã có thay đổi mới hơn. Mở Lịch sử để chọn phiên bản cần khôi phục.');await c.act('undo');return true;case 'recover-ai':{(c.getState().seenAIJobs??=[]).push(recovery.id);const e=clone(c.exam());e.id=uid();e.title=recovery.plan.title+' — Khôi phục';e.subject=recovery.plan.subject;e.grade=recovery.plan.grade;e.minutes=recovery.plan.minutes;e.questions=recovery.questions;e.fullExam=true;e.sample=false;e.aiPlan=null;e.aiClarification=null;e.instructions='Đề gồm '+recovery.questions.length+' câu/bài, tổng 10 điểm.';e.history=[];e.undo=[];e.redo=[];e.revision=1;e.chat=[];e.activeAIJob=null;c.getState().exams.push(e);c.getState().current=e.id;recovery=null;await c.persist();c.render();return true;}case 'library':{void openLibraryWithoutWaitingForSync().catch(error=>c.toast(error.message));return true;}case 'library-tab':librarySelectedIds.clear();showLibrary(node.dataset.tab||'active');return true;case 'duplicate-exam':{const original=c.getState().exams.find(e=>e.id===node.dataset.id),copy=duplicateExam(original);c.getState().exams.push(copy);await persistAndShowLibrary();return true;}case 'clone-exam-target':{const original=c.getState().exams.find(e=>e.id===node.dataset.id);if(!original)throw validationError('Không tìm thấy đề cần nhân bản.');c.modal('Nhân bản cho lớp / năm mới',`<form id="clone-exam-target-form" data-id="${esc(original.id)}"><label>Tên đề mới</label><input name="title" value="${esc(original.title)}" required maxlength="180"><div class="grid2"><div><label>Lớp mới</label><input name="grade" value="${esc(original.grade||'')}" required maxlength="40" placeholder="Ví dụ: 9A hoặc 10"></div><div><label>Năm học / đợt thi</label><input name="schoolYear" value="" maxlength="40" placeholder="Ví dụ: 2026–2027"></div></div><div class="modal-foot">${b('library','Quay lại kho đề')}<button class="primary" type="submit">Tạo bản sao &amp; mở đề</button></div></form>`);return true;}case 'library-select-all':{const boxes=[...document.querySelectorAll('.wb-library-select')];const allChecked=boxes.length>0&&boxes.every(x=>x.checked);boxes.forEach(x=>{x.checked=!allChecked;if(x.dataset.id){if(x.checked)librarySelectedIds.add(x.dataset.id);else librarySelectedIds.delete(x.dataset.id);}});updateLibraryBatchBar();return true;}case 'library-batch-duplicate':{const ids=selectedLibraryIds();if(!ids.length)return true;let copied=0;for(const id of ids){const orig=c.getState().exams.find(e=>e.id===id);if(!orig)continue;c.getState().exams.push(duplicateExam(orig));copied++;}await persistAndShowLibrary('active',`Đã nhân bản ${copied} đề.`);return true;}case 'library-batch-export':{const ids=new Set(selectedLibraryIds());const chosen=(c.getState().exams||[]).filter(e=>ids.has(e.id));if(!chosen.length)return true;const payload={format:'tro-ly-soan-de-batch',version:1,savedAt:new Date().toISOString(),exams:clone(chosen)};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(blob),download:'Bo-de-da-chon.json'});a.click();URL.revokeObjectURL(a.href);c.toast(`Đã tải bản sao của ${chosen.length} đề.`);return true;}case 'library-batch-delete':{const ids=selectedLibraryIds();if(!ids.length)return true;const moved=moveExamsToTrash(c.getState(),ids);librarySelectedIds.clear();await persistAndShowLibrary('active',`Đã chuyển ${moved} đề vào thùng rác.`,()=>c.render());return true;}case 'restore-trashed-exam':{const count=restoreExamsFromTrash(c.getState(),[node.dataset.id]);if(count){await persistAndShowLibrary('trash','Đã khôi phục đề về Kho đề.');}return true;}case 'library-batch-restore':{const ids=selectedLibraryIds();const count=restoreExamsFromTrash(c.getState(),ids);if(count){librarySelectedIds.clear();await persistAndShowLibrary('trash',`Đã khôi phục ${count} đề về Kho đề.`);}return true;}case 'purge-trashed-exam':{const state=c.getState();state.trash=(state.trash||[]).filter(t=>t.id!==node.dataset.id);await persistAndShowLibrary('trash','Đã xóa hẳn khỏi thùng rác.');return true;}case 'library-batch-purge':{const ids=new Set(selectedLibraryIds());if(!ids.size)return true;const state=c.getState();const before=(state.trash||[]).length;state.trash=(state.trash||[]).filter(t=>!ids.has(t.id));librarySelectedIds.clear();await persistAndShowLibrary('trash',`Đã xóa hẳn ${before-state.trash.length} đề khỏi thùng rác.`);return true;}case 'team-invite':c.modal('Mời thành viên',`<form id="team-invite-form"><p>Lời mời dùng một lần trong 24 giờ, chỉ dành cho email này.</p><label>Email thành viên<input name="email" type="email" required maxlength="254" autocomplete="off"></label><div class="modal-foot"><button class="primary" type="submit">Tạo lời mời</button></div></form>`);return true;case 'account':showAccount('login');return true;case 'account-register':showAccount('register');return true;case 'logout':{const csrf=readCsrfCookie()||accountInfo?.csrfToken||'';await api('/api/account/logout',{},csrf?{'X-CSRF-Token':csrf}:{});if(accountInfo?.teamMode){location.replace('/login');}else{await refreshAccount();c.toast('Đã đăng xuất.');}return true;}case 'credits':c.modal('Hạn mức sử dụng AI',`<p><b>${accountInfo?.credits?.balance??1000} lượt quy đổi</b> còn lại.</p><p>Đây là hạn mức dùng thử tại máy để ước lượng chi phí, không phải tiền và không phải số dư API nhà cung cấp.</p><div class="credit-ledger">${(accountInfo?.credits?.ledger||[]).slice(-10).reverse().map(r=>`<p>${r.delta>0?'+':''}${r.delta} · ${esc(r.reason)}</p>`).join('')}</div>`);return true;case 'community-exams':captureAssistantSourceDraft($('#assistant-source-form'),c.exam()?.id);await openCommunity(c,api);return true;case 'community-clone':await cloneCommunityExam(c,api,node);return true;case 'community-source':await attachCommunitySource(c,api,node);return true;case 'share':await openSharing(c,api,{...(accountInfo||{}),...(node?.dataset?.examId?{examId:node.dataset.examId}:{})});return true;case 'copy-share':{try{await navigator.clipboard.writeText(node.dataset.url||$('#share-url').value);c.toast('Đã sao chép liên kết.');}catch{(node.closest('.shared-link-row')?.querySelector('input')||$('#share-url'))?.select();c.toast('Nhấn Ctrl+C để sao chép.');}return true;}case 'revoke-share':await api('/api/share/revoke',{token:node.dataset.token});await openSharing(c,api,{...(accountInfo||{}),...(node?.dataset?.examId?{examId:node.dataset.examId}:{})});c.toast('Đã thu hồi liên kết.');return true;case 'geometry':case 'edit-figure':{const q=c.qget(node.dataset.id||c.getSelected());if(!q)throw validationError('Chọn một bài để chèn hình.');const initialSpec=q.figure||triangleFigure();const presetButtons=FIGURE_PRESET_ITEMS.map(item=>`<button type="button" class="tiny-btn figure-preset-btn" data-figure-preset="${item.id}">${esc(item.label)}</button>`).join('');c.modal('Sửa hình từ mô tả tọa độ',`<form id="figure-form" data-id="${q.id}" data-version="${q.v}"><p>Chọn nhanh mẫu hình phổ biến bên dưới hoặc mở phần nâng cao để điều chỉnh tọa độ các điểm.</p><div class="figure-presets-bar" role="group" aria-label="Mẫu hình học nhanh">${presetButtons}</div><details class="figure-advanced"><summary>Chỉnh thông số tọa độ nâng cao</summary><textarea id="figure-spec" name="spec" rows="11" spellcheck="false">${esc(JSON.stringify(initialSpec,null,2))}</textarea></details><p id="figure-error" role="alert"></p><div id="figure-preview">${renderFigure(initialSpec)}</div><label>Độ rộng hình (px)</label><input name="width" type="number" min="180" max="700" value="${q.figure?.width||480}"><div class="modal-foot"><button class="primary" type="submit">Lưu hình</button></div></form>`);return true;}case 'scroll-marking':document.getElementById(node.dataset.target||'marking-guide')?.scrollIntoView({block:'start',behavior:'smooth'});return true;default:return false;}}
export async function handleWorkbenchSubmit(form) {
    if (form.id === 'chat-form') { const text = $('#chat-input').value.trim(); if (!text || busy || matrixChatRunning(c)) return true; if (!flushEditor()) { c.toast('Gõ xong chữ đang nhập rồi thử lại.'); return true; } const e = c.exam(), examId = e.id, mode = $('#chat-mode')?.value || e.aiChatMode || 'auto', context = activeScopes(), isLocalPoC = !!accountInfo?.localPoC; const pureMatrix = text.length < 40 && !/\?/.test(text) && (isMatrixRequest(text) || /^(?:mở|lập)\s+ma\s*trận(?:\s+(?:đề|này|mới))?[.!\s]*$/iu.test(text.normalize('NFC'))); const pureCreate = !/\?/.test(text) && intentOf(text, context) === 'create'; const effectiveAutoPilot = isLocalPoC && mode === 'auto' && !statusInfo?.fixture && isAutoPilotEnabled(statusInfo?.config?.fixedRouter?.autoPilot) !== false; const workspaceConsent = Boolean(statusInfo?.config?.fixedRouter?.workspaceAiConsent); e.aiConsent = Boolean($('#ai-consent')?.checked || workspaceConsent); e.aiChatMode = mode; if (!e.aiConsent && !(isLocalPoC && mode === 'auto' && (pureMatrix || pureCreate))) { drafts.set(examId, text); if (!e.chat.at(-1)?.needsAIConsent) addMessage('assistant', 'Cho phép gửi yêu cầu và phần nội dung đang chọn đến kết nối AI đã cấu hình để tiếp tục.', { needsAIConsent: true }, examId); else focusConsentCard(); return true; } const turnId = uid(); const turnSelectedSources = buildTurnSelectedSources(e); const turnSourcesSnapshot = normalizeTurnSourceRefs(turnSelectedSources); const effectiveSourceSendConsent = typeof e.sourceSendConsent === 'boolean' ? e.sourceSendConsent : Boolean(e.aiConsent); drafts.set(examId, ''); $('#chat-input').value = ''; addMessage('user', text, { turnId, sources: turnSourcesSnapshot }, examId); let success = false; try { if (isLocalPoC && mode === 'auto' && pureMatrix) { await openMatrixChat(c); success = true; return true; } if (effectiveAutoPilot && pureCreate && !pureMatrix) { await runAutoCreateExam(c, text, { consentGiven: Boolean(e.aiConsent || workspaceConsent), saveWorkspaceConsent: false, onOpenManualMatrix: (ctx, p) => openMatrixChat(ctx, { request: p, manual: true }) }); success = true; return true; } if (e.aiPlan && /^(?:có|đồng ý|ok|được|yes)[.!\s]*$/iu.test(text)) { await writePlan(); success = true; return true; } const inferred = intentOf(text, context), intent = mode === 'ask' ? 'explain' : mode === 'edit' ? 'edit' : inferred; if (mode === 'auto' && (e.aiClarification || pureCreate)) { await planRequest(text); success = true; return true; } const shouldPatch = mode === 'edit' || ((intent === 'edit' || intent === 'verify') && (context.length > 0 || !isLocalPoC || (e.questions.length > 0 && /(?:bài|câu)\s*\d/iu.test(text)))); if (shouldPatch) await requestEdit(text, intent); else { const chatStartedAt = Date.now(); const controller = new AbortController(); chatController = controller; startStageTimer('Đang kết nối luồng trả lời AI…'); let chosen = context; if (/(?:bài|câu)\s*\d|toàn bộ đề|cả đề/iu.test(text)) { try { chosen = requestScopes(e, text, { scopes: context, muted: contextMuted }); } catch { chosen = context; } } const selected = contextForScopes(e, chosen); const history = e.chat.slice(0, -1).slice(-6).map(m => ({ role: m.role, text: String(m.text).slice(0, 3500) })); const chatContext = buildFlexibleChatContext(e, selected, history); streamingState = { examId, text: '', provider: '', model: '', stage: 'Đang kết nối luồng trả lời AI…', thoughts: [{ id: 'chat-init', kind: 'thinking', title: 'Đọc ngữ cảnh đề & tài liệu', detail: selected.length ? `Đang xét ${selected.length} vùng đang chọn và các nguồn đính kèm.` : 'Đang phân tích yêu cầu theo môn học và cấu trúc đề.' }] }; refreshWorkbench(); let streamQueued = false; const scheduleStreamPaint = () => { if (streamQueued) return; streamQueued = true; const sched = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : fn => setTimeout(fn, 16); sched(() => { streamQueued = false; paintStreamingReplyInPlace(examId); }); }; const upsertStreamThought = item => { if (!streamingState || streamingState.examId !== examId || !item) return; const id = item.id || `t-${streamingState.thoughts.length}`; const idx = streamingState.thoughts.findIndex(t => t.id === id); const entry = { id, kind: item.kind || 'thinking', title: String(item.title || ''), detail: String(item.detail || '') }; if (idx >= 0) streamingState.thoughts[idx] = entry; else streamingState.thoughts.push(entry); scheduleStreamPaint(); }; const result = await streamAssistantChat({ examId: e.id, text, effort: e.aiEffort ?? 1, turnId, selectedSources: turnSelectedSources, sourceSendConsent: effectiveSourceSendConsent, timePreset: e.aiTimePreset || 'standard', teacherFilesOnly: Boolean(e.strictTeacherOnly), strictTeacherOnly: Boolean(e.strictTeacherOnly), curriculumMode: e.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018', context: chatContext, consent: e.aiConsent }, { signal: controller.signal, onMeta: meta => { if (streamingState && streamingState.examId === examId) { const nextProvider = meta.provider || meta.providerUsed || ''; const nextModel = meta.model || ''; const pLabel = nextProvider ? formatProviderName(nextProvider) : 'kênh AI'; const nextStage = meta.fallbackFrom ? `Đang chuyển dự phòng sang ${pLabel}…` : `Đang xử lý qua ${pLabel}…`; streamingState.provider = nextProvider; streamingState.model = nextModel; streamingState.stage = nextStage; stage = nextStage; upsertStreamThought({ id: 'chat-route', kind: 'thinking', title: meta.fallbackFrom ? `Chuyển sang ${pLabel}` : `Điều phối qua ${pLabel}`, detail: meta.noMatchingSourceFragments ? 'Không tìm thấy đoạn trùng khớp trong nguồn, trả lời theo kiến thức chuẩn.' : 'Đang tổng hợp nội dung trả lời.' }); } }, onStatus: st => { if (streamingState && streamingState.examId === examId && st) { const detail = st.text || (st.phase === 'waiting' ? 'AI đang suy luận sâu trên nội dung đề…' : 'Đang xử lý…'); upsertStreamThought({ id: `chat-status-${st.phase || 'wait'}`, kind: 'thinking', title: 'Đang suy luận', detail }); } }, onThought: th => { upsertStreamThought(th); }, onDelta: delta => { if (streamingState && streamingState.examId === examId) { streamingState.text += delta; scheduleStreamPaint(); } } }); controller.signal.throwIfAborted(); const measuredMs = Math.max(0, Date.now() - chatStartedAt); const latencyMs = Number.isFinite(Number(result.latencyMs)) && Number(result.latencyMs) > 0 ? Number(result.latencyMs) : (measuredMs >= 100 ? measuredMs : 0); const streamedProvider = streamingState?.provider || ''; const streamedModel = streamingState?.model || ''; const savedThoughts = Array.isArray(streamingState?.thoughts) ? streamingState.thoughts.slice() : []; const savedCitations = Array.isArray(result.citations) ? result.citations : []; const savedSources = normalizeTurnSourceRefs(result.selectedSources); const effectiveSources = savedSources.length ? savedSources : turnSourcesSnapshot; const savedTurnId = String(result.turnId || turnId); const missingEvidence = Boolean(result.missingEvidence); streamingState = null; stopStageTimer(); chatController = null; busy = false; addMessage('assistant', sanitizeChatDisplayText(result.message), { turnId: savedTurnId, citations: savedCitations, missingEvidence, sources: effectiveSources, providerUsed: result.providerUsed || streamedProvider || '', modelUsed: result.modelUsed || streamedModel || '', fallbackFrom: result.fallbackFrom || '', fallbackReason: result.fallbackReason || '', attemptedProviders: Array.isArray(result.attemptedProviders) ? result.attemptedProviders : [], latencyMs, thoughts: savedThoughts, retryPrompt: text, suggestedActions: result.suggestedActions || [], followUps: result.followUps || [] }, examId); accountInfo = { ...accountInfo, credits: result.credits }; } success = true; } catch (error) { const stopped = error?.name === 'AbortError' || /Đã dừng/.test(String(error?.message || '')); const stoppedMsg = (stopped && /Đã dừng/.test(String(error?.message || ''))) ? String(error.message) : 'Đã dừng yêu cầu trả lời.'; streamingState = null; stopStageTimer(); chatController = null; busy = false; addMessage('assistant', stopped ? stoppedMsg : friendlyClientMessage(error), { isError: !stopped, aborted: stopped, retryPrompt: text }, examId); } finally { if (!success) { drafts.set(examId, text); if (c.exam().id === examId && $('#chat-input') && !$('#chat-input').value) $('#chat-input').value = text; } streamingState = null; stopStageTimer(); chatController = null; busy = false; stage = ''; refreshWorkbench(); await refreshAccount(); } return true; }
    if (form.id === 'clone-exam-target-form') { const orig = c.getState().exams.find(e => e.id === form.dataset.id); if (!orig) throw validationError('Không tìm thấy đề gốc để nhân bản.'); const fd = new FormData(form), copy = duplicateExam(orig); const rawTitle = String(fd.get('title') || '').trim(), grade = String(fd.get('grade') || '').trim(), yr = String(fd.get('schoolYear') || '').trim(); if (!rawTitle) throw validationError('Tên đề mới không được để trống.'); copy.title = rawTitle + (yr ? ' (' + yr + ')' : ''); if (yr) copy.academicYear = yr; if (grade) copy.grade = grade; c.getState().exams.push(copy); c.getState().current = copy.id; await c.persist(); $('#dialog').close(); c.render(); c.toast('Đã nhân bản đề cho lớp/năm mới.'); return true; }
    if (form.id === 'revise-plan-form') { const text = new FormData(form).get('text'); $('#dialog').close(); c.exam().aiClarification = { request: c.exam().aiPlan?.request || '' }; await planRequest(text); return true; } if (form.id === 'team-invite-form') { const result = await api('/api/account/invitations', Object.fromEntries(new FormData(form))); const url = location.origin + '/login#invite=' + encodeURIComponent(result.inviteCode); c.modal('Lời mời đã tạo', `<p>Gửi liên kết này riêng cho ${esc(result.email)}. Liên kết có hiệu lực 24 giờ và dùng một lần.</p><label>Liên kết nhận lời mời<input readonly value="${esc(url)}" aria-label="Liên kết nhận lời mời"></label><p>Chế độ này chạy tại máy. Người nhận cần truy cập đúng máy đang chạy hệ thống.</p>`); return true; } if (form.id === 'account-form') { const fd = new FormData(form), mode = form.__submitter?.value || 'login'; await api('/api/account/' + mode, Object.fromEntries(fd)); location.reload(); return true; } if (form.id === 'share-form') { await createSharing(c, api, form); return true; } if (form.id === 'figure-form') { const q = c.qget(form.dataset.id); if (q.v !== Number(form.dataset.version)) throw validationError('Bài đã đổi, mở lại hình để sửa.'); const fd = new FormData(form); const errEl = typeof form?.querySelector === 'function' ? form.querySelector('#figure-error') : null; if (errEl && String(errEl.textContent || '').trim()) { throw validationError(errEl.textContent.trim()); } let spec; try { spec = JSON.parse(fd.get('spec')); } catch { if (errEl) errEl.textContent = 'Thông số tọa độ hình chưa đúng cú pháp JSON. Kiểm tra dấu ngoặc hoặc bấm Đặt lại.'; throw validationError('Thông số tọa độ hình chưa hợp lệ. Thầy cô hãy chọn lại mẫu hình nhanh hoặc kiểm tra dấu ngoặc ở phần nâng cao.'); } if (!spec || typeof spec !== 'object' || Array.isArray(spec)) { const msg = 'Thông số tọa độ hình chưa hợp lệ. Thầy cô hãy kiểm tra lại cấu trúc điểm, đối tượng hoặc bấm Đặt lại.'; if (errEl) errEl.textContent = msg; throw validationError(msg); } const rawWidth = Number(fd.get('width')); spec.width = Math.min(700, Math.max(180, Number.isFinite(rawWidth) && rawWidth > 0 ? Math.round(rawWidth) : 480)); try { solveFigure(spec); } catch (err) { const msg = figureErrorMessage(err); if (errEl) errEl.textContent = msg; throw validationError(msg); } if (errEl) errEl.textContent = ''; c.change('Sửa hình minh họa / đồ thị', () => { q.figure = spec; touch(q); check(c.exam(), q); }); $('#dialog').close(); return true; } return false;
}
function figureErrorMessage(error) {
    const raw = String(error?.message || '').trim();
    if (!raw || /fetch|network|ECONN|Unexpected|Expected|JSON|TypeError|SyntaxError|ReferenceError|invalid_|timeout/i.test(raw)) {
        return 'Thông số tọa độ hình chưa hợp lệ. Thầy cô hãy kiểm tra lại cấu trúc điểm, ràng buộc hoặc bấm Đặt lại.';
    }
    return raw;
}
if (typeof document !== 'undefined') document.addEventListener?.('submit', event => { event.target.__submitter = event.submitter; }, true);

export function accountSaveLabel() { return accountInfo?.user ? 'Đã lưu vào tài khoản' : 'Đã lưu trên máy'; }

export function friendlyClientMessage(error) { const text = String(error?.message || error || ''); const isJsRuntimeError = error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError || error instanceof RangeError; if (isJsRuntimeError || /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|DOMException)\b/.test(text) || /Unexpected (?:token|end of JSON|string|number|identifier|non-whitespace)|is not valid JSON|JSON\.parse|Expected (?:property name|double-quoted|','|'}'|']')/i.test(text) || /^(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource|The Internet connection appears to be offline)\b|\bfetch failed\b|\bnetwork\s+(?:error|timeout|unavailable|changed|request failed)\b|\b(?:ECONNREFUSED|ECONNRESET|ECONNABORTED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_|WinError)\b/i.test(text) || /^\s*invalid_[a-z0-9_]+\s*$/i.test(text)) return 'Kết nối hoặc dữ liệu vừa nhận chưa hợp lệ. Nội dung của bạn vẫn được giữ; hãy thử lại nhé.'; return text || 'Mình chưa hoàn tất được tác vụ. Bạn thử lại nhé.'; }

export function scheduleAutoReconcile(q) { if (!c || !c.exam().fullExam || c.exam().autoUpdate !== true || !c.exam().aiConsent || !q.explanation) return; const examId = c.exam().id, version = q.v; clearTimeout(autoTimers.get(q.id)); const run = async () => { if (c.exam().id !== examId || c.exam().autoUpdate !== true || c.qget(q.id)?.v !== version) return; if (busy || proposal || document.querySelector('dialog')?.open) { autoTimers.set(q.id, setTimeout(run, 3000)); return; } const scope = { id: q.id, version: q.v, field: 'stem', start: 0, end: q.stem.length, text: q.stem, blockId: q.blockIds.stem }; try { await requestEdit('Cập nhật lời giải, barem và hình liên quan theo nội dung hiện tại vừa được sửa tay. Giữ nguyên đề bài và điểm bài.', 'verify', [scope], true); } catch (error) { addMessage('assistant', 'Mình chưa tự đồng bộ được bài vừa sửa: ' + friendlyClientMessage(error), {}, examId); } finally { autoTimers.delete(q.id); } }; autoTimers.set(q.id, setTimeout(run, 4000)); }

async function watchJob(jobId) { if (!c || busy || accountInfo?.localPoC) return; const examId = c.exam().id; const read = async () => { if (!c || c.exam().id !== examId) return; try { const job = await api('/api/assistant/job?' + (jobId ? 'id=' + encodeURIComponent(jobId) : 'examId=' + encodeURIComponent(examId))); if (c.getState().seenAIJobs?.includes(job.id)) return; watchedJob = job.id; if (job.status === 'complete') { recovery = job; refreshWorkbench(); return; } if (job.status === 'failed') { (c.getState().seenAIJobs ??= []).push(job.id); c.exam().activeAIJob = null; addMessage('assistant', job.error || 'Lần soạn trên server chưa hoàn tất. Đề trước đó được giữ lại.', {}, examId); return; } recovery = job; refreshWorkbench(); jobTimer = setTimeout(read, 4000); } catch { } }; if (jobId && watchedJob === jobId && jobTimer) return; await read(); }

export function mountLibraryPage(context, mode) { c = context; return handleWorkbenchAction(mode, document.createElement("button")); }

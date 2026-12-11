import { solutionInputKey } from './solution-request-state.js';
import {processingDetailsHTML,processingLogHTML} from './assets/processing-details.js';
import {mountChatFeedback} from './assets/chat-feedback.js';
import { readSolutionResponse } from './solution-progress.js';
import { randomUUID } from './uuid.js';
import { richTextHTML, diffContentHTML, validateMath } from './math-content.js';
import { esc, LEVELS, QUESTION_TYPES, MAX_MATRIX_QUESTIONS, clone, uid, touch, check, extractApiErrorMessage } from './core.js';
import * as db from './storage.js';
import { selectedDocumentPages, sourcePageLabel } from './assistant-sources.js';
import { citationContextHTML } from './citation-context.js';
import { requireMatrixJob, serverAiSummary } from './server-ai.js';
import { renderMarkdownKatexHTML, dualSolutionGridHTML } from './reference.js';

let cachedAutoPilot = null;

export const AUTO_CREATE_STEPS = [
  { phase: 'plan', label: 'Lập kế hoạch & ma trận' },
  { phase: 'swarm', label: 'Soạn câu hỏi theo ma trận' },
  { phase: 'goal', label: 'Kiểm định & tự sửa' },
  { phase: 'apply', label: 'Áp lên trang A4' },
];

export function setAutoPilotEnabled(value) {
  cachedAutoPilot = Boolean(value);
  try { globalThis.localStorage?.setItem('mach:autoPilot', String(cachedAutoPilot)); } catch { }
  return cachedAutoPilot;
}

export function isAutoPilotEnabled(configOrFlag) {
  if (typeof cachedAutoPilot === 'boolean') return cachedAutoPilot;
  if (typeof globalThis.__machAutoPilot === 'boolean') return globalThis.__machAutoPilot;
  try {
    const stored = globalThis.localStorage?.getItem('mach:autoPilot');
    if (stored === 'false') return false;
    if (stored === 'true') return true;
  } catch { }
  if (typeof configOrFlag === 'boolean') return configOrFlag;
  if (configOrFlag && typeof configOrFlag === 'object') {
    if (typeof configOrFlag.fixedRouter?.autoPilot === 'boolean') return configOrFlag.fixedRouter.autoPilot;
    if (typeof configOrFlag.autoPilot === 'boolean') return configOrFlag.autoPilot;
  }
  return true;
}

export function parseAutoCreateSse(chunkBuffer) {
  const records = [];
  let buffer = String(chunkBuffer || '').replace(/\r\n/g, '\n');
  let end;
  while ((end = buffer.indexOf('\n\n')) >= 0) {
    const raw = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    const type = raw.match(/^event:\s*(.+)$/m)?.[1]?.trim() || 'message';
    const dataLines = raw.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
    if (!dataLines.length) continue;
    try { records.push({ type, data: JSON.parse(dataLines.join('\n')) }); } catch { }
  }
  return { records, rest: buffer };
}

export function parseProposalSse(chunkBuffer) {
  const records = [];
  let buffer = String(chunkBuffer || '').replace(/\r\n/g, '\n');
  let end;
  while ((end = buffer.indexOf('\n\n')) >= 0) {
    const raw = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    const idMatch = raw.match(/^id:\s*(.+)$/m)?.[1]?.trim();
    const type = raw.match(/^event:\s*(.+)$/m)?.[1]?.trim() || 'message';
    const dataLines = raw.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
    if (!dataLines.length) continue;
    try {
      const rec = { type, data: JSON.parse(dataLines.join('\n')) };
      if (idMatch !== undefined && idMatch !== '') {
        const numId = Number(idMatch);
        rec.id = Number.isFinite(numId) ? numId : idMatch;
      }
      records.push(rec);
    } catch { }
  }
  return { records, rest: buffer };
}

export function formatProviderDisplayLabel(family) {
  const key = String(family || '').trim().toLowerCase();
  if (!key) return '';
  if (key === 'gemini_flash') return 'Gemini Flash';
  if (key === 'gemini_hydrogen') return 'Gemini 4 Hydrogen';
  if (key === 'gemini_pro') return 'Gemini Pro';
  if (key === 'gemini' || key.startsWith('gemini')) return 'Gemini API';
  if (key === 'deepseek_reasoner') return 'DeepSeek Reasoner';
  if (key === 'deepseek_chat' || key === 'deepseek' || key.startsWith('deepseek')) return 'DeepSeek Chat';
  if (key === 'gateway_cross') return 'Cổng AI mở rộng';
  if (key === 'agy_orchestrator' || key === 'agy_fast' || key === 'agy' || key === 'agy_cli' || key.startsWith('agy')) return 'AGY CLI';
  if (key === 'ollama') return 'Ollama trên máy';
  if (key === 'fixture') return 'Dữ liệu kiểm thử';
  return String(family || '').trim();
}

export function formatFallbackReasonLabel(reason) {
  const map = {
    provider_quota: 'hết hạn mức',
    provider_auth: 'lỗi khóa hoặc quyền truy cập',
    unsupported_model: 'mô hình chưa hỗ trợ',
    provider_timeout: 'quá thời gian chờ',
    provider_http_error: 'dịch vụ AI tạm lỗi',
    provider_unavailable: 'kênh tạm gián đoạn',
    invalid_history: 'lịch sử chưa hợp lệ',
  };
  return map[String(reason || '').trim()] || String(reason || '').trim();
}

export function isCheckingPreviewQuestion(q) {
  return Boolean(q && String(q.status || '').trim().toLowerCase() === 'checking');
}

function resolvePreviewJobId(data, fallbackJobId = '') {
  return String(data?.jobId ?? data?.job_id ?? fallbackJobId ?? '').trim();
}

function extractPreviewList(data) {
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.previewQuestions) && data.previewQuestions.length) return data.previewQuestions;
  if (Array.isArray(data.preview_questions) && data.preview_questions.length) return data.preview_questions;
  if (Array.isArray(data.questions) && data.questions.length) return data.questions;
  if (data.question && typeof data.question === 'object') return [data.question];
  if (data.stem) return [data];
  return [];
}

function countVerifiedPreviewQuestions(list) {
  return (Array.isArray(list) ? list : []).filter(q => !isCheckingPreviewQuestion(q)).length;
}

export function clearCheckingPreviewQuestions(list = [], jobId = '') {
  const targetJobId = String(jobId || '').trim();
  return (Array.isArray(list) ? list : []).filter(q => {
    if (!isCheckingPreviewQuestion(q)) return true;
    if (targetJobId && q.jobId && q.jobId !== targetJobId) return true;
    return false;
  });
}

export function normalizePreviewQuestion(q, fallbackOrdinal = 1, defaults = {}) {
  if (!q || typeof q !== 'object') return null;
  const ord = Number(q.ordinal);
  const ordinal = Number.isInteger(ord) && ord > 0 ? ord : fallbackOrdinal;
  const jobId = String(q.jobId ?? q.job_id ?? defaults.jobId ?? '').trim();
  const matrixTopic = String(q.matrixTopic ?? q.matrix_topic ?? defaults.matrixTopic ?? '').trim();
  const matrixLevelLabel = String(
    q.matrixLevelLabel ?? q.matrix_level_label ?? defaults.matrixLevelLabel ?? q.levelLabel ?? q.level_label ?? ''
  ).trim();
  const rawStatus = defaults.forceStatus !== undefined
    ? String(defaults.forceStatus || '').trim().toLowerCase()
    : String(q.status || '').trim().toLowerCase();
  const status = rawStatus === 'checking'
    ? 'checking'
    : (rawStatus && rawStatus !== 'verified' ? rawStatus : '');
  const batchIdxRaw = q.batchIndex ?? q.batch_index ?? defaults.batchIndex;
  const batchIndex = batchIdxRaw != null && Number.isFinite(Number(batchIdxRaw)) ? Number(batchIdxRaw) : undefined;
  const item = {
    ...(q.id ? { id: String(q.id) } : {}),
    ...(jobId ? { jobId } : {}),
    ordinal,
    type: String(q.type || 'mcq'),
    stem: String(q.stem || ''),
    options: Array.isArray(q.options) ? q.options.slice(0, 6).map(String) : [],
    topic: String(q.topic || matrixTopic || ''),
    ...(matrixTopic ? { matrixTopic } : {}),
    level: q.level,
    ...(matrixLevelLabel ? { matrixLevelLabel } : {}),
    points: q.points,
    ...(q.choiceGroup !== undefined ? { choiceGroup: q.choiceGroup } : {}),
    ...(q.answer !== undefined ? { answer: q.answer } : {}),
    ...(q.answerText !== undefined ? { answerText: q.answerText } : {}),
    ...(Array.isArray(q.truthValues) ? { truthValues: q.truthValues } : {}),
    ...(q.explanation !== undefined ? { explanation: String(q.explanation || '') } : {}),
    ...(Array.isArray(q.solutionSteps) ? { solutionSteps: q.solutionSteps } : {}),
    ...(Array.isArray(q.rubric) ? { rubric: q.rubric } : {}),
    ...(q.independentCheck && typeof q.independentCheck === 'object' ? { independentCheck: q.independentCheck } : {}),
    ...(status ? { status } : {}),
    ...(status === 'checking' && batchIndex !== undefined ? { batchIndex } : {}),
  };
  return item;
}

export function mergePreviewQuestions(existingList = [], incomingList = [], opts = {}) {
  const defaultJobId = String(opts?.jobId || '').trim();
  const byKey = new Map();
  const slotKeyOf = item => item.id
    ? `id:${item.jobId || ''}:${item.id}`
    : `${item.jobId ? `job:${item.jobId}:` : ''}ord:${item.ordinal}`;
  const findExistingMatch = norm => {
    const directKey = slotKeyOf(norm);
    if (byKey.has(directKey)) return { key: directKey, prev: byKey.get(directKey) };
    if (norm.id) {
      for (const [k, v] of byKey.entries()) {
        if (v.id === norm.id && (!v.jobId || !norm.jobId || v.jobId === norm.jobId)) {
          return { key: k, prev: v };
        }
      }
    }
    for (const [k, v] of byKey.entries()) {
      if (v.ordinal !== norm.ordinal) continue;
      if (v.jobId && norm.jobId && v.jobId !== norm.jobId) continue;
      if (v.jobId && !norm.jobId && defaultJobId && v.jobId !== defaultJobId) continue;
      return { key: k, prev: v };
    }
    return { key: directKey, prev: null };
  };
  const upsert = (raw, idx, isIncoming = false) => {
    const norm = normalizePreviewQuestion(raw, idx + 1, {
      ...(defaultJobId ? { jobId: defaultJobId } : {}),
      ...(isIncoming && opts?.forceStatus !== undefined ? { forceStatus: opts.forceStatus } : {}),
    });
    if (!norm) return;
    const { key: matchedKey, prev } = findExistingMatch(norm);
    const targetKey = slotKeyOf(norm);
    if (!prev) {
      byKey.set(targetKey, norm);
      return;
    }
    const prevChecking = isCheckingPreviewQuestion(prev);
    const normChecking = isCheckingPreviewQuestion(norm);
    // Câu đã kiểm xong thì không bao giờ hạ cấp ngược về trạng thái Đang kiểm
    if (!prevChecking && normChecking) return;
    if (matchedKey !== targetKey) byKey.delete(matchedKey);
    // Thử lại (checking -> checking) hoặc câu đã kiểm xong thay thế bản nháp (checking -> verified)
    if (prevChecking || opts?.replace) {
      const keepFullStem = prevChecking && !normChecking && prev.stem && norm.stem
        && prev.stem.length > norm.stem.length && norm.stem.length >= 200
        && prev.stem.startsWith(norm.stem);
      const keepFullOptions = prevChecking && !normChecking && Array.isArray(prev.options) && Array.isArray(norm.options)
        ? norm.options.map((opt, oi) => {
          const prevOpt = prev.options[oi];
          return prevOpt && opt && prevOpt.length > opt.length && opt.length >= 100 && prevOpt.startsWith(opt) ? prevOpt : opt;
        })
        : norm.options;
      const merged = {
        ...norm,
        ...(keepFullStem ? { stem: prev.stem } : {}),
        ...(keepFullOptions ? { options: keepFullOptions } : {}),
        ...(!norm.id && !normChecking && prev.id ? { id: prev.id } : {}),
      };
      if (!normChecking) delete merged.status;
      byKey.set(targetKey, merged);
      return;
    }
    byKey.set(targetKey, {
      ...prev,
      ...norm,
      stem: norm.stem && norm.stem.length >= (prev.stem || '').length ? norm.stem : (prev.stem || norm.stem),
      options: norm.options?.length ? norm.options : (prev.options || []),
      explanation: norm.explanation || prev.explanation || '',
      ...(norm.solutionSteps?.length ? { solutionSteps: norm.solutionSteps } : prev.solutionSteps?.length ? { solutionSteps: prev.solutionSteps } : {}),
      ...(norm.rubric?.length ? { rubric: norm.rubric } : prev.rubric?.length ? { rubric: prev.rubric } : {}),
      ...(norm.independentCheck ? { independentCheck: norm.independentCheck } : prev.independentCheck ? { independentCheck: prev.independentCheck } : {}),
    });
  };
  (Array.isArray(existingList) ? existingList : []).forEach((q, i) => upsert(q, i, false));
  (Array.isArray(incomingList) ? incomingList : []).forEach((q, i) => upsert(q, i, true));
  return [...byKey.values()].sort((a, b) => {
    const ordDiff = (Number(a.ordinal) || 0) - (Number(b.ordinal) || 0);
    if (ordDiff !== 0) return ordDiff;
    return String(a.jobId || '').localeCompare(String(b.jobId || ''));
  });
}

export function createProposalTelemetryState(initial = {}) {
  return {
    examId: String(initial.examId || ''),
    jobId: String(initial.jobId || ''),
    status: String(initial.status || 'idle'),
    providerFamily: String(initial.providerFamily || ''),
    fallbackFrom: String(initial.fallbackFrom || ''),
    fallbackReason: String(initial.fallbackReason || ''),
    taskCode: String(initial.taskCode || ''),
    attempt: Number(initial.attempt || 0),
    batchIndex: Number(initial.batchIndex || 0),
    totalBatches: Number(initial.totalBatches || 0),
    completedBatches: Number(initial.completedBatches || 0),
    currentBatchType: String(initial.currentBatchType || ''),
    currentSlotCount: Number(initial.currentSlotCount || 0),
    passedCount: Number(initial.passedCount || 0),
    totalSlots: Number(initial.totalSlots || 0),
    lastEventType: String(initial.lastEventType || ''),
    lastEventId: Number(initial.lastEventId || 0),
    matrixTopic: String(initial.matrixTopic || ''),
    matrixLevelLabel: String(initial.matrixLevelLabel || ''),
    currentSection: String(initial.currentSection || ''),
    disconnected: Boolean(initial.disconnected),
    reconnecting: Boolean(initial.reconnecting),
    cancelled: Boolean(initial.cancelled),
    selectedDraftOrdinal: Number(initial.selectedDraftOrdinal || 0),
    statusText: String(initial.statusText || ''),
    previewQuestions: Array.isArray(initial.previewQuestions) ? mergePreviewQuestions([], initial.previewQuestions) : [],
    events: Array.isArray(initial.events) ? [...initial.events] : [],
  };
}

export function buildTelemetryEventSignature(evType, data = {}, fallbackJobId = '') {
  const jobId = resolvePreviewJobId(data, fallbackJobId);
  const rawList = extractPreviewList(data);
  const ordKey = rawList.length
    ? rawList.map((q, idx) => `${Number(q?.ordinal) || idx + 1}:${String(q?.stem || '').slice(0, 80)}`).join('|')
    : String(data?.ordinal ?? '');
  return [
    String(evType || ''),
    jobId,
    String(data?.traceId ?? data?.eventId ?? data?.seq ?? ''),
    String(data?.batchIndex ?? ''),
    String(data?.attempt ?? data?.generationAttempt ?? ''),
    String(data?.passedCount ?? ''),
    String(data?.providerFamily ?? ''),
    String(data?.fromFamily ?? ''),
    String(data?.toFamily ?? ''),
    ordKey,
  ].join('\x1f');
}

export function reduceProposalSseState(prevState, frame) {
  const base = prevState && typeof prevState === 'object' ? prevState : createProposalTelemetryState();
  const next = { ...base, events: [...(base.events || [])], previewQuestions: [...(base.previewQuestions || [])] };
  if (!frame || typeof frame !== 'object') return next;
  if (frame.id != null && Number.isFinite(Number(frame.id))) {
    next.lastEventId = Math.max(Number(next.lastEventId || 0), Number(frame.id));
  }
  const rawFrameType = String(frame.type || frame.event || '');
  const data = frame.data && typeof frame.data === 'object' ? frame.data : {};
  const frameType = rawFrameType === 'patch' ? 'patch' : 'progress';
  const evJobId = resolvePreviewJobId(data, next.jobId);
  if (evJobId) next.jobId = evJobId;

  if (frameType === 'progress') {
    const evType = rawFrameType === 'progress'
      ? String(data.type || data.event || '')
      : (rawFrameType || String(data.type || data.event || ''));
    next.lastEventType = evType || next.lastEventType;
    if (evType === 'connection_lost' || evType === 'disconnected') {
      next.status = 'disconnected';
      next.disconnected = true;
      next.reconnecting = false;
      const kept = countVerifiedPreviewQuestions(next.previewQuestions);
      next.statusText = String(data.message || `Mất kết nối tạm thời · Đã giữ nguyên ${kept} câu nháp đã xong.`).trim();
      next.events.push({ type: evType, lastEventId: next.lastEventId, kept });
      return next;
    }
    if (evType === 'reconnecting') {
      next.status = 'reconnecting';
      next.reconnecting = true;
      next.disconnected = false;
      next.statusText = String(data.message || `Đang nối lại luồng tiến độ${next.lastEventId ? ` từ sự kiện #${next.lastEventId}` : ''}…`).trim();
      next.events.push({ type: evType, lastEventId: next.lastEventId, attempt: Number(data.attempt || 1) });
      return next;
    }
    if (evType === 'cancelled') {
      next.status = 'cancelled';
      next.cancelled = true;
      next.reconnecting = false;
      next.disconnected = false;
      next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      const kept = countVerifiedPreviewQuestions(next.previewQuestions);
      next.passedCount = Math.max(Number(next.passedCount || 0), kept);
      next.statusText = String(data.message || 'Đã dừng giữa chừng · Đề chính được giữ nguyên; các câu nháp đã xong vẫn giữ để đọc lại.').trim();
      next.events.push({ type: evType, kept });
      return next;
    }
    if (evType === 'error' || evType === 'failed' || evType === 'aborted' || evType === 'timeout' || evType === 'interrupted') {
      next.status = 'error';
      next.reconnecting = false;
      next.disconnected = false;
      next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      const kept = countVerifiedPreviewQuestions(next.previewQuestions);
      next.passedCount = Math.max(Number(next.passedCount || 0), kept);
      next.statusText = String(data.message || `Tác vụ chưa hoàn tất · Đã giữ nguyên ${kept} câu đã kiểm xong.`).trim();
      next.events.push({ type: evType, kept });
      return next;
    }
    if (evType === 'candidate_preview') {
      next.status = 'running'; next.disconnected = false; next.reconnecting = false; next.cancelled = false;
      if (data.batchIndex != null) next.batchIndex = Number(data.batchIndex) || next.batchIndex;
      if (data.totalBatches != null) next.totalBatches = Number(data.totalBatches) || next.totalBatches;
      if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || next.totalSlots;
      const evTopic = String(data.matrixTopic ?? data.matrix_topic ?? data.topic ?? '').trim();
      const evLevel = String(data.matrixLevelLabel ?? data.matrix_level_label ?? data.levelLabel ?? data.level_label ?? '').trim();
      if (evTopic) next.matrixTopic = evTopic;
      if (evLevel) next.matrixLevelLabel = evLevel;
      const rawItems = extractPreviewList(data);
      const batchNum = data.batchIndex != null ? Number(data.batchIndex) : (next.batchIndex > 0 ? next.batchIndex : undefined);
      const normalizedChecking = rawItems
        .map((q, idx) => normalizePreviewQuestion(q, idx + 1, {
          jobId: evJobId || next.jobId,
          matrixTopic: evTopic || next.matrixTopic,
          matrixLevelLabel: evLevel || next.matrixLevelLabel,
          ...(batchNum !== undefined && Number.isFinite(batchNum) ? { batchIndex: batchNum } : {}),
          forceStatus: 'checking',
        }))
        .filter(Boolean);
      if (normalizedChecking.length) {
        next.previewQuestions = mergePreviewQuestions(next.previewQuestions, normalizedChecking, {
          jobId: evJobId || next.jobId,
          forceStatus: 'checking',
        });
        const lastDraft = normalizedChecking[normalizedChecking.length - 1];
        if (!evTopic && (lastDraft.matrixTopic || lastDraft.topic)) next.matrixTopic = lastDraft.matrixTopic || lastDraft.topic;
        if (!evLevel && (lastDraft.matrixLevelLabel || (Number.isInteger(lastDraft.level) && LEVELS[lastDraft.level]))) {
          next.matrixLevelLabel = lastDraft.matrixLevelLabel || LEVELS[lastDraft.level];
        }
      }
      const matrixContext = [next.matrixTopic, next.matrixLevelLabel].filter(Boolean).join(' · ');
      if (data.matrixSection || data.section || matrixContext) {
        next.currentSection = String(data.matrixSection || data.section || matrixContext).trim();
      }
      const checkingCount = next.previewQuestions.filter(isCheckingPreviewQuestion).length;
      const ords = normalizedChecking.map(q => q.ordinal).join(', ');
      next.statusText = String(
        data.message ||
        `Đang kiểm câu nháp${ords ? ` ${ords}` : ''}${matrixContext ? ` (${matrixContext})` : ''} · Đạt ${next.passedCount}/${next.totalSlots || Math.max(next.passedCount, next.previewQuestions.length)}`
      ).trim();
      next.events.push({
        type: evType,
        jobId: evJobId || next.jobId,
        ordinals: normalizedChecking.map(q => q.ordinal),
        checkingCount,
        passedCount: next.passedCount,
        totalSlots: next.totalSlots,
        matrixTopic: next.matrixTopic,
        matrixLevelLabel: next.matrixLevelLabel,
      });
      return next;
    }
    if (evType === 'router_fallback') {
      next.disconnected = false; next.reconnecting = false;
      if (data.fromFamily) next.fallbackFrom = String(data.fromFamily);
      if (data.toFamily) next.providerFamily = String(data.toFamily);
      if (data.reason) next.fallbackReason = String(data.reason);
      if (data.taskCode) next.taskCode = String(data.taskCode);
      const fromLabel = formatProviderDisplayLabel(next.fallbackFrom) || 'kênh cũ';
      const toLabel = formatProviderDisplayLabel(next.providerFamily) || 'kênh dự phòng';
      const reasonLabel = formatFallbackReasonLabel(next.fallbackReason);
      next.statusText = `Chuyển dự phòng ${fromLabel} → ${toLabel}${reasonLabel ? ' (' + reasonLabel + ')' : ''}`;
      next.events.push({ type: evType, fromFamily: next.fallbackFrom, toFamily: next.providerFamily, reason: next.fallbackReason, timestamp: data.timestamp });
      return next;
    }
    if (evType === 'router_decision') {
      next.disconnected = false; next.reconnecting = false;
      if (data.providerFamily) next.providerFamily = String(data.providerFamily);
      if (data.attempt != null) next.attempt = Number(data.attempt) || next.attempt;
      if (data.taskCode) next.taskCode = String(data.taskCode);
      if (data.fallbackFrom) next.fallbackFrom = String(data.fallbackFrom);
      next.events.push({ type: evType, providerFamily: next.providerFamily, attempt: next.attempt, fallbackFrom: next.fallbackFrom, timestamp: data.timestamp });
      return next;
    }
    if (evType === 'batch_started') {
      next.status = 'running'; next.disconnected = false; next.reconnecting = false; next.cancelled = false;
      if (data.batchIndex != null) next.batchIndex = Number(data.batchIndex) || 0;
      if (data.totalBatches != null) next.totalBatches = Number(data.totalBatches) || 0;
      if (data.questionType) next.currentBatchType = String(data.questionType);
      if (data.slotCount != null) next.currentSlotCount = Number(data.slotCount) || 0;
      if (data.passedCount != null) next.passedCount = Math.max(next.passedCount, Number(data.passedCount) || 0);
      if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || 0;
      if (data.matrixTopic != null) next.matrixTopic = String(data.matrixTopic || '').trim();
      else if (data.topic != null) next.matrixTopic = String(data.topic || '').trim();
      if (data.matrixLevelLabel != null) next.matrixLevelLabel = String(data.matrixLevelLabel || '').trim();
      else if (data.levelLabel != null) next.matrixLevelLabel = String(data.levelLabel || '').trim();
      const matrixContext = [next.matrixTopic, next.matrixLevelLabel].filter(Boolean).join(' · ');
      next.currentSection = String(data.matrixSection || data.section || matrixContext || '').trim();
      const typeLabel = QUESTION_TYPES[next.currentBatchType] || next.currentBatchType || 'câu hỏi';
      const batchDesc = [typeLabel, next.currentSection || matrixContext, next.currentSlotCount ? `${next.currentSlotCount} câu` : ''].filter(Boolean).join(' · ');
      next.statusText = `Đang soạn lô ${next.batchIndex}/${next.totalBatches || next.batchIndex} (${batchDesc}) · Đạt ${next.passedCount}/${next.totalSlots || next.passedCount}`;
      next.events.push({ type: evType, batchIndex: next.batchIndex, totalBatches: next.totalBatches, passedCount: next.passedCount, totalSlots: next.totalSlots, matrixTopic: next.matrixTopic, matrixLevelLabel: next.matrixLevelLabel, currentSection: next.currentSection });
      return next;
    }
    if (evType === 'question_done' || evType === 'question_ready' || evType === 'question_draft' || evType === 'item_done' || evType === 'block') {
      next.status = 'running'; next.disconnected = false; next.reconnecting = false;
      const incoming = extractPreviewList(data);
      const normalizedVerified = incoming
        .map((q, idx) => normalizePreviewQuestion(q, idx + 1, { jobId: evJobId || next.jobId, forceStatus: 'verified' }))
        .filter(Boolean);
      if (normalizedVerified.length) {
        next.previewQuestions = mergePreviewQuestions(next.previewQuestions, normalizedVerified, {
          jobId: evJobId || next.jobId,
          forceStatus: 'verified',
        });
      }
      if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || next.totalSlots;
      if (data.totalBatches != null) next.totalBatches = Number(data.totalBatches) || next.totalBatches;
      const verifiedCount = countVerifiedPreviewQuestions(next.previewQuestions);
      next.passedCount = Math.max(next.passedCount, Number(data.passedCount || 0), verifiedCount);
      const lastQ = normalizedVerified[normalizedVerified.length - 1] || null;
      if (data.matrixTopic != null) next.matrixTopic = String(data.matrixTopic || '').trim();
      else if (lastQ?.matrixTopic || lastQ?.topic) next.matrixTopic = String(lastQ.matrixTopic || lastQ.topic).trim();
      if (data.matrixLevelLabel != null) next.matrixLevelLabel = String(data.matrixLevelLabel || '').trim();
      else if (lastQ?.matrixLevelLabel) next.matrixLevelLabel = String(lastQ.matrixLevelLabel).trim();
      else if (Number.isInteger(lastQ?.level) && LEVELS[lastQ.level]) next.matrixLevelLabel = LEVELS[lastQ.level];
      const matrixContext = [next.matrixTopic, next.matrixLevelLabel].filter(Boolean).join(' · ');
      if (data.matrixSection || data.section || matrixContext) next.currentSection = String(data.matrixSection || data.section || matrixContext).trim();
      const ord = Number(lastQ?.ordinal) || verifiedCount;
      next.statusText = `Đã xong câu ${ord}${next.totalSlots ? `/${next.totalSlots}` : ''}${next.currentSection ? ` (${next.currentSection})` : ''} · Đang hiện ở bản nháp`;
      next.events.push({ type: evType, ordinal: ord, passedCount: next.passedCount, totalSlots: next.totalSlots, matrixTopic: next.matrixTopic, matrixLevelLabel: next.matrixLevelLabel });
      return next;
    }
    if (evType === 'batch_done' || evType === 'batch_completed') {
      next.status = 'running'; next.disconnected = false; next.reconnecting = false;
      if (data.batchIndex != null) {
        next.batchIndex = Number(data.batchIndex) || 0;
        next.completedBatches = Math.max(next.completedBatches, next.batchIndex);
      }
      if (data.totalBatches != null) next.totalBatches = Number(data.totalBatches) || 0;
      if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || 0;
      if (data.matrixTopic != null) next.matrixTopic = String(data.matrixTopic || '').trim();
      else if (data.topic != null) next.matrixTopic = String(data.topic || '').trim();
      if (data.matrixLevelLabel != null) next.matrixLevelLabel = String(data.matrixLevelLabel || '').trim();
      else if (data.levelLabel != null) next.matrixLevelLabel = String(data.levelLabel || '').trim();
      const matrixContext = [next.matrixTopic, next.matrixLevelLabel].filter(Boolean).join(' · ');
      if (data.matrixSection || data.section || matrixContext) next.currentSection = String(data.matrixSection || data.section || matrixContext).trim();
      const incoming = extractPreviewList(data);
      const normalizedVerified = incoming
        .map((q, idx) => normalizePreviewQuestion(q, idx + 1, {
          jobId: evJobId || next.jobId,
          matrixTopic: next.matrixTopic,
          matrixLevelLabel: next.matrixLevelLabel,
          forceStatus: 'verified',
        }))
        .filter(Boolean);
      if (normalizedVerified.length) {
        next.previewQuestions = mergePreviewQuestions(next.previewQuestions, normalizedVerified, {
          jobId: evJobId || next.jobId,
          forceStatus: 'verified',
          replace: true,
        });
      }
      if (data.batchIndex != null) {
        const completedBatchNum = Number(data.batchIndex);
        next.previewQuestions = next.previewQuestions.filter(q => !(isCheckingPreviewQuestion(q) && q.batchIndex === completedBatchNum));
      }
      const verifiedCount = countVerifiedPreviewQuestions(next.previewQuestions);
      if (data.passedCount != null) next.passedCount = Math.max(Number(data.passedCount) || 0, verifiedCount);
      else next.passedCount = Math.max(next.passedCount, verifiedCount);
      if ((next.totalSlots > 0 && next.passedCount >= next.totalSlots) || (next.totalBatches > 0 && next.batchIndex >= next.totalBatches)) {
        next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      }
      next.statusText = `Đã xong lô ${next.batchIndex}/${next.totalBatches || next.batchIndex}${matrixContext ? ` (${matrixContext})` : ''} · Đạt ${next.passedCount}/${next.totalSlots || next.passedCount} câu`;
      next.events.push({ type: evType, batchIndex: next.batchIndex, totalBatches: next.totalBatches, passedCount: next.passedCount, totalSlots: next.totalSlots, matrixTopic: next.matrixTopic, matrixLevelLabel: next.matrixLevelLabel });
      return next;
    }
    if (evType === 'blind_check') {
      next.disconnected = false; next.reconnecting = false;
      next.statusText = `Đang giải độc lập và kiểm tra ${data.questionCount || next.passedCount || ''} câu…`.trim();
      return next;
    }
    if (evType === 'repair') {
      next.disconnected = false; next.reconnecting = false;
      const ords = Array.isArray(data.repairOrdinals) ? data.repairOrdinals.map(x => Number(x) + 1).join(', ') : '';
      next.statusText = ords ? `Đang tự sửa câu ${ords}…` : 'Đang tự sửa câu chưa khớp kiểm định…';
      return next;
    }
    if (evType === 'early_stopped' || evType === 'complete') {
      next.disconnected = false; next.reconnecting = false;
      next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      const verifiedCount = countVerifiedPreviewQuestions(next.previewQuestions);
      if (data.passedCount != null) next.passedCount = Math.max(Number(data.passedCount) || 0, verifiedCount);
      else next.passedCount = Math.max(next.passedCount, verifiedCount);
      if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || 0;
      if (evType === 'early_stopped') next.status = 'early_stopped';
      return next;
    }
  }

  if (frameType === 'patch') {
    next.lastEventType = 'patch';
    next.disconnected = false; next.reconnecting = false;
    if (data.status) next.status = String(data.status);
    if (data.passedCount != null) next.passedCount = Number(data.passedCount) || 0;
    if (data.totalSlots != null) next.totalSlots = Number(data.totalSlots) || 0;
    if (data.status === 'cancelled') {
      next.cancelled = true;
      next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      next.passedCount = Math.max(Number(next.passedCount || 0), countVerifiedPreviewQuestions(next.previewQuestions));
      next.statusText = 'Đã dừng giữa chừng · Đề chính được giữ nguyên.';
    } else if ((data.status === 'complete' || data.status === 'early_stopped') && (Array.isArray(data.proposal?.questions) || Array.isArray(data.partialQuestions))) {
      const finalQuestions = Array.isArray(data.proposal?.questions) ? data.proposal.questions : data.partialQuestions;
      next.passedCount = finalQuestions.length;
      if (!next.totalSlots) next.totalSlots = finalQuestions.length;
      if (next.totalBatches > 0) next.completedBatches = next.totalBatches;
      next.previewQuestions = mergePreviewQuestions(
        clearCheckingPreviewQuestions(next.previewQuestions, evJobId),
        finalQuestions.map((q, idx) => ({
          ...q,
          ordinal: Number(q.ordinal) || idx + 1,
        })),
        { jobId: evJobId || next.jobId, forceStatus: 'verified', replace: true },
      );
      next.statusText = data.status === 'complete'
        ? `Hoàn tất ${next.passedCount}/${next.totalSlots || next.passedCount} câu · chờ duyệt`
        : `Dừng sớm · giữ lại ${next.passedCount}/${next.totalSlots || next.passedCount} câu đã kiểm xong`;
    } else if (data.status && data.status !== 'running') {
      next.previewQuestions = clearCheckingPreviewQuestions(next.previewQuestions, evJobId);
      const kept = countVerifiedPreviewQuestions(next.previewQuestions);
      next.passedCount = Math.max(Number(next.passedCount || 0), kept);
      if (!next.statusText || next.status === 'error') {
        next.statusText = `Tác vụ chưa hoàn tất · Đã giữ lại ${kept} câu đã kiểm xong.`;
      }
    }
  }
  return next;
}

export function renderPreviewCardsMarkup(telemetry, { teacher = true, cardClass = 'telemetry-live-card', optClass = 'telemetry-live-opts', metaClass = 'telemetry-live-meta' } = {}) {
  const liveQs = Array.isArray(telemetry?.previewQuestions) ? telemetry.previewQuestions : [];
  if (!liveQs.length) return '';
  return liveQs.map((q, i) => {
    const ord = Number(q.ordinal) || i + 1;
    const isChecking = isCheckingPreviewQuestion(q);
    const typeLbl = QUESTION_TYPES[q.type] || q.type || 'Trắc nghiệm';
    const topicLbl = String(q.matrixTopic || q.topic || telemetry.matrixTopic || '').trim();
    const lvlLbl = String(q.matrixLevelLabel || (Number.isInteger(q.level) ? (LEVELS[q.level] || '') : '') || telemetry.matrixLevelLabel || '').trim();
    const isSel = Number(telemetry.selectedDraftOrdinal) === ord;
    const badgeHTML = isChecking
      ? '<span class="telemetry-preview-badge is-checking">Đang kiểm</span>'
      : '';
    const optsHTML = q.options?.length ? `<div class="${esc(optClass)}">${q.options.map((o, oi) => `<span><b>${String.fromCharCode(65 + oi)}.</b> <span class="read-formula">${renderMarkdownKatexHTML(String(o || ''))}</span></span>`).join('')}</div>` : '';
    const dualHTML = teacher && !isChecking ? dualSolutionGridHTML(q, { teacher }) : '';
    const explHTML = teacher && !isChecking && !dualHTML && (q.explanation || q.solutionSteps?.length) ? `<div class="telemetry-live-explanation read-formula">${renderMarkdownKatexHTML(q.explanation || q.solutionSteps.map((s, si) => `- Bước ${si + 1}: ${typeof s === 'string' ? s : String(s?.text ?? s?.content ?? '')}`).join('\n'))}</div>` : '';
    const rubricHTML = teacher && !isChecking && Array.isArray(q.rubric) && q.rubric.length ? `<div class="telemetry-live-rubric">${q.rubric.map(r => `<div class="read-formula">• ${renderMarkdownKatexHTML(r.text || '')} <em>(${r.points ?? 0}đ)</em></div>`).join('')}</div>` : '';
    return `<article class="${esc(cardClass)}${isChecking ? ' is-checking' : ''}${isSel ? ' is-selected-draft' : ''}" data-draft-question-ordinal="${ord}" data-preview-ordinal="${ord}" data-preview-status="${isChecking ? 'checking' : 'verified'}" data-draft-question-id="${esc(q.id || '')}" data-job-id="${esc(q.jobId || telemetry.jobId || '')}" tabindex="0"><div class="${esc(metaClass)}"><b>Câu ${ord}</b>${badgeHTML}<span>${esc([topicLbl, typeLbl, lvlLbl].filter(Boolean).join(' · '))}</span></div><div class="telemetry-live-stem read-formula">${renderMarkdownKatexHTML(q.stem || '')}</div>${optsHTML}${explHTML}${rubricHTML}${dualHTML}</article>`;
  }).join('');
}

export function renderLivePaperPreviewHTML(telemetry, { teacher = true } = {}) {
  const liveQs = Array.isArray(telemetry?.previewQuestions) ? telemetry.previewQuestions : [];
  if (!liveQs.length) return '';
  const totalSlots = Number(telemetry.totalSlots || 0);
  const verifiedCount = countVerifiedPreviewQuestions(liveQs);
  const checkingCount = liveQs.length - verifiedCount;
  const passed = Math.max(Number(telemetry.passedCount || 0), verifiedCount);
  const pct = totalSlots > 0 ? Math.min(100, Math.max(0, Math.round((passed / totalSlots) * 100))) : 0;
  const summary = totalSlots > 0 ? `${passed}/${totalSlots} câu đạt (${pct}%)` : `${passed} câu đạt`;
  const checkingNote = checkingCount > 0 ? ` · ${checkingCount} câu đang kiểm` : '';
  return `<div class="matrix-paper-live-feed" data-live-paper-questions aria-live="polite"><div class="matrix-paper-live-head"><b>Xem trước câu hỏi vừa sinh</b><span>${esc(summary + checkingNote)}</span></div><div class="matrix-paper-live-list">${renderPreviewCardsMarkup(telemetry, { teacher, cardClass: 'matrix-paper-live-card', optClass: 'matrix-paper-live-opts', metaClass: 'matrix-paper-live-meta' })}</div></div>`;
}

export function renderLiveTelemetryHTML(telemetry, { teacher = true } = {}) {
  if (!telemetry || (!telemetry.providerFamily && !telemetry.fallbackFrom && !telemetry.totalBatches && !telemetry.totalSlots && !telemetry.previewQuestions?.length && telemetry.status === 'idle')) return '';
  const providerLabel = formatProviderDisplayLabel(telemetry.providerFamily) || 'Chờ kết nối AI';
  const fallbackLabel = telemetry.fallbackFrom ? formatProviderDisplayLabel(telemetry.fallbackFrom) : '';
  const reasonLabel = telemetry.fallbackReason ? formatFallbackReasonLabel(telemetry.fallbackReason) : '';
  const totalSlots = Number(telemetry.totalSlots || 0);
  const liveQs = Array.isArray(telemetry.previewQuestions) ? telemetry.previewQuestions : [];
  const verifiedCount = countVerifiedPreviewQuestions(liveQs);
  const checkingCount = liveQs.length - verifiedCount;
  const passed = Math.max(Number(telemetry.passedCount || 0), verifiedCount);
  const pct = totalSlots > 0 ? Math.min(100, Math.max(0, Math.round((passed / totalSlots) * 100))) : 0;
  const batchText = telemetry.totalBatches > 0
    ? `Lô ${telemetry.completedBatches || telemetry.batchIndex || 0}/${telemetry.totalBatches}`
    : '';
  const countText = totalSlots > 0 ? `${passed}/${totalSlots} câu (${pct}%)` : (passed > 0 ? `${passed} câu đã xong` : '');
  const topicMeta = telemetry.currentSection || [telemetry.matrixTopic, telemetry.matrixLevelLabel].filter(Boolean).join(' · ');
  const metaParts = [batchText, countText].filter(Boolean).join(' · ');
  const connBadge = telemetry.status === 'disconnected'
    ? `<span class="matrix-fallback-chip" data-telemetry-connection="disconnected">Mất kết nối · giữ ${verifiedCount} câu đã xong</span><button type="button" class="tiny-btn" data-action="matrix-reconnect">Nối lại luồng</button>`
    : telemetry.status === 'reconnecting'
      ? `<span class="matrix-fallback-chip" data-telemetry-connection="reconnecting">Đang nối lại… (giữ ${verifiedCount} câu)</span>`
      : telemetry.status === 'cancelled'
        ? `<span class="matrix-fallback-chip" data-telemetry-connection="cancelled">Đã dừng giữa chừng · đề chính giữ nguyên</span>`
        : '';
  const liveHeadSubtitle = telemetry.status === 'complete'
    ? 'Đã xong · chưa ghi vào đề chính, chờ thầy cô duyệt'
    : telemetry.status === 'cancelled'
      ? 'Đã dừng · giữ nguyên đề chính'
      : checkingCount > 0
        ? `Có ${checkingCount} câu đang giải độc lập (chưa cộng đạt)`
        : 'Câu nào xong hiện ngay ở bản nháp · chưa ghi vào đề chính';
  const liveFeedHTML = liveQs.length
    ? `<div class="telemetry-live-preview" data-live-questions-preview aria-live="polite">
    <div class="telemetry-live-head"><strong>Bản nháp câu hỏi vừa sinh (${verifiedCount}${totalSlots ? '/' + totalSlots : ''}${checkingCount ? ` · +${checkingCount} đang kiểm` : ''})</strong><span>${liveHeadSubtitle}</span></div>
    <div class="telemetry-live-list">${renderPreviewCardsMarkup(telemetry, { teacher })}</div>
   </div>`
    : '';
  return `<div class="matrix-telemetry-strip" data-telemetry-status="${esc(telemetry.status || 'idle')}">
  <div class="matrix-telemetry-top">
   <span class="matrix-provider-chip" data-provider-family="${esc(telemetry.providerFamily || '')}"><i></i>Kênh AI: <b>${esc(providerLabel)}</b></span>
   ${fallbackLabel ? `<span class="matrix-fallback-chip" data-fallback-from="${esc(telemetry.fallbackFrom)}">Dự phòng từ ${esc(fallbackLabel)}${reasonLabel ? ' · ' + esc(reasonLabel) : ''}</span>` : ''}
   ${topicMeta ? `<span class="matrix-topic-chip" data-matrix-topic-chip>Mục đang xử lý: ${esc(topicMeta)}</span>` : ''}
   ${connBadge}
   ${metaParts ? `<span class="matrix-batch-chip">${esc(metaParts)}</span>` : ''}
  </div>
  ${totalSlots > 0 ? `<div class="matrix-telemetry-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${totalSlots}" aria-valuenow="${passed}" aria-label="Tiến độ sinh câu thực tế theo lô"><span style="width:${pct}%"></span></div>` : ''}
  ${telemetry.statusText ? `<p class="matrix-telemetry-note">${esc(telemetry.statusText)}</p>` : ''}
  ${liveFeedHTML}
 </div>`;
}

export async function cancelMatrixJob(examId, jobId, { fetchImpl = globalThis.fetch, telemetry = null, onTelemetry } = {}) {
  let job = null;
  let cancelOk = !examId || !jobId || typeof fetchImpl !== 'function';
  if (examId && jobId && typeof fetchImpl === 'function') {
    const res = await fetchImpl(`/api/exams/${encodeURIComponent(examId)}/proposals/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() },
      body: '{}',
    });
    if (res.ok) {
      job = await res.json().catch(() => null);
      cancelOk = !job || !job.status || job.status === 'cancelled';
    }
  }
  const nextTelemetry = telemetry
    ? (cancelOk
      ? reduceProposalSseState(telemetry, { type: 'progress', data: { type: 'cancelled', jobId: String(jobId || telemetry.jobId || '') } })
      : (job && job.status ? reduceProposalSseState(telemetry, { type: 'patch', data: job }) : telemetry))
    : null;
  if (nextTelemetry) onTelemetry?.(nextTelemetry);
  return { job, telemetry: nextTelemetry };
}

function isTerminalProposalFrame(rec) {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.type === 'patch' && rec.data?.status && rec.data.status !== 'running') return true;
  if (rec.type === 'progress' && ['complete', 'early_stopped', 'cancelled', 'error'].includes(String(rec.data?.type || ''))) return true;
  return false;
}

export async function streamProposalEvents(examId, jobId, { fetchImpl = globalThis.fetch, signal, headers = {}, after = 0, maxReconnects = 0, reconnectDelayMs = 400, onFrame, onDisconnect, onReconnect } = {}) {
  if (!examId || !jobId || typeof fetchImpl !== 'function') return { supported: false, frames: [], lastEventId: Number(after) || 0, completed: false, reconnectCount: 0 };
  const frames = [];
  let lastEventId = Number(after) || 0;
  let completed = false;
  let reconnectCount = 0;
  let everSupported = false;
  const sleepAbortable = ms => new Promise((resolve, reject) => {
    if (signal?.aborted) { const e = new Error('Đã dừng luồng tiến độ.'); e.name = 'AbortError'; reject(e); return; }
    const timer = setTimeout(() => { signal?.removeEventListener?.('abort', onAb); resolve(); }, ms);
    const onAb = () => { clearTimeout(timer); const e = new Error('Đã dừng luồng tiến độ.'); e.name = 'AbortError'; reject(e); };
    signal?.addEventListener?.('abort', onAb, { once: true });
  });

  for (let attempt = 0; attempt <= Math.max(0, Number(maxReconnects) || 0); attempt++) {
    if (signal?.aborted) { const e = new Error('Đã dừng luồng tiến độ.'); e.name = 'AbortError'; throw e; }
    if (attempt > 0) {
      reconnectCount = attempt;
      onReconnect?.({ attempt, lastEventId });
      await sleepAbortable(Math.max(0, Number(reconnectDelayMs) || 0));
    }
    const reqHeaders = { ...db.workspaceHeaders(), ...headers, Accept: 'text/event-stream' };
    if (lastEventId > 0) reqHeaders['Last-Event-ID'] = String(lastEventId);
    let response;
    try {
      response = await fetchImpl(`/api/exams/${encodeURIComponent(examId)}/proposals/${encodeURIComponent(jobId)}/events`, {
        method: 'GET',
        signal,
        headers: reqHeaders,
      });
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) throw error;
      if (everSupported && attempt < maxReconnects) {
        onDisconnect?.({ attempt, lastEventId, error });
        continue;
      }
      return { supported: everSupported, frames, lastEventId, completed: false, reconnectCount, disconnected: everSupported };
    }
    const ct = String(response?.headers?.get?.('content-type') || '');
    if (!response?.ok || !ct.includes('text/event-stream') || !response.body?.getReader) {
      if (everSupported && attempt < maxReconnects) {
        onDisconnect?.({ attempt, lastEventId, status: response?.status });
        continue;
      }
      return { supported: everSupported, frames, lastEventId, completed: false, reconnectCount, disconnected: everSupported };
    }
    everSupported = true;
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '';
    const emitBatch = records => {
      for (const rec of records) {
        const numId = rec.id != null && Number.isFinite(Number(rec.id)) ? Number(rec.id) : null;
        if (numId !== null && numId <= lastEventId) continue;
        if (numId !== null) lastEventId = numId;
        frames.push(rec);
        if (isTerminalProposalFrame(rec)) completed = true;
        onFrame?.(rec);
      }
    };
    let streamErrored = false;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseProposalSse(buffer);
        buffer = parsed.rest;
        emitBatch(parsed.records);
      }
      if (buffer.trim()) {
        const parsed = parseProposalSse(buffer + '\n\n');
        emitBatch(parsed.records);
      }
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) throw error;
      streamErrored = true;
      onDisconnect?.({ attempt, lastEventId, error });
    } finally {
      try { await reader?.cancel?.(); } catch { }
    }
    if (completed) break;
    if (!streamErrored && attempt < maxReconnects && !signal?.aborted) {
      // Stream ended before terminal frame (e.g. proxy drop): reconnect cleanly from Last-Event-ID
      onDisconnect?.({ attempt, lastEventId, reason: 'eof_before_complete' });
      continue;
    }
    if (attempt >= maxReconnects) break;
  }
  return { supported: everSupported, frames, lastEventId, completed, reconnectCount, disconnected: everSupported && !completed };
}

export function describeActiveEngine(status) {
  const cfg = status?.config || {};
  const fr = cfg.fixedRouter || {};
  const routeGen = cfg.routes?.generate || '';
  const routeCheck = cfg.routes?.check || routeGen;
  const hasDs = Boolean(cfg.deepseek?.hasKey || cfg.deepseek?.configured);
  const hasGem = Boolean((cfg.gemini?.hasKey && cfg.gemini?.freeTierConfirmed) || cfg.gemini?.configured);
  const fallbackProvider = status?.aiProvider || 'ollama';
  const fallbackModel = status?.model || '';
  if (!status?.fixture && routeGen === 'agy' && fr.agyAvailable) {
    const genModel = fr.agyModel || 'gemini-4-hydrogen-medium';
    const revModel = routeCheck === 'agy' ? (fr.agyFastModel || genModel) : (routeCheck === 'deepseek' && hasDs ? (cfg.deepseek?.reasonerModel || cfg.deepseek?.model || genModel) : (routeCheck === 'gemini' && hasGem ? (cfg.gemini?.checkModel || cfg.gemini?.model || genModel) : (fr.agyFastModel || genModel)));
    const dest = routeCheck === 'deepseek' && hasDs ? 'AGY CLI và DeepSeek API' : (routeCheck === 'gemini' && hasGem ? 'AGY CLI và Gemini API' : 'AGY CLI');
    return { destination: dest, genModel, revModel };
  }
  if (!status?.fixture && fr.enabled !== false && (fr.agyAvailable || hasDs || hasGem)) {
    if (fr.agyAvailable) {
      const genModel = fr.agyModel || 'gemini-4-hydrogen-medium';
      const revModel = hasDs ? (cfg.deepseek?.reasonerModel || cfg.deepseek?.model || genModel) : (fr.agyFastModel || genModel);
      const dest = hasDs ? 'AGY CLI và DeepSeek API' : (hasGem ? 'AGY CLI và Gemini API' : 'AGY CLI');
      return { destination: dest, genModel, revModel };
    }
    if (hasDs) {
      return { destination: 'DeepSeek API', genModel: cfg.deepseek?.model || 'deepseek-chat', revModel: cfg.deepseek?.reasonerModel || cfg.deepseek?.model || 'deepseek-reasoner' };
    }
    if (hasGem) {
      return { destination: 'Gemini API của Google', genModel: cfg.gemini?.model || fallbackModel, revModel: cfg.gemini?.checkModel || cfg.gemini?.model || fallbackModel };
    }
  }
  const mapLabel = p => {
    const k = String(p || '').toLowerCase();
    if (k.startsWith('agy')) return 'AGY CLI';
    if (k.startsWith('deepseek')) return 'DeepSeek API';
    if (k === 'gemini' || k.startsWith('gemini')) return 'Gemini API của Google';
    return 'Ollama trên máy';
  };
  const destinations = [fallbackProvider, status?.reviewer?.provider || fallbackProvider];
  return { destination: [...new Set(destinations)].map(mapLabel).join(' và '), genModel: fallbackModel, revModel: status?.reviewer?.model || fallbackModel };
}

const THOUGHT_STATUS_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const THOUGHT_TOOL_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><circle cx="11.5" cy="14.5" r="2.5"/><path d="m13.5 16.5 2 2"/></svg>';

/** Làm sạch văn bản hiển thị trong chat: ẩn JSON thô khi stream và rút gọn dấu chấm kéo dài. */
export function sanitizeChatDisplayText(raw) {
  let text = String(raw ?? '');
  const trimmed = text.trim();
  if (/^```(?:json)?\s*\{/i.test(trimmed) || trimmed.startsWith('{')) {
    const fenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try {
      const parsed = JSON.parse(fenced);
      if (parsed && typeof parsed === 'object' && typeof parsed.message === 'string') text = parsed.message;
    } catch {
      const m = fenced.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)/);
      if (m) {
        try { text = JSON.parse(`"${m[1]}"`); } catch { text = m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
      } else {
        text = '';
      }
    }
  }
  return text.replace(/\.{4,}/g, '…').replace(/\n{3,}/g, '\n\n');
}

/** Hiển thị danh sách các bước suy nghĩ theo phong cách Thoughts của NotebookLM. */
export function renderThoughtsHTML(thoughts, { open = false, running = false, label = 'Quá trình suy nghĩ' } = {}) {
  const items = Array.isArray(thoughts) ? thoughts.filter(t => t && (t.title || t.detail)) : [];
  if (!items.length) return '';
  const rows = items.map(item => {
    const isTool = item.kind === 'tool';
    return `<li class="ai-thought-item ${isTool ? 'is-tool' : ''}"><span class="ai-thought-icon">${isTool ? THOUGHT_TOOL_SVG : THOUGHT_STATUS_SVG}</span><div class="ai-thought-body">${item.title ? `<div class="ai-thought-title">${esc(item.title)}</div>` : ''}${item.detail ? `<p class="ai-thought-detail">${esc(item.detail)}</p>` : ''}</div></li>`;
  }).join('');
  return `<details class="ai-thoughts-panel ${running ? 'is-running' : ''}" ${open ? 'open' : ''}><summary class="ai-thoughts-summary"><span class="ai-thoughts-dot" aria-hidden="true"></span><span>${esc(label)}</span><span class="ai-thoughts-chevron" aria-hidden="true"></span></summary><ul class="ai-thoughts-list">${rows}</ul></details>`;
}

export function renderAutoCreateCardHTML(state){
 const phases=state?.phases||{};
 const stepsHTML=AUTO_CREATE_STEPS.map((step,idx)=>{
  const st=phases[step.phase]||'pending';
  const cls=st==='done'?'is-done':st==='running'?'is-active':st==='error'?'is-error':'';
  return `<li class="auto-create-step ${cls}" data-phase="${step.phase}"><span class="auto-create-step-num">${st==='done'?'✓':idx+1}</span><span>${esc(step.label)}</span></li>`;
 }).join('');
 const thoughtsHTML=processingLogHTML((state?.thoughts||[]).filter(Boolean).map(item=>[item.title,item.detail].filter(Boolean).join(' · ')));
 const sectionHTML=state?.currentSection
  ?`<p class="auto-create-section-meta" data-auto-create-section>Mục ma trận đang xử lý: <b>${esc(state.currentSection)}</b></p>`
  :'';
 const batchMeta=(state?.totalSlots||state?.completedCount)
  ?`<p class="auto-create-batch-meta">Tiến độ: ${state.completedCount||0}/${state.totalSlots||state.completedCount||0} câu${state?.currentSection?` · ${esc(state.currentSection)}`:''}</p>`
  :'';
 const draftQs=Array.isArray(state?.draftQuestions)?state.draftQuestions:[];
 const draftPreviewHTML=draftQs.length
  ?`<div class="auto-create-draft-preview" data-auto-create-draft-preview aria-live="polite"><div class="telemetry-live-head"><strong>Bản nháp câu đã hoàn tất (${draftQs.length}${state?.totalSlots?'/'+state.totalSlots:''})</strong><span>${state?.applied?'Đã áp vào đề chính':'Bản nháp — chưa ghi đè đề chính'}</span></div><div class="telemetry-live-list">${draftQs.map((q,i)=>{
   const ord=Number(q.ordinal)||i+1;
   const typeLbl=QUESTION_TYPES[q.type]||q.type||'Trắc nghiệm';
   const lvlLbl=Number.isInteger(q.level)?(LEVELS[q.level]||''):'';
   return `<article class="telemetry-live-card" data-draft-question-ordinal="${ord}"><div class="telemetry-live-meta"><b>Câu ${ord}</b><span>${esc([q.topic,typeLbl,lvlLbl].filter(Boolean).join(' · '))}</span></div><div class="telemetry-live-stem read-formula">${renderMarkdownKatexHTML(q.stem||'')}</div></article>`;
  }).join('')}</div></div>`
  :'';
 const doneCount=state?.complete?.questions?.length??state?.complete?.totalQuestions??state?.totalSlots??0;
 const donePts=state?.complete?.totalPoints??10;
 const summaryHTML=state?.complete
  ?(state?.awaitingApproval
   ?`<p class="auto-create-summary">Đã hoàn tất bản nháp ${doneCount} câu (${donePts} điểm). Xem kỹ trước khi bấm áp dụng vào đề chính.</p>`
   :`<p class="auto-create-summary">Đã áp ${doneCount} câu (${donePts} điểm) lên trang A4.</p>`)
  :'';
 const consentHTML=state?.needsConsent
  ?`<div class="auto-create-consent"><p role="alert">${esc(state.error||'Cần xác nhận cho phép gửi nội dung tới AI trước khi tự động soạn đề.')}</p><label class="consent"><input type="checkbox" data-auto-save-consent> Ghi nhớ cho toàn không gian làm việc</label><div class="auto-create-actions"><button type="button" class="primary" data-action="auto-create-consent-retry">✓ Cho phép &amp; Tự động soạn ngay</button></div></div>`
  :'';
 const errHTML=!state?.needsConsent&&state?.error
  ?`<p class="auto-create-error" role="alert">${esc(state.error)}</p>`
  :'';
 const closeBtn=!state?.running?'<button type="button" class="auto-create-dismiss" data-action="auto-create-dismiss" title="Đóng thẻ tiến độ" aria-label="Đóng thẻ tiến độ">✕</button>':'';
 const approvalBtns=state?.awaitingApproval
  ?'<button type="button" class="primary" data-action="auto-create-apply">✓ Áp bản nháp vào đề chính</button><button type="button" data-action="auto-create-discard">Giữ đề cũ</button>'
  :'';
 const showConnectBtn=!state?.running&&!state?.complete&&!state?.needsConsent&&(Boolean(state?.error)||['error','cancelled','early_stopped'].includes(state?.status));
 const retryBtn=!state?.running&&!state?.complete&&!state?.needsConsent&&['error','cancelled','early_stopped'].includes(state?.status)
  ?'<button type="button" class="primary" data-action="auto-create-retry">Thử lại</button>'
  :'';
 const connectBtn=showConnectBtn
  ?'<button type="button" data-action="connections">⚙ Thiết lập kết nối AI</button>'
  :'';
 const controlsHTML=`<div class="auto-create-actions">${state?.running?'<button type="button" data-action="auto-create-cancel">Dừng</button>':''}${approvalBtns}${retryBtn}${connectBtn}<button type="button" class="ghost" data-action="open-manual-matrix">Mở bảng ma trận chi tiết</button></div>`;
 return `<div class="auto-create-card" data-status="${esc(state?.status||'running')}" role="region" aria-label="Tự động soạn đề"><div class="auto-create-head"><b>Tự động soạn đề</b><div class="auto-create-head-right"><span class="auto-create-status">${esc(state?.statusText||'Đang khởi chạy…')}</span>${closeBtn}</div></div>${processingDetailsHTML({key:state?.progressKey||"auto-create",label:state?.statusText||"Tiến độ soạn đề",running:Boolean(state?.running),meta:state?.totalSlots?`Đã tạo ${state.completedCount||0}/${state.totalSlots} câu`:"",content:`<ol class="auto-create-steps">${stepsHTML}</ol>${sectionHTML}${batchMeta}${thoughtsHTML}`})}${draftPreviewHTML}${summaryHTML}${consentHTML}${errHTML}${controlsHTML}</div>`;
}

export async function streamAutoCreateExam(examId, payload, { fetchImpl = fetch, signal, headers = {}, onEvent } = {}) {
  const response = await fetchImpl(`/api/exams/${encodeURIComponent(examId)}/agent/auto-create`, {
    method: 'POST',
    signal,
    headers: { ...db.workspaceHeaders(), ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const ct = String(response.headers?.get?.('content-type') || '');
  if (!response.ok) {
    let errBody = {};
    try { errBody = await response.json(); } catch { }
    const err = new Error(extractApiErrorMessage(errBody, 'Chưa bắt đầu được luồng tự động soạn đề.'));
    err.code = errBody.code || errBody.detail?.code || (response.status === 409 ? 'stale_snapshot' : 'auto_create_error');
    err.status = response.status;
    throw err;
  }
  if (!ct.includes('text/event-stream') || !response.body?.getReader) {
    const jsonRes = await response.json();
    onEvent?.('complete', jsonRes);
    return jsonRes;
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', completeData = null;
  const handleRecords = records => {
    for (const rec of records) {
      onEvent?.(rec.type, rec.data);
      if (rec.type === 'error') {
        const err = new Error(rec.data?.error || 'Lỗi trong quá trình tự động soạn đề.');
        err.code = rec.data?.code || 'auto_create_error';
        err.status = rec.data?.status || 500;
        throw err;
      }
      if (rec.type === 'complete') completeData = rec.data;
      if (rec.type === 'early_stopped') completeData = { ...rec.data, status: 'early_stopped' };
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseAutoCreateSse(buffer);
      buffer = parsed.rest;
      handleRecords(parsed.records);
    }
    if (buffer.trim()) {
      const parsed = parseAutoCreateSse(buffer + '\n\n');
      handleRecords(parsed.records);
    }
  } finally {
    try { await reader?.cancel?.(); } catch { }
  }
  if (!completeData) throw new Error('Kết nối bị ngắt trước khi hoàn tất bộ đề.');
  return completeData;
}

export async function runAutoCreateExam(ctx, promptText, opts = {}) {
  const prompt = String(promptText || '').trim();
  if (!prompt) throw new Error('Vui lòng nhập yêu cầu đề cần soạn.');
  const exam = ctx.exam();
  if (!exam?.id) throw new Error('Chưa có đề đang mở để tự động soạn.');
  const examId = opts.examId || exam.id;
  ctx.setAssistantOpen?.(true);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const doc = typeof document !== 'undefined' ? document : null;
  if (doc) {
    doc.querySelector('.workspace')?.classList.remove('chat-hidden', 'focus-mode');
    doc.querySelector('.assistant')?.classList.add('open');
  }
  const host = opts.host || doc?.querySelector('.assistant-body') || null;
  let container = null;
  if (host && doc) {
    host.querySelectorAll('.auto-create-session').forEach(node => {
      const st = node.querySelector('.auto-create-card')?.dataset.status;
      if (st && st !== 'running') node.remove();
    });
    container = doc.createElement('section');
    container.className = 'auto-create-session';
    host.append(container);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (opts.signal?.aborted) controller.abort();
  else opts.signal?.addEventListener?.('abort', onAbort, { once: true });

  const state = {
    status: 'running',
    running: true,
    statusText: 'Đang lập kế hoạch & ma trận…',
    phases: { plan: 'running', swarm: 'pending', goal: 'pending', apply: 'pending' },
    thoughts: [{ id: 'init', kind: 'thinking', title: 'Khởi động quy trình soạn đề', detail: 'Đang kết nối bộ điều phối AI phù hợp nhất trên hệ thống.' }],
    currentSection: '',
    draftQuestions: [],
    totalBatches: 0,
    completedBatches: 0,
    completedCount: 0,
    totalSlots: 0,
    lastModel: '',
    complete: null,
    awaitingApproval: false,
    applied: false,
    needsConsent: false,
    error: '',
  };
  const upsertThought = item => {
    if (!item || (!item.title && !item.detail)) return;
    const id = item.id || `t-${state.thoughts.length}`;
    const idx = state.thoughts.findIndex(t => t.id === id);
    const entry = { id, kind: item.kind || 'thinking', title: String(item.title || ''), detail: String(item.detail || '') };
    if (idx >= 0) state.thoughts[idx] = entry; else state.thoughts.push(entry);
  };

  let commitComplete = null;
  const paint = () => {
    if (!container) return;
    mountChatFeedback(doc?.querySelector('.assistant'),{busy:state.running});
    const liveHost = doc?.querySelector('.assistant-body');
    if (liveHost && !liveHost.contains(container)) liveHost.append(container);
    container.innerHTML = renderAutoCreateCardHTML(state);
    const cancelBtn = container.querySelector('[data-action="auto-create-cancel"]');
    if (cancelBtn) cancelBtn.onclick = () => { controller.abort(); };
    const manualBtn = container.querySelector('[data-action="open-manual-matrix"]');
    if (manualBtn) manualBtn.onclick = () => {
      if (state.running) controller.abort();
      opts.onOpenManualMatrix?.(ctx, prompt);
    };
    const consentBtn = container.querySelector('[data-action="auto-create-consent-retry"]');
    if (consentBtn) consentBtn.onclick = () => {
      const saveWs = Boolean(container.querySelector('[data-auto-save-consent]')?.checked);
      if (saveWs) exam.aiConsent = true;
      container.remove();
      void runAutoCreateExam(ctx, prompt, { ...opts, consentGiven: true, saveWorkspaceConsent: saveWs, explicitWorkspaceConsent: saveWs });
    };
    const retryBtn = container.querySelector('[data-action="auto-create-retry"]');
    if (retryBtn) retryBtn.onclick = () => {
      container.remove();
      void runAutoCreateExam(ctx, prompt, { ...opts });
    };
    const applyBtn = container.querySelector('[data-action="auto-create-apply"]');
    if (applyBtn && commitComplete) applyBtn.onclick = async () => {
      try { await commitComplete(); }
      catch (error) {
        state.awaitingApproval = false;
        state.status = 'error';
        state.statusText = 'Chưa thể áp bản nháp';
        state.error = error.message;
        paint();
      }
    };
    const discardBtn = container.querySelector('[data-action="auto-create-discard"]');
    if (discardBtn) discardBtn.onclick = () => {
      state.awaitingApproval = false;
      state.status = 'cancelled';
      state.statusText = 'Đã giữ nguyên đề cũ (không áp bản nháp).';
      paint();
    };
    const dismissBtn = container.querySelector('[data-action="auto-create-dismiss"]');
    if (dismissBtn) dismissBtn.onclick = () => { container.remove(); };
    const activeHost = liveHost || host;
    if (activeHost && typeof activeHost.scrollTop === 'number') activeHost.scrollTop = activeHost.scrollHeight;
  };
  paint();

  const currentDocs = Array.isArray(exam.assistantSources)
    ? (exam.docs || []).filter(d => exam.assistantSources.includes(d.id))
    : (exam.docs || []);
  const attachedSources = opts.sources || currentDocs.flatMap(d => selectedDocumentPages(exam, d)
    .filter(p => p?.text?.trim())
    .map(p => ({
      docId: d.id,
      name: d.name,
      page: p.number,
      location: d.name + ' · ' + sourcePageLabel(d, p.number),
      text: p.text,
    })));

  const requestPayload = {
    prompt,
    subject: opts.subject ?? exam.subject ?? null,
    grade: opts.grade ?? exam.grade ?? null,
    durationMinutes: opts.durationMinutes ?? exam.minutes ?? null,
    expectedRevision: exam.revision ?? null,
    sourceIds: opts.sourceIds ?? (exam.assistantSources || []),
    sources: attachedSources,
    strictTeacherOnly: opts.strictTeacherOnly !== undefined ? Boolean(opts.strictTeacherOnly) : Boolean(exam.strictTeacherOnly),
    curriculumMode: opts.curriculumMode || (exam.curriculumMode === 'custom_source' ? 'custom_source' : 'gdpt2018'),
    consentGiven: opts.consentGiven !== undefined ? Boolean(opts.consentGiven) : Boolean(exam.aiConsent),
    saveWorkspaceConsent: Boolean(opts.explicitWorkspaceConsent === true || (opts.saveWorkspaceConsent === true && !opts.onOpenManualMatrix)),
    campaignId: opts.campaignId ?? null,
    persistToStore: opts.persistToStore === true,
  };

  try {
    const complete = await streamAutoCreateExam(examId, requestPayload, {
      fetchImpl,
      signal: controller.signal,
      onEvent: (type, data) => {
        if (type === 'thought' && data) {
          upsertThought(data);
          paint();
        } else if (type === 'step' && data?.phase) {
          state.phases[data.phase] = data.status || 'running';
          if (data.totalBatches) state.totalBatches = data.totalBatches;
          if (data.totalQuestions || data.totalSlots) state.totalSlots = data.totalQuestions || data.totalSlots;
          if (data.message) state.statusText = data.message;
          else if (data.phase === 'plan' && data.status === 'done') state.statusText = `Đã lập ma trận ${data.totalQuestions || ''} câu · ${data.subject || ''} ${data.grade || ''}`.trim();
          else if (data.phase === 'swarm' && data.status === 'done') state.statusText = `Đã soạn xong ${data.completedCount || state.completedCount || 0}/${state.totalSlots || data.completedCount || state.completedCount || 0} câu đúng ma trận`;
          else if (data.phase === 'goal' && data.status === 'done') state.statusText = data.ok === false ? 'Bộ kiểm tra còn ghi nhận vấn đề.' : 'Đã kiểm tra xong cấu trúc đề';
          else if (data.phase === 'apply' && data.status === 'done') state.statusText = 'Đang nạp lên trang A4…';
          if (data.phase === 'plan' && data.status === 'done') {
            upsertThought({ id: 'plan-done', kind: 'thinking', title: `Chốt ma trận ${data.totalQuestions || ''} câu`.trim(), detail: state.statusText });
          } else if (data.phase === 'swarm' && data.status === 'done') {
            upsertThought({ id: 'swarm-done', kind: 'thinking', title: `Hoàn tất soạn ${data.completedCount || state.completedCount || 0} câu`, detail: state.currentSection ? `${state.currentSection} · ${state.statusText}` : state.statusText });
          } else if (data.phase === 'goal' && data.status === 'done') {
            upsertThought({ id: 'goal-done', kind: 'thinking', title: 'Kiểm định & chuẩn hóa hoàn tất', detail: state.statusText });
          }
          paint();
        } else if (type === 'question_done' || type === 'question_ready' || type === 'question_draft' || type === 'item_done') {
          const incoming = Array.isArray(data?.previewQuestions) ? data.previewQuestions : Array.isArray(data?.questions) ? data.questions : data?.question ? [data.question] : data?.stem ? [data] : [];
          if (incoming.length) {
            state.draftQuestions = mergePreviewQuestions(state.draftQuestions, incoming);
            state.completedCount = Math.max(state.completedCount, Number(data?.completedCount || 0), state.draftQuestions.length);
          }
          if (data?.totalSlots || data?.totalQuestions) state.totalSlots = Number(data.totalSlots || data.totalQuestions) || state.totalSlots;
          const sec = [data?.matrixSection || data?.section, data?.matrixTopic || data?.topic || incoming[0]?.topic, data?.matrixLevelLabel || data?.levelLabel].filter(Boolean).join(' · ');
          if (sec) state.currentSection = sec;
          const ord = Number(incoming[incoming.length - 1]?.ordinal) || state.draftQuestions.length;
          state.statusText = `Đã xong câu ${ord}${state.totalSlots ? `/${state.totalSlots}` : ''}${sec ? ` (${sec})` : ''} · Đang hiện ở bản nháp`;
          paint();
        } else if (type === 'batch' && data) {
          state.completedBatches += 1;
          if (data.totalBatches) state.totalBatches = data.totalBatches;
          if (data.completedCount != null) state.completedCount = data.completedCount;
          if (data.totalSlots) state.totalSlots = data.totalSlots;
          if (data.model) state.lastModel = data.model;
          const incoming = Array.isArray(data.previewQuestions) ? data.previewQuestions : (Array.isArray(data.questions) ? data.questions : []);
          if (incoming.length) {
            state.draftQuestions = mergePreviewQuestions(state.draftQuestions, incoming);
            state.completedCount = Math.max(state.completedCount, state.draftQuestions.length);
          }
          const batchMeta = [data.matrixSection || data.section, data.matrixTopic || data.topic, data.matrixLevelLabel || data.levelLabel].filter(Boolean).join(' · ');
          if (batchMeta) state.currentSection = batchMeta;
          state.statusText = `Đang soạn${batchMeta ? ` ${batchMeta}` : ''} · ${state.completedCount}/${state.totalSlots || state.completedCount} câu`;
          upsertThought({ id: `batch-${state.completedBatches}`, kind: 'thinking', title: batchMeta ? `Soạn xong mục ${batchMeta}` : 'Đã soạn xong phần câu hỏi', detail: `Tiến độ ${state.completedCount}/${state.totalSlots || state.completedCount} câu theo đúng ma trận.` });
          paint();
        } else if (type === 'verify' && data) {
          state.statusText = data.repairing
            ? `Đang rà soát & chuẩn hóa ${data.issueCount || 0} mục trong đề…`
            : data.ok === false ? `Cần kiểm tra lại ${data.issueCount || 0} mục trong đề.` : `Đã kiểm tra cấu trúc: ${data.totalQuestions || 0} câu · ${data.totalPoints ?? 10} điểm`;
          upsertThought({ id: `verify-${data.round || 1}`, kind: 'thinking', title: data.repairing ? 'Chuẩn hóa đề' : 'Kiểm định chất lượng đề', detail: state.statusText });
          paint();
        }
      },
    });

    if (ctx.exam()?.id !== examId) throw new Error('Đã chuyển sang đề khác trong lúc AI đang soạn.');
    if (complete.status === 'early_stopped') {
      state.running = false;
      state.status = 'early_stopped';
      state.phases.swarm = 'error';
      state.totalSlots = complete.totalSlots ?? state.totalSlots;
      const partial = complete.partialQuestions ?? complete.questions ?? [];
      state.draftQuestions = mergePreviewQuestions([], partial);
      state.completedCount = state.draftQuestions.length;
      const reasons = { invalid_response: 'AI trả về lô câu hỏi chưa hợp lệ.', provider_unconfigured: 'Chưa thiết lập kết nối AI. Bấm “Thiết lập kết nối AI” để cấu hình.', provider_unavailable: 'Kênh AI chưa phản hồi.', provider_timeout: 'Đã hết thời gian chờ AI.', timeout: 'Đã hết thời gian chờ AI.', near_deadline: 'Đã tới giới hạn của lượt sinh đề.', call_budget: 'Đã hết số lần gọi AI cho lượt này.' };
      state.statusText = `Đã dừng ở ${state.completedCount}/${state.totalSlots} câu. Đề chính được giữ nguyên.`;
      state.error = reasons[complete.stoppedReason] || 'AI chưa hoàn thành lượt soạn đề.';
      paint();
      return { ok: false, code: 'early_stopped', reason: complete.stoppedReason, error: state.statusText + ' ' + state.error, partialQuestions: partial };
    }
    if (Array.isArray(complete.questions) && complete.questions.length) {
      state.draftQuestions = mergePreviewQuestions(state.draftQuestions, complete.questions.map((q, idx) => ({ ...q, ordinal: Number(q.ordinal) || idx + 1 })));
    }
    const applyCompleteNow = async () => {
      const current = ctx.exam();
      if (current?.id !== examId || (current.revision ?? null) !== requestPayload.expectedRevision) {
        const error = new Error(current?.id !== examId
          ? 'Đã chuyển sang đề khác. Hãy mở đúng đề và tạo lại bản nháp.'
          : 'Đề đã được chỉnh sửa kể từ lúc yêu cầu AI. Hãy tạo lại bản nháp từ phiên bản đang mở.');
        error.code = 'stale_snapshot';
        throw error;
      }
      const applyChange = arg => {
        const target = arg || ctx.exam();
        target.questions = (Array.isArray(complete.questions) ? complete.questions : []).map(q => ({ ...q, v: q?.v ?? 1, check: q?.check ?? null }));
        if (Array.isArray(complete.matrix) && complete.matrix.length) {
          target.matrix = complete.matrix;
          target.matrixConfirmed = true;
        }
        if (complete.title) target.title = complete.title;
        if (complete.subject) target.subject = complete.subject;
        if (complete.grade != null) target.grade = String(complete.grade);
        if (complete.minutes) target.minutes = Number(complete.minutes);
        target.sample = false;
        target.fullExam = true;
      };
      ctx.change('AI tự động soạn đề', applyChange);
      const updatedExam = ctx.exam();
      const undoRevision = updatedExam.revision;
      const modelsText = Array.isArray(complete.stats?.modelsUsed) && complete.stats.modelsUsed.length
        ? ` · Mô hình: ${complete.stats.modelsUsed.join(', ')}`
        : '';
      const rawSummary = complete.message
        ? String(complete.message).replace(/\s*trong\s+\d+(?:[.,]\d+)?s\s*\(\d+\s*vòng tự sửa\)\.?/gi, '.')
        : '';
      const chatSummary = rawSummary || `Đã tự động soạn xong ${complete.questions?.length || 0} câu hỏi bản nháp (tổng ${complete.totalPoints ?? 10} điểm)${modelsText}. Có thể bấm Hoàn tác để về bản trước.`;
      updatedExam.chat = Array.isArray(updatedExam.chat) ? updatedExam.chat : [];
      updatedExam.chat.push({
        role: 'assistant',
        text: chatSummary,
        at: Date.now(),
        undoRevision,
        thoughts: state.thoughts.slice(),
        modelUsed: complete.stats?.modelsUsed?.[0] || complete.stats?.orchestratorModel || '',
        autoCreateStats: complete.stats || null,
      });
      await ctx.persist?.();
      ctx.render?.();
      if (requestPayload.consentGiven && requestPayload.saveWorkspaceConsent) {
        try { globalThis.window?.dispatchEvent?.(new CustomEvent('mach:workspace-consent-saved')); } catch { }
      }

      if (opts.campaignId) {
        try {
          await fetchImpl(`/api/campaigns/${encodeURIComponent(opts.campaignId)}/link-exam`, {
            method: 'POST',
            headers: { ...db.workspaceHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ examId: updatedExam.id }),
          });
        } catch { }
        try {
          globalThis.window?.dispatchEvent?.(new CustomEvent('mach:campaign-updated', {
            detail: { campaignId: opts.campaignId, examId: updatedExam.id },
          }));
        } catch { }
      }

      state.running = false;
      state.awaitingApproval = false;
      state.applied = true;
      state.status = 'complete';
      state.phases = { plan: 'done', swarm: 'done', goal: 'done', apply: 'done' };
      state.complete = complete;
      state.statusText = 'Hoàn tất · Đã áp lên trang A4';
      paint();
      ctx.toast?.('Đã tự động soạn đề xong. Mọi câu ở trạng thái bản nháp · bấm Hoàn tác nếu muốn quay lại.');
      return undoRevision;
    };
    if (opts.requireApproval) {
      let applying = null;
      commitComplete = () => {
        if (!applying) {
          if (!state.awaitingApproval) return Promise.reject(new Error('Bản nháp này đã đóng.'));
          state.awaitingApproval = false;
          state.statusText = 'Đang áp bản nháp vào đề chính…';
          paint();
          applying = applyCompleteNow();
        }
        return applying;
      };
      state.running = false;
      state.awaitingApproval = true;
      state.applied = false;
      state.status = 'review';
      state.phases = { plan: 'done', swarm: 'done', goal: 'done', apply: 'pending' };
      state.complete = complete;
      state.statusText = 'Hoàn tất bản nháp · Chờ thầy cô duyệt để áp vào đề chính';
      paint();
      return { ok: true, awaitingApproval: true, complete, apply: commitComplete };
    }
    const undoRevision = await applyCompleteNow();
    return { ok: true, undoRevision, complete };
  } catch (error) {
    state.running = false;
    if (error?.code === 'consent_required') {
      state.status = 'consent_required';
      state.needsConsent = true;
      state.statusText = 'Cần xác nhận cho phép AI';
      state.error = error.message;
      paint();
      return { ok: false, code: 'consent_required', error: error.message };
    }
    const aborted = error?.name === 'AbortError';
    state.status = aborted ? 'cancelled' : 'error';
    state.statusText = aborted ? 'Đã dừng tự động soạn đề' : 'Chưa hoàn tất tự động soạn đề';
    state.error = aborted ? 'Đã dừng theo yêu cầu. Nội dung đề cũ được giữ nguyên.' : (error?.message || 'Đã xảy ra lỗi khi tự động soạn đề.');
    const activePhase = AUTO_CREATE_STEPS.find(s => state.phases[s.phase] === 'running')?.phase;
    if (activePhase) state.phases[activePhase] = 'error';
    paint();
    if (opts.rethrow) throw error;
    return { ok: false, code: error?.code || (aborted ? 'cancelled' : 'auto_create_error'), error: state.error };
  } finally {
    opts.signal?.removeEventListener?.('abort', onAbort);
  }
}

export function matrixFailureMessage(error) {
  const text = String(error?.message || 'Chưa hoàn tất yêu cầu.');
  return /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(text) ? 'Mất kết nối với máy chủ. Kiểm tra cửa sổ backend còn chạy rồi thử lại; bản đề đã lưu được giữ nguyên.' : text;
}

export function matrixTraceEventLabel(event) {
  const reasons = { provider_auth: 'khóa hoặc quyền truy cập chưa hợp lệ', provider_quota: 'dịch vụ hết hạn mức', unsupported_model: 'tên model chưa được hỗ trợ', provider_timeout: 'dịch vụ phản hồi quá lâu', invalid_history: 'lịch sử lượt sửa chưa hợp lệ' };
  const labels = { batch_started: 'Bắt đầu soạn một nhóm câu hỏi', batch_completed: 'Đã kiểm xong một nhóm câu hỏi', router_decision: 'Đã chọn kênh AI xử lý', router_fallback: 'Chuyển sang kênh AI dự phòng' + (reasons[event.reason] ? ' — ' + reasons[event.reason] : ''), router_error: 'Kênh AI chưa xử lý được yêu cầu' + (reasons[event.reason] ? ' — ' + reasons[event.reason] : '') };
  return labels[event.event] || 'Đang cập nhật tiến độ kiểm tra';
}

export async function matrixApi(url, body, headers = {}, fetchImpl = globalThis.fetch) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { ...db.workspaceHeaders(), ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
  } catch (error) { const failure = Error(matrixFailureMessage(error)); failure.code = 'network_unavailable'; throw failure; }
  let result;
  try { result = await response.json(); } catch { const failure = Error('Máy chủ trả dữ liệu chưa hợp lệ. Tải lại trạng thái để tiếp tục theo dõi.'); failure.code = 'invalid_server_response'; throw failure; }
  if (!response.ok) { const failure = Error(extractApiErrorMessage(result, 'Máy chủ chưa xử lý được yêu cầu soạn đề.')); failure.code = result?.code || result?.detail?.code || 'server_error'; failure.status = response.status; throw failure; }
  return result;
}
const api = matrixApi;

export async function resolveAuthoritativeExamRevision(exam, c = null) {
  if (Number.isInteger(exam?.revision) && exam.revision >= 1) return exam.revision;
  const remoteState = await db.get('state', { requireRemote: true }).catch(() => null);
  const remoteExam = remoteState?.exams?.find(ex => ex?.id === exam?.id);
  if (Number.isInteger(remoteExam?.revision) && remoteExam.revision >= 1) {
    throw Error('Đề đã có phiên bản mới trên máy chủ. Tải lại đề mới nhất rồi thử lại.');
  }
  if (typeof c?.persist === 'function') {
    if (exam && typeof exam === 'object') exam.revision = 1;
    await c.persist();
    const confirmedState = await db.get('state', { requireRemote: true }).catch(() => null);
    const confirmedExam = confirmedState?.exams?.find(ex => ex?.id === exam?.id);
    if (Number.isInteger(confirmedExam?.revision) && confirmedExam.revision >= 1) {
      if (exam && typeof exam === 'object') exam.revision = confirmedExam.revision;
      return confirmedExam.revision;
    }
    return exam?.revision || 1;
  }
  throw Error('Đề hiện tại chưa có số phiên bản (revision). Lưu hoặc tải lại đề trước khi gửi yêu cầu AI.');
}

export async function openMatrixSynthesis(c, options = {}) {
  const inline = !!options.host;
  const examId = options.examId || c.exam().id;
  const status = await api('/api/status');
  // Managed deployments choose their provider in the backend. Never block a
  // teacher based on browser-visible key/provider state; backend reports a
  // system setup problem if no configured route can answer.
  const engine = describeActiveEngine(status);
  const destination = engine.destination;
  const checkNames = { validate_schema: 'Cấu trúc', check_matrix_and_scoring: 'Ma trận và điểm', retrieve_evidence: 'Đoạn nguồn', check_evidence: 'Căn cứ nguồn', solve_blind: 'Giải lại', verify_options: 'Bốn phương án', review_level: 'Mức nhận thức', check_duplicates: 'Trùng ý', check_explanation: 'Lời giải', aggregate_checks: 'Tổng hợp' };
  const budget = status.runBudget || { maxModelCalls: 24, timeoutSeconds: 900 };
  if (!status.matrixPython) { if (options.compact) throw Error('Hãy mở ứng dụng xử lý tại máy để dùng luồng sinh theo ma trận.'); c.toast('Hãy mở ứng dụng xử lý tại máy để dùng luồng sinh theo ma trận.'); return; }
  await c.persist();
  if (c.exam().id !== examId) throw Error('Đã chuyển đề trong lúc mở tác vụ. Mở lại ở đúng đề cần soạn.');
  const exam = c.exam(), baseRevision = await resolveAuthoritativeExamRevision(exam, c);
  if (!exam.matrixConfirmed) { c.toast('Lưu và xác nhận ma trận trước khi sinh.'); return; }
  function countEffectiveMatrixSlots(list) {
    const rowsList = Array.isArray(list) ? list : [];
    let common = 0;
    const tracks = new Map();
    for (const row of rowsList) {
      const n = (row?.targets || []).reduce((sum, x) => sum + (Number(x) || 0), 0);
      const g = String(row?.choiceGroup || '').trim();
      if (!g) common += n;
      else tracks.set(g, (tracks.get(g) || 0) + n);
    }
    return common + (tracks.size ? Math.max(...tracks.values()) : 0);
  }
  const rows = exam.matrix || [], storedCount = rows.flatMap(r => r.targets).reduce((n, x) => n + x, 0), count = countEffectiveMatrixSlots(rows);
  const currentDocs = exam.docs.filter(d => exam.assistantSources?.includes(d.id));
  const pendingPages = currentDocs.flatMap(d => selectedDocumentPages(exam, d)
    .filter(p => p.needsOCR || (p.needsReview ?? (d.needsReview || p.uncertain === true || p.uncertain?.length)))
    .map(p => d.name + ' · trang ' + p.number));
  const attachedPages = currentDocs.flatMap(doc => selectedDocumentPages(exam, doc)
    .filter(page => page.text?.trim()).map(page => ({ doc, page })));
  const sourceRefs = attachedPages.map(({ doc, page }) => ({
    sourceId: doc.id, sourceVersion: doc.version || 1, locator: { kind: 'page', index: page.number },
  }));
  const attachedPreview = attachedPages.map(({ doc, page }) => doc.name + ' · ' + sourcePageLabel(doc, page.number) + '\n' + page.text).join('\n\n');
  let source = attachedPreview;
  let job = null, lastCandidate = null, approval = null, closed = false, reviews = {}, polling = false, deciding = false, pendingSubmission = null;
  let telemetryState = createProposalTelemetryState({ providerFamily: status.aiProvider || engine.destination, totalSlots: count, status: 'idle' });
  const errorNames = { incomplete_response: 'AI bị ngắt trước khi trả đủ bộ câu; bản đề giữ nguyên. Có thể giảm số câu hoặc thử lại; tải biên bản chi tiết để xem thêm', duplicate_question: 'Câu hỏi bị trùng', invalid_options: 'Phương án chưa hợp lệ', answer_disagreement: 'Đáp án chưa khớp lượt giải lại', level_disagreement: 'Mức thực tế chưa khớp ma trận', explanation_disagreement: 'Lời giải chưa khớp', uncertain_answer: 'Lượt giải chưa đủ chắc chắn', unsupported_answer: 'Chưa đủ căn cứ', topic_disagreement: 'Chưa đúng chủ đề', invalid_review: 'Lượt rà trả dữ liệu chưa hợp lệ', attempt_limit: 'Đã hết giới hạn của lượt thử cũ', call_budget: 'Đã hết ngân sách gọi AI', timeout: 'Hết thời gian xử lý — thử giảm số câu, chọn chế độ thời gian dài hơn hoặc bấm Thử lại', provider_http_error: 'Dịch vụ AI đang trả lỗi', provider_quota: 'Dịch vụ AI đang tạm hết hạn mức; hệ thống đã thử các kênh dự phòng', provider_auth: status.managedAi ? 'Dịch vụ AI đang từ chối kết nối; quản trị viên cần kiểm tra cấu hình hệ thống' : 'Dịch vụ AI đang từ chối kết nối. Bấm “Thiết lập kết nối AI” để kiểm tra lại khóa hoặc chọn kênh khác', provider_timeout: 'Các kênh AI phản hồi quá lâu; bản đề giữ nguyên', check_not_completed: 'Một số phép kiểm chưa hoàn tất', option_verdicts_failed: 'Có nhiều đáp án đúng hoặc phương án chưa rõ', semantic_duplicate: 'Câu hỏi trùng ý', uncertain_duplicate: 'Chưa kết luận được trùng ý', interrupted: 'App đã khởi động lại khi tác vụ chưa hoàn tất', stale_snapshot: 'Đề hoặc nguồn đã thay đổi', provider_unavailable: 'Chưa kết nối được AI của hệ thống' };
  Object.assign(errorNames, { invalid_history: 'Lịch sử lượt sửa chưa hợp lệ. Mở lại ứng dụng và thử lại', no_tool_call: 'AI chưa gửi bộ câu để kiểm tra; hãy thử lại', invalid_tool_call: 'Trợ lý AI trả về định dạng câu hỏi chưa hoàn chỉnh', provider_auth: status.managedAi ? 'Dịch vụ AI đang từ chối kết nối; quản trị viên cần kiểm tra cấu hình hệ thống' : 'Dịch vụ AI đang từ chối kết nối. Bấm “Thiết lập kết nối AI” để kiểm tra lại khóa hoặc chọn kênh khác', provider_unconfigured: status.managedAi ? 'Hệ thống chưa bật dịch vụ AI. Vui lòng báo quản trị viên; bạn không cần nhập khóa hoặc cài model.' : 'Chưa thiết lập kết nối AI cho máy này. Bấm “Thiết lập kết nối AI” để nhập khóa hoặc chọn kênh phù hợp.' });
  const errorText = e => (e.ordinal !== undefined ? 'Câu ' + (e.ordinal + 1) + ': ' : '') + (errorNames[e.code] || e.code) + (e.reason ? ' — ' + e.reason : '') + (e.details?.length ? ' · ' + e.details.map(d => d.message).join('; ') : '');
  const markup = `${inline ? '<p>Trợ lý soạn, tự kiểm và sửa bộ câu. Xem lại trên trang đề rồi chọn chấp nhận hoặc bỏ.</p><details><summary>AI của hệ thống</summary>' : ''}<p>${status.managedAi ? 'Kết nối do máy chủ quản lý; bạn không cần nhập khóa API. ' : ''}Sinh bằng <b>${esc(engine.genModel)}</b> · kiểm bằng <b>${esc(engine.revModel)}</b>. Nguồn được gửi tới ${esc(destination)}. ${options.compact ? 'AI sẽ soạn và kiểm tra theo ma trận.' : status.matrixAgent ? `Trợ lý tự soạn, gọi công cụ kiểm và sửa theo lỗi trong ngân sách ${budget.maxModelCalls} lần gọi AI, tối đa ${budget.timeoutSeconds} giây. Thầy cô không cần xử lý từng vòng.` : 'Bản thử cũ sinh từng ô, mỗi ô có giới hạn lượt riêng.'} Thầy cô xem lại trước khi xác nhận lưu.</p>${inline ? '</details>' : ''}
 <details class="matrix-chat-summary"><summary>Ma trận đã xác nhận · ${count} câu${storedCount !== count ? ` (${storedCount} ô cả hai nhánh)` : ''}</summary><table class="matrix-full"><thead><tr><th>Chủ đề / loại câu</th>${LEVELS.map(x => '<th>' + x + '</th>').join('')}</tr></thead><tbody>${rows.map(r => '<tr><td>' + esc(r.topic) + ' · ' + esc(QUESTION_TYPES[r.type || 'mcq']) + (r.choiceGroup ? ' · nhánh ' + esc(r.choiceGroup) : '') + '</td>' + r.targets.map(n => '<td>' + n + '</td>').join('') + '</tr>').join('')}</tbody></table></details>
 ${inline ? '<button type="button" id="matrix-edit-plan">Chỉnh / tải file ma trận</button>' : ''}<p>${count} / tối đa ${MAX_MATRIX_QUESTIONS} câu, bốn dạng · tổng 10 điểm. Chia điểm theo bước 0,25; phần dư phân theo thứ tự ô.</p>
 <label>Cách soạn<select id="matrix-source-mode">${sourceRefs.length ? '<option value="attached" selected>Theo trang đã chọn trong kho</option>' : ''}<option value="provided">Theo ngữ liệu dán</option><option value="general" ${source ? '' : 'selected'}>Theo kiến thức môn/lớp · không có tài liệu đối chiếu</option></select></label><div class="matrix-source-toggles" role="group" aria-label="Khóa nguồn và chương trình"><label class="source-toggle-pill"><input type="checkbox" id="matrix-strict-teacher-only" ${exam.strictTeacherOnly ? 'checked' : ''}> <span>Khóa nguồn (chỉ bám tài liệu đã chọn)</span></label><label class="source-toggle-pill"><input type="checkbox" id="matrix-curriculum-custom" ${exam.curriculumMode === 'custom_source' ? 'checked' : ''}> <span>Dùng tài liệu ngoài thay SGK</span></label></div><p class="hint" id="matrix-general-note">Soạn không nguồn vẫn giải lại và rà lời giải, nhưng chưa xác minh với SGK/tài liệu. Giáo viên cần kiểm tra kiến thức và phạm vi.</p><details id="matrix-inputs" ${source ? 'open' : ''}><summary>Thêm tài liệu nguồn (tùy chọn)</summary><label>Tên nguồn<input id="matrix-source-name" maxlength="200" value="${esc(currentDocs.map(d => d.name).join('; ').slice(0, 200))}" placeholder="Ghi đúng tên hoặc ghi ngữ liệu tự viết"></label>
 <label>Nội dung nguồn cho lượt sinh<textarea id="matrix-source-text" rows="4" maxlength="12000" placeholder="Dán ngữ liệu cần ra câu hỏi. Không tự coi đây là trích SGK nếu chưa có nguồn.">${esc(source)}</textarea></label>
 ${pendingPages.length ? `<p id="matrix-source-warning" class="hint">Trang chưa đọc hoặc chưa đối chiếu: ${esc(pendingPages.slice(0, 6).join('; '))}${pendingPages.length > 6 ? ' và ' + (pendingPages.length - 6) + ' trang nữa' : ''}. Rà lại phần văn bản trước khi sinh.</p>` : ''}
 <label><input type="checkbox" id="matrix-consent" style="width:auto" ${status.localPoC || options.autoStart ? 'checked' : ''}> Cho phép gửi yêu cầu và tài liệu đã chọn tới ${esc(destination)} để sinh và tự kiểm đề.</label></details>
 <div class="toolbar-row"><button type="button" id="matrix-start" class="primary">${inline ? "Bắt đầu soạn" : "Duyệt yêu cầu và sinh"}</button><button type="button" id="matrix-stop" disabled>Dừng tác vụ</button><button type="button" id="matrix-download" disabled>Tải biên bản chi tiết</button><button type="button" id="matrix-review-pack" disabled>Phiếu rà độc lập</button></div>
 <div id="matrix-live-telemetry" class="matrix-live-telemetry" hidden></div>
 <ol id="matrix-live-steps" class="matrix-live-steps" aria-live="polite" hidden></ol>
 <p id="matrix-status" role="status">Chưa chạy. Bản đề hiện có ${exam.questions.length} câu.</p><button type="button" id="matrix-poll-retry" hidden>Tải lại trạng thái</button><p id="matrix-metrics" class="hint"></p>
 <label id="matrix-reviewer-field" hidden>Người rà (không bắt buộc)<input id="matrix-reviewer" maxlength="120" placeholder="Ghi đúng người rà nếu muốn lưu góp ý từng câu"></label>
 <details id="matrix-progress"><summary>Nhật ký tự kiểm và sửa</summary><div id="matrix-trace" aria-live="polite"></div></details><div id="matrix-audit" class="hint"></div><div id="matrix-checks"></div><div id="matrix-preview"></div>
 <p id="matrix-review-summary" role="status"></p><label ${inline ? 'hidden' : ''}><input type="checkbox" id="matrix-final-check" style="width:auto"> Tôi đã xem lại kết quả cuối và đồng ý thay bộ câu trong đề.</label>
 ${inline ? '<button type="button" id="matrix-view-proposal" hidden>Xem đề xuất trên trang</button><div class="matrix-decisions">' : ''}<button type="button" id="matrix-confirm-save" class="primary" disabled>${inline ? "✓ Chấp nhận" : "Xác nhận thay bộ câu trong đề"}</button>${inline ? '<button type="button" id="matrix-discard" class="matrix-discard">✕ Bỏ đề xuất</button></div>' : ''}
 <p class="hint">Nhãn trong ma trận là yêu cầu. Đọc từng câu, đáp án và đoạn trích trước khi ghi mức thực tế. Qua kiểm cấu trúc không có nghĩa đã đúng kiến thức hoặc đúng mức.</p>`;
  if (inline) options.host.innerHTML = '<div class="matrix-session-head"><h3>Soạn theo ma trận</h3><button type="button" class="matrix-close-x" title="Đóng thẻ ma trận" aria-label="Đóng thẻ soạn theo ma trận">✕</button></div>' + markup; else c.modal('Sinh bộ câu theo ma trận', markup);
  const dialog = options.host || document.querySelector('#dialog'), $ = id => dialog.querySelector('#' + id) || options.find?.(id);
  if (inline) {
    const headWrap = dialog.querySelector('.matrix-session-head'), intro = headWrap.nextElementSibling, connection = intro.nextElementSibling;
    intro.remove();
    const request = document.createElement('details'); request.id = 'matrix-request-settings'; request.open = true;
    request.innerHTML = '<summary>Yêu cầu soạn đề · ' + count + ' câu</summary>';
    const matrix = dialog.querySelector('.matrix-chat-summary'), edit = $('matrix-edit-plan'), score = edit.nextElementSibling, sourceToggles = dialog.querySelector('.matrix-source-toggles');
    request.append(matrix, edit, score, $('matrix-source-mode').closest('label'), ...(sourceToggles ? [sourceToggles] : []), $('matrix-general-note'), $('matrix-inputs'), $('matrix-consent').closest('label')); headWrap.after(request);
    const startActions = document.createElement('div'); startActions.className = 'matrix-start-actions';
    startActions.append($('matrix-start')); request.append(startActions);
    const later = document.createElement('button'); later.type = 'button'; later.textContent = 'Để sau'; later.id = 'matrix-dismiss'; startActions.append(later);
    headWrap.querySelector('.matrix-close-x').onclick = () => later.click();
    const details = document.createElement('details'); details.id = 'matrix-result-details'; details.innerHTML = '<summary>Chi tiết lượt soạn</summary>';
    const retry = document.createElement('button'); retry.type = 'button'; retry.id = 'matrix-retry'; retry.className = 'primary'; retry.textContent = 'Thử lại'; retry.hidden = true;
    const connectErr = document.createElement('button'); connectErr.type = 'button'; connectErr.dataset.action = 'connections'; connectErr.textContent = '⚙ Thiết lập kết nối AI';
    const errClose = document.createElement('button'); errClose.type = 'button'; errClose.className = 'matrix-error-close'; errClose.textContent = 'Đóng'; errClose.hidden = true;
    const errActions = document.createElement('div'); errActions.className = 'matrix-error-actions'; errActions.hidden = true;
    errActions.append(retry, connectErr, errClose);
    retry.onclick = () => { if (options.compact) { $('matrix-start').click(); return; } $('matrix-request-settings').open = true; $('matrix-inputs').open = true; $('matrix-start').focus(); };
    errClose.onclick = () => later.click();
    $('matrix-status').after(errActions);
    const utilities = document.createElement('div'); utilities.className = 'matrix-utilities'; utilities.append($('matrix-download'), $('matrix-review-pack'));
    details.append(connection, $('matrix-metrics'), $('matrix-reviewer-field'), $('matrix-progress'), $('matrix-audit'), $('matrix-checks'), utilities, dialog.querySelector(':scope>p.hint:last-child'));
    errActions.after(details);
    const decisions = dialog.querySelector('.matrix-decisions'); decisions.setAttribute('aria-label', 'Duyệt đề xuất');
    const label = document.createElement('b'); label.className = 'matrix-decision-title'; label.textContent = count + ' câu chờ duyệt';
    decisions.prepend(label, $('matrix-view-proposal')); decisions.append($('matrix-review-summary'));
    const stop = $('matrix-stop'); stop.hidden = true; dialog.append(stop); dialog.querySelector('.toolbar-row').remove();
  }
  const sameExam = () => c.exam().id === exam.id && c.exam().revision === baseRevision;
  const canDownloadLog = !(status.teamMode === true && status.admin !== true);
  $('matrix-download').hidden = !canDownloadLog;
  $('matrix-review-pack').hidden = !canDownloadLog;
  if (!canDownloadLog) { $('matrix-progress').hidden = true; $('matrix-audit').hidden = true; }
  const progressPanel = document.createElement('details'); progressPanel.className = 'matrix-process-panel'; progressPanel.open = true;
  progressPanel.innerHTML = '<summary>Tiến trình soạn đề</summary>';
  $('matrix-live-steps').before(progressPanel); progressPanel.append($('matrix-live-steps'));
  const setStatus = text => { $('matrix-status').textContent = text; };
  let preparing = false, lastTrace = [];
  function renderLiveSteps(trace = lastTrace) {
    const el = $('matrix-live-steps'); if (!el) return;
    lastTrace = Array.isArray(trace) ? trace : [];
    const steps = [
      ['Chuẩn bị ma trận và nguồn', 'Đọc cơ cấu câu hỏi, mức độ và tài liệu đã chọn.'],
      ['Soạn câu hỏi theo ma trận', 'Tạo nội dung câu hỏi, phương án trả lời và lời giải theo yêu cầu.'],
      ['Kiểm tra và hoàn thiện', 'Kiểm tra cấu trúc, đối chiếu nội dung và xử lý các vấn đề được phát hiện.'],
      ['Chuẩn bị bản đề để duyệt', 'Hiển thị đề xuất để bạn xem lại trước khi chấp nhận lưu.']
    ];
    const hasError = !!$('matrix-status').dataset.error;
    const activeRun = !hasError && (preparing || job?.status === 'running');
    const complete = job?.status === 'complete';
    const failed = hasError || !!job && !activeRun && !complete;
    const hidden = inline ? (dialog.dataset.phase === 'setup' && !preparing) : (!activeRun && !complete && !failed);
    el.hidden = hidden; progressPanel.hidden = hidden; if (hidden) return;
    let active = 0;
    if (complete) active = 3;
    else if (lastTrace.some(t => ['structure_check', 'blind_content_check', 'level_recheck', 'candidate_check', 'generation_result'].includes(t.event))) active = 2;
    else if (lastTrace.some(t => ['run_start', 'model_start', 'model_call_start', 'tool_call'].includes(t.event)) || job?.status === 'running') active = 1;
    const currentEvent = lastTrace.at(-1);
    const currentAction = currentEvent?.event === 'model_call_start' ? ({ agent: 'Đang soạn hoặc sửa bộ câu hỏi.', repair_stem: 'Đang chỉnh lại nội dung câu hỏi.', blind_content_check: 'Đang giải độc lập và rà mức độ.', level_recheck: 'Đang rà lại mức độ câu hỏi.', explanation_check: 'Đang đối chiếu lời giải.' }[currentEvent.purpose] || 'Đang xử lý yêu cầu.') : '';
    el.innerHTML = steps.map(([label, detail], idx) => {
      const cls = idx < active || (complete && idx < 3) ? 'is-done' : idx === active ? (failed ? 'is-error' : complete ? 'is-done' : 'is-active') : '';
      const note = idx === active ? (failed ? 'Lượt soạn chưa hoàn tất. Xem thông báo bên dưới.' : complete ? 'Bản đề đã sẵn sàng để bạn xem và duyệt.' : currentAction || detail) : detail;
      return `<li class="matrix-step ${cls}" ${idx === active && activeRun ? 'aria-current="step"' : ''}><span class="matrix-step-num" aria-hidden="true">${cls === 'is-done' ? '✓' : idx + 1}</span><div class="matrix-process-body"><strong>${esc(label)}</strong><p>${esc(note)}</p><small>${idx === active && activeRun ? 'Đang xử lý' : cls === 'is-done' ? 'Đã hoàn tất' : idx === active && failed ? 'Chưa hoàn tất' : 'Chờ xử lý'}</small></div></li>`;
    }).join('');
  }
  function syncPhase() {
    if (!inline) { renderLiveSteps(); return; }
    const phase = $('matrix-status').dataset.error ? 'error' : job?.status === 'running' || preparing ? 'running' : job?.status === 'complete' && !job.saved && lastCandidate?.jobId === job.jobId && $('matrix-poll-retry').hidden ? 'review' : job ? 'error' : 'setup';
    const changed = dialog.dataset.phase !== phase; dialog.dataset.phase = phase;
    if (changed) { $('matrix-request-settings').open = phase === 'setup'; $('matrix-result-details').open = false; $('matrix-progress').open = false; }
    $('matrix-result-details').hidden = phase === 'setup' || (options.compact && phase === 'running'); $('matrix-status').hidden = phase === 'setup' && !$('matrix-status').dataset.error;
    const showRetry = phase === 'error' && $('matrix-poll-retry').hidden;
    const errActions = dialog.querySelector('.matrix-error-actions'), errClose = dialog.querySelector('.matrix-error-close'), closeX = dialog.querySelector('.matrix-close-x');
    if (errActions) errActions.hidden = !showRetry;
    if (errClose) errClose.hidden = !showRetry;
    $('matrix-retry').hidden = !showRetry;
    if (closeX) closeX.hidden = phase === 'running';
    renderLiveSteps();
    options.phase?.({ phase, cancellable: !$('matrix-stop').disabled, decisions: dialog.querySelector('.matrix-decisions') || options.find?.('matrix-confirm-save')?.parentElement, stop: () => { $('matrix-stop').click(); } });
  }
  const guard = fn => async event => { event?.preventDefault(); event?.stopPropagation(); try { await fn(); } catch (error) { preparing = false; $('matrix-status').dataset.error = 'true'; setStatus(matrixFailureMessage(error)); if (job?.status !== 'running') { lockSources(false); paintTelemetry(reduceProposalSseState(telemetryState, { type: 'progress', data: { type: 'error', jobId: job?.jobId || telemetryState.jobId, message: matrixFailureMessage(error) } })); } $('matrix-start').disabled = job?.status === 'running'; syncPhase(); } };
  const lockSources = locked => { for (const id of ['matrix-source-name', 'matrix-source-text', 'matrix-consent', 'matrix-source-mode', 'matrix-strict-teacher-only', 'matrix-curriculum-custom']) if ($(id)) $(id).disabled = locked; };
  const sourceInput = $('matrix-source-text');
  for (const id of ['matrix-source-name', 'matrix-source-text', 'matrix-source-mode']) $(id).addEventListener('input', () => { pendingSubmission = null; });
  $('matrix-strict-teacher-only')?.addEventListener('change', ev => { exam.strictTeacherOnly = Boolean(ev.target.checked); pendingSubmission = null; });
  $('matrix-curriculum-custom')?.addEventListener('change', ev => { exam.curriculumMode = ev.target.checked ? 'custom_source' : 'gdpt2018'; pendingSubmission = null; });
  sourceInput.readOnly = sourceRefs.length > 0;
  let pastedSource = '';
  $('matrix-source-mode').addEventListener('change', () => {
    if (!sourceInput.readOnly) pastedSource = sourceInput.value;
    sourceInput.readOnly = $('matrix-source-mode').value === 'attached';
    sourceInput.value = sourceInput.readOnly ? attachedPreview : pastedSource;
  });
  const decide = fn => guard(async () => { if (deciding) return; deciding = true; lockSources(true); for (const id of ['matrix-confirm-save', 'matrix-discard', 'matrix-start']) if ($(id)) $(id).disabled = true; try { await fn(); } finally { deciding = false; if (dialog.isConnected) { lockSources(job?.status === 'running'); if ($('matrix-discard')) $('matrix-discard').disabled = false; $('matrix-start').disabled = job?.status === 'running'; updateConfirm(); } } });
  const discardCandidate = async () => { const candidate = job?.status === 'complete' ? job : lastCandidate; if (candidate) { await api('/api/exams/' + exam.id + '/proposals/' + candidate.jobId + '/discard', {}); lastCandidate = null; } };
  for (const id of ['matrix-source-name', 'matrix-source-text', 'matrix-source-mode']) $(id).addEventListener('input', () => { if (job?.status === 'running') return; job = null; reviews = {}; $('matrix-review-pack').disabled = true; $('matrix-audit').textContent = ''; $('matrix-download').disabled = true; options.clearPreview?.(); $('matrix-preview').innerHTML = ''; $('matrix-checks').innerHTML = ''; $('matrix-metrics').textContent = ''; $('matrix-final-check').checked = false; paintTelemetry(createProposalTelemetryState({ providerFamily: status.aiProvider || engine.destination, totalSlots: count, status: 'idle' })); updateConfirm(); setStatus('Nguồn đã đổi. Bấm sinh để tạo và kiểm bộ câu theo nguồn mới.'); });
  let streamController = null, cancelRequested = false;
  let sseSigCounts = new Map(), processedTraceCount = 0, trackedTraceJobId = '';
  const cancel = async () => {
    cancelRequested = true;
    streamController?.abort();
    streamController = null;
    if (job?.status === 'running') {
      job = requireMatrixJob(await api(base() + '/cancel', {}), job.jobId);
      if (job.status === 'cancelled') {
        paintTelemetry(reduceProposalSseState(telemetryState, { type: 'progress', data: { type: 'cancelled', jobId: job.jobId } }));
        setStatus('Đã dừng. Bản đề đang lưu được giữ nguyên.');
        $('matrix-stop').disabled = true;
        lockSources(false); $('matrix-start').disabled = false; syncPhase();
      } else {
        setStatus('Tác vụ đã hoàn tất trước khi yêu cầu dừng tới nơi. Hãy xem kết quả trước khi lưu.');
      }
    } else if (telemetryState.previewQuestions?.some(isCheckingPreviewQuestion)) {
      paintTelemetry(reduceProposalSseState(telemetryState, { type: 'progress', data: { type: 'cancelled', jobId: job?.jobId || telemetryState.jobId } }));
    }
  };
  if (!inline) dialog.addEventListener('close', () => { closed = true; cancel().catch(() => { }); }, { once: true });
  if (inline) $('matrix-discard').onclick = decide(async () => { await cancel(); await discardCandidate(); closed = true; await options.finish('discarded'); });
  if (inline) $('matrix-dismiss').onclick = $('matrix-discard').onclick;
  if (inline) $('matrix-view-proposal').onclick = options.viewPreview;
  if (inline) $('matrix-edit-plan').onclick = guard(async () => { if (job?.status === 'running') throw Error('Dừng tác vụ trước khi chỉnh ma trận.'); await discardCandidate(); closed = true; options.clearPreview(); options.editMatrix(); });
  function base() { requireMatrixJob(job); return '/api/exams/' + exam.id + '/proposals/' + encodeURIComponent(job.jobId); }
  function updateConfirm() {
    const questions = job?.proposal?.questions || [];
    const unresolved = status.matrixAgent ? Object.entries(reviews).some(([i, r]) => r.observed !== questions[Number(i)]?.level || !r.contentOk) : questions.some((q, i) => reviews[String(i)]?.observed !== q.level || !reviews[String(i)]?.contentOk);
    $('matrix-review-summary').textContent = unresolved ? 'Còn góp ý chưa được xử lý. Mở “Góp ý câu này” ở các câu có nhận xét trước khi xác nhận lưu.' : '';
    $('matrix-confirm-save').disabled = deciding || !sameExam() || job?.saved || lastCandidate?.jobId !== job?.jobId || !$('matrix-poll-retry').hidden || !questions.length || unresolved || (!inline && !$('matrix-final-check').checked);
    if (!sameExam() && questions.length) $('matrix-review-summary').textContent = 'Đề đã thay đổi. Giữ bản vừa sửa và tạo lượt sinh mới trước khi chấp nhận.';
    syncPhase();
  }
  $('matrix-final-check').onchange = updateConfirm;
  $('matrix-reviewer').oninput = () => { $('matrix-preview').querySelectorAll('[name=reviewer]').forEach(input => input.value = $('matrix-reviewer').value); };
  function showChecks(report) {
    if (!report.checks?.length) return;
    const open = $('matrix-checks').querySelector('details')?.open;
    const counts = Object.fromEntries(['PASS', 'FAIL', 'UNKNOWN'].map(s => [s, report.checks.filter(r => r.status === s).length]));
    $('matrix-checks').innerHTML = `<details ${open ? 'open' : ''}><summary>Báo cáo kiểm · lần nộp ${report.generationAttempt}: ${counts.PASS} đạt, ${counts.FAIL} lỗi, ${counts.UNKNOWN} chưa kết luận</summary><p class="hint">Mã bản: <code style="overflow-wrap:anywhere">${esc(report.candidateHash)}</code>. Các bước rà dùng chung một lượt AI có thời gian chồng nhau; không cộng các hàng để đo thời gian chờ.</p><table class="matrix-full"><thead><tr><th>Phép kiểm</th><th>Kết quả</th></tr></thead><tbody>${report.checks.map(r => `<tr><td>${esc(checkNames[r.toolName] || r.toolName)}</td><td>${esc({ PASS: 'Đạt kiểm', FAIL: 'Có lỗi', UNKNOWN: 'Chưa kết luận' }[r.status] || r.status)}</td></tr>`).join('')}</tbody></table></details>`;
    const m = report.summary;
    if (m) $('matrix-metrics').textContent = `Lượt này: ${m.modelCalls || 0}/${m.budget?.maxModelCalls || budget.maxModelCalls} lần gọi AI · ${Number(m.elapsedSeconds || 0).toFixed(2)} giây · Sinh: ${m.generator?.model || '—'} · Kiểm: ${m.reviewer?.model || '—'}`;
  }
  function evidenceHTML(e) {
    const currentDocs = (c.exam()?.id === exam.id ? c.exam().docs : exam.docs) || [];
    return citationContextHTML(e, currentDocs, {
      pastedText: source,
      pastedName: $('matrix-source-name').value,
      pastedRefs: approval?.sources,
    });
  }
  function showProposal() {
    lastCandidate = job;
    $('matrix-reviewer-field').hidden = false;
    reviews = job.reviews || {};
    if (!$('matrix-reviewer').value) $('matrix-reviewer').value = Object.values(reviews)[0]?.reviewer || '';
    $('matrix-preview').innerHTML = '<h3>Bản xem trước · chưa ghi vào đề</h3>' + job.proposal.questions.map((q, i) => `<section class="matrix-review-question" style="border:1px solid #c7d8d1;border-radius:8px;padding:16px;margin:16px 0" data-matrix-question="${i}">
   <p><b>Câu ${i + 1} · ${esc(q.topic)} · Yêu cầu: ${LEVELS[q.level]} · ${q.points ?? (q.pointsQ4 / 4)} điểm</b></p>
   <div class="read-formula">${renderMarkdownKatexHTML(q.stem)}</div><ol type="A">${(q.options || []).map(x => '<li class="read-formula">' + renderMarkdownKatexHTML(x) + '</li>').join('')}</ol>
   <p>Đáp án AI đề xuất: <b>${q.type === 'essay' ? 'Tự luận' : diffContentHTML(q.type === 'mcq' ? 'answer' : q.type === 'truefalse' ? 'truthValues' : 'answerText', q.answer)}</b></p><div class="read-formula">${renderMarkdownKatexHTML(q.explanation)}</div>
   ${q.rubric?.length ? '<div class="matrix-rubric"><b>Hướng dẫn chấm</b><table class="rubric-table"><tbody>' + q.rubric.map(r => `<tr><td class="read-formula">${renderMarkdownKatexHTML(r.text)}</td><td>${r.points ?? (r.pointsQ4 / 4)}</td></tr>`).join('') + '</tbody></table></div>' : ''}
   ${dualSolutionGridHTML(q, { teacher: true })}
   ${(q.evidence || []).map(evidenceHTML).join('')}
   <details><summary>Góp ý câu này nếu còn vấn đề</summary><form data-matrix-review="${i}"><label>Người rà<input name="reviewer" required maxlength="120" value="${esc($('matrix-reviewer').value)}" placeholder="Tên người ghi nhận xét…"></label><label>Mức thực tế theo người rà<select name="observed" required><option value="">Chọn sau khi đọc câu</option>${LEVELS.map((l, n) => '<option value="' + n + '">' + l + '</option>').join('')}<option value="-1">Chưa đủ căn cứ</option></select></label><label>Lý do (học sinh cần làm gì; đáp án/căn cứ có vấn đề gì?)<input name="reason" required minlength="4" maxlength="600"></label><label><input type="checkbox" name="contentOk" style="width:auto"> Đã đối chiếu và thấy đáp án, giải thích, căn cứ phù hợp</label><button type="submit">Ghi nhận đánh giá</button><output></output></form></details></section>`).join('');
    for (const form of $('matrix-preview').querySelectorAll('[data-matrix-review]')) { const previous = reviews[form.dataset.matrixReview]; if (previous) { form.elements.reviewer.value = previous.reviewer || ''; form.elements.observed.value = String(previous.observed); form.elements.reason.value = previous.reason; form.elements.contentOk.checked = previous.contentOk; form.querySelector('output').textContent = 'Đã có nhận xét của ' + previous.reviewer; } }
    for (const form of $('matrix-preview').querySelectorAll('[data-matrix-review]')) form.onsubmit = guard(async () => {
      const data = new FormData(form), ordinal = Number(form.dataset.matrixReview);
      reviews = await api(base() + '/review', { ordinal, observed: Number(data.get('observed')), reason: data.get('reason'), contentOk: data.has('contentOk'), reviewer: String(data.get('reviewer') || $('matrix-reviewer').value).trim() });
      const matched = reviews[String(ordinal)].observed === job.proposal.questions[ordinal].level && reviews[String(ordinal)].contentOk;
      form.querySelector('output').textContent = matched ? ' Đã ghi nhận.' : ' Mức chưa phù hợp. Điều chỉnh yêu cầu hoặc sinh lại trước khi lưu.';
      updateConfirm();
    });
    if (inline) { $('matrix-view-proposal').hidden = true; options.preview($('matrix-preview')); }
    updateConfirm();
  }
  function paintTelemetry(nextState) {
    telemetryState = nextState;
    const host = $('matrix-live-telemetry');
    if (host) {
      const markupText = renderLiveTelemetryHTML(telemetryState);
      host.innerHTML = markupText;
      host.hidden = !markupText;
      const reconnectBtn = host.querySelector('[data-action="matrix-reconnect"]');
      if (reconnectBtn) reconnectBtn.onclick = () => { void poll(); };
    }
    options.onTelemetry?.(telemetryState);
  }
  async function poll() {
    if (polling) return; polling = true;
    delete $('matrix-status').dataset.error;
    const retry = $('matrix-poll-retry');
    retry.hidden = true;
    syncPhase();
    const sameJob = Boolean(job?.jobId && telemetryState.jobId === job.jobId);
    const hadDrafts = sameJob && Array.isArray(telemetryState.previewQuestions) && telemetryState.previewQuestions.length > 0;
    const isStillRunning = !job?.status || job.status === 'running';
    paintTelemetry(createProposalTelemetryState({
      ...(sameJob ? telemetryState : {}),
      examId: exam.id,
      jobId: job?.jobId || '',
      providerFamily: telemetryState.providerFamily || status.aiProvider || engine.destination,
      totalSlots: (sameJob ? telemetryState.totalSlots : 0) || count,
      status: job?.status || 'running',
      disconnected: false,
      reconnecting: hadDrafts && isStillRunning,
      statusText: !isStillRunning ? (telemetryState.statusText || '') : (hadDrafts ? `Đang nối lại luồng tiến độ (giữ ${telemetryState.previewQuestions.length} câu nháp)…` : 'Đang kết nối luồng tiến độ…'),
    }));
    try {
      const savedReviews = job?.reviews;
      const jobId = requireMatrixJob(job).jobId;
      if (trackedTraceJobId !== jobId) {
        trackedTraceJobId = jobId;
        sseSigCounts = new Map();
        processedTraceCount = 0;
      }
      const TELEMETRY_TRACE_EVENTS = new Set([
        'router_decision', 'router_fallback', 'batch_started', 'batch_completed',
        'batch_done', 'model_start', 'candidate_preview', 'question_done',
        'question_ready', 'question_draft', 'item_done', 'block',
        'blind_check', 'repair', 'early_stopped', 'cancelled', 'error', 'complete',
      ]);
      let sseHandledTerminal = false;
      if (job.status === 'running') {
        streamController = new AbortController();
        const sseResult = await streamProposalEvents(exam.id, jobId, {
          signal: streamController.signal,
          after: Number(telemetryState.lastEventId || 0),
          maxReconnects: 2,
          reconnectDelayMs: 350,
          onDisconnect: () => {
            if (closed) return;
            paintTelemetry(reduceProposalSseState(telemetryState, { type: 'progress', data: { type: 'connection_lost' } }));
            if (telemetryState.statusText) $('matrix-status').textContent = telemetryState.statusText;
          },
          onReconnect: ({ attempt }) => {
            if (closed) return;
            paintTelemetry(reduceProposalSseState(telemetryState, { type: 'progress', data: { type: 'reconnecting', attempt } }));
            if (telemetryState.statusText) $('matrix-status').textContent = telemetryState.statusText;
          },
          onFrame: rec => {
            if (closed) return;
            const recEvType = rec.type === 'progress' ? String(rec.data?.type || rec.data?.event || '') : String(rec.type || '');
            if (recEvType && rec.type !== 'patch') {
              const sig = buildTelemetryEventSignature(recEvType, rec.data || {}, jobId);
              sseSigCounts.set(sig, (sseSigCounts.get(sig) || 0) + 1);
            }
            paintTelemetry(reduceProposalSseState(telemetryState, rec));
            if (rec.type === 'progress' && rec.data?.type) renderLiveSteps([...lastTrace, { ...rec.data, event: rec.data.type }]);
            if (telemetryState.statusText) $('matrix-status').textContent = telemetryState.statusText;
            if (rec.type === 'patch' && rec.data) {
              job = { ...job, ...rec.data, reviews: rec.data.reviews || job.reviews || savedReviews };
              if (job.status !== 'running') sseHandledTerminal = true;
            }
          },
        }).catch(err => {
          if (err?.name === 'AbortError') return { supported: true, frames: [], aborted: true };
          return { supported: false, frames: [] };
        });
        streamController = null;
        if (cancelRequested || sseResult?.aborted) {
          if (closed || cancelRequested) return;
          if (job.status === 'running') job = requireMatrixJob(await api(base() + '/status'), jobId);
        } else if (sseResult?.supported && !closed && !sseHandledTerminal) {
          const refreshed = requireMatrixJob(await api(base() + '/status'), jobId);
          job = refreshed; if (savedReviews && !job.reviews) job.reviews = savedReviews;
        }
      }
      while (!closed && !cancelRequested && job.status === 'running') {
        const nextJob = requireMatrixJob(await api(base() + '/status'), jobId); job = nextJob; if (savedReviews) job.reviews = savedReviews;
        const trace = await api(base() + '/trace');
        const safeTrace = Array.isArray(trace) ? trace : [];
        for (let idx = processedTraceCount; idx < safeTrace.length; idx++) {
          const ev = safeTrace[idx];
          const evType = String(ev?.event || ev?.type || '');
          if (!TELEMETRY_TRACE_EVENTS.has(evType)) continue;
          const sig = buildTelemetryEventSignature(evType, ev, jobId);
          const seenCount = sseSigCounts.get(sig) || 0;
          if (seenCount > 0) {
            sseSigCounts.set(sig, seenCount - 1);
            continue;
          }
          telemetryState = reduceProposalSseState(telemetryState, { type: 'progress', data: { jobId, type: evType, ...ev } });
        }
        processedTraceCount = safeTrace.length;
        paintTelemetry(telemetryState);
        renderLiveSteps(safeTrace);
        const latestCheck = safeTrace.findLast(t => t.event === 'generation_result'); if (latestCheck) showChecks(latestCheck);
        $('matrix-trace').innerHTML = safeTrace.filter(t => t.event !== 'check_report').map(t => t.event ? '<p>' + esc({ run_start: 'Trợ lý bắt đầu', provider_model_switch: 'Hết quota: chuyển từ ' + (t.fromModel || '') + ' sang ' + (t.toModel || ''), provider_key_switch: 'Đổi sang key dự phòng (ẩn khóa)', provider_retry: 'Thử lại sau lỗi dịch vụ tạm thời', model_start: 'Đang gọi ' + (t.model || ''), model_end: (t.ok ? 'Đã nhận kết quả từ ' : 'Lượt gọi chưa đạt: ') + (t.model || ''), model_call_start: ({ agent: 'AI đang soạn hoặc sửa bộ câu', repair_stem: 'AI đang đặt lại thân câu', level_recheck: 'AI đang rà riêng câu có mức mâu thuẫn', blind_content_check: 'AI đang giải lại và rà mức', explanation_check: 'AI đang đối chiếu lời giải' }[t.purpose] || 'Đang gọi AI'), model_call_end: 'AI đã trả kết quả lượt xử lý', tool_call: 'Trợ lý gọi công cụ ' + (t.tool || ''), structure_check: 'Kiểm cấu trúc', blind_content_check: 'Giải lại, rà mức và căn cứ', level_recheck: 'Đã rà riêng mức của câu ' + (t.ordinal + 1), candidate_preview: 'Đã tạo câu nháp, đang giải độc lập', candidate_check: 'Tổng hợp kiểm nội dung', generation_result: 'Kết quả lần nộp ' + t.generationAttempt + (t.reusedFromAttempt ? ' · Trùng lần ' + t.reusedFromAttempt + ', chờ sửa bộ câu' : ''), run_end: 'Kết thúc: ' + t.status }[t.event] || matrixTraceEventLabel(t)) + (typeof t.ok === 'boolean' ? ' · ' + (t.ok ? 'Qua bộ kiểm' : 'Còn vấn đề') : '') + (t.errors?.length ? ' · ' + esc(t.errors.map(errorText).join(' · ')) : '') + (t.seconds !== undefined ? ' · ' + Number(t.seconds).toFixed(2) + ' giây' : '') + '</p>' : '<p>Câu ' + t.question + ' · lượt ' + t.attempt + ' · ' + esc(t.status) + (t.message ? ' · ' + esc(t.message) : '') + '</p>').join('');
        const last = safeTrace.at(-1); if (job.status === 'running' && last) setStatus('Đang ' + ({ model_call_start: ({ agent: 'soạn hoặc sửa bộ câu', repair_stem: 'đặt lại thân câu', level_recheck: 'rà riêng câu có mức mâu thuẫn', blind_content_check: 'giải độc lập và rà mức', explanation_check: 'đối chiếu lời giải' }[last.purpose] || 'gọi model'), model_call_end: 'đã nhận kết quả lượt AI', candidate_preview: 'giải độc lập và kiểm câu nháp vừa sinh', generation_result: last.reusedFromAttempt ? 'chờ AI sửa bộ câu bị nộp trùng' : 'xử lý kết quả lần nộp ' + last.generationAttempt }[last.event] || 'kiểm tra và chờ kết quả AI') + '…');
        if (job.status !== 'running') break;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      if (closed) return;
      paintTelemetry(reduceProposalSseState(telemetryState, { type: 'patch', data: job }));
      $('matrix-stop').disabled = true;
      if (status.matrixAgent) showChecks(await api(base() + '/report'));
      if (status.matrixAgent && canDownloadLog) { const audit = await api(base() + '/audit'); $('matrix-audit').textContent = audit.traceVerified ? 'Đã đối chiếu lời gọi công cụ với biên bản chi tiết' + (audit.successfulRepairObserved ? ' · có nhận lỗi, đổi nội dung và kiểm lại.' : '.') : 'Chưa xác minh đầy đủ biên bản chi tiết của lượt này.'; }
      lockSources(false); $('matrix-start').disabled = false; $('matrix-download').disabled = false;
      $('matrix-review-pack').disabled = job.status !== 'complete' || !status.matrixAgent;
      if (job.status === 'complete') { setStatus('Đã soạn ' + job.proposal.questions.length + ' câu và tự kiểm. Đề xuất đang ở trên trang; chưa thay đề đã lưu.'); showProposal(); }
      else { setStatus(job.status === 'cancelled' ? 'Đã dừng. Đề được giữ nguyên.' : 'Chưa hoàn tất. ' + (errorNames[job.errorCode] || job.errorCode) + '. Đề được giữ nguyên.'); syncPhase(); }
    } catch {
      if (!closed) {
        $('matrix-status').dataset.error = 'true';
        $('matrix-start').disabled = true;
        retry.hidden = false;
        setStatus('Chưa tải được trạng thái tác vụ. Bấm “Tải lại trạng thái” để tiếp tục theo dõi lượt này.');
        updateConfirm();
      }
    } finally { polling = false; }
  }
  $('matrix-poll-retry').onclick = () => poll();
  $('matrix-start').onclick = guard(async () => {
    if (job?.saved) throw Error('Bộ câu đã lưu. Tải lại trang để đồng bộ trước khi soạn tiếp.');
    if (preparing || job?.status === 'running') return;
    if (count < 1 || count > MAX_MATRIX_QUESTIONS) throw Error('Nhận từ 1 đến ' + MAX_MATRIX_QUESTIONS + ' câu hiệu lực theo ma trận. Hãy chỉnh ma trận.');
    const mode = $('matrix-source-mode').value, useSource = mode !== 'general';
    if (mode === 'provided' && (!$('matrix-source-name').value.trim() || sourceInput.value.trim().length < 20)) throw Error('Điền tên nguồn và ít nhất 20 ký tự nội dung nguồn.');
    if (mode === 'attached' && pendingPages.length) throw Error('Đối chiếu các trang nguồn đã chọn hoặc chọn lại trang trước khi sinh.');
    if (!$('matrix-consent').checked) throw Error('Cần cho phép gửi nguồn tới ' + destination + ' trước khi sinh.');
    preparing = true; delete $('matrix-status').dataset.error; setStatus('Đang chuẩn bị yêu cầu…'); syncPhase();
    $('matrix-start').disabled = true; $('matrix-confirm-save').disabled = true; $('matrix-progress').open = true; lockSources(true);
    $('matrix-final-check').checked = false; reviews = {};
    if (!sameExam()) throw Error('Đề đã đổi. Đóng tác vụ này rồi mở lại để dùng phiên bản mới.');
    await c.persist();
    options.clearPreview?.();
    if (job) pendingSubmission = null;
    job = null; cancelRequested = false;
    paintTelemetry(createProposalTelemetryState({ examId: exam.id, providerFamily: status.aiProvider || engine.destination, totalSlots: count, status: 'running', statusText: 'Đang chuẩn bị lượt soạn mới…' }));
    source = mode === 'provided' ? sourceInput.value.trim() : '';
    const strictTeacherOnly = Boolean($('matrix-strict-teacher-only')?.checked);
    const curriculumMode = $('matrix-curriculum-custom')?.checked ? 'custom_source' : 'gdpt2018';
    exam.strictTeacherOnly = strictTeacherOnly;
    exam.curriculumMode = curriculumMode;
    if (!pendingSubmission) {
      approval = await api('/api/exams/' + exam.id + '/matrix/approve', { baseRevision, strictTeacherOnly, curriculumMode, sourceText: source, sourceName: useSource ? $('matrix-source-name').value.trim() || 'Trang đã chọn trong kho' : 'Kiến thức chung · không có nguồn đối chiếu', sourceMode: useSource ? 'provided' : 'general', ...(mode === 'attached' ? { sources: sourceRefs } : {}) });
      if (!approval?.plan || !Array.isArray(approval.sources)) throw Error('Hệ thống chưa xác nhận được ma trận. Hãy mở lại ứng dụng và thử lại.');
    }
    setStatus('Trợ lý đang tự sinh và kiểm. Chưa thay câu nào trong đề.');
    $('matrix-preview').innerHTML = ''; $('matrix-checks').innerHTML = ''; $('matrix-metrics').textContent = ''; $('matrix-audit').textContent = ''; $('matrix-review-pack').disabled = true;
    const submission = { baseRevision, consent: true, requireEvidence: useSource, strictTeacherOnly, curriculumMode, plan: approval.plan, sources: approval.sources }, signature = JSON.stringify(submission);
    if (pendingSubmission?.signature !== signature) pendingSubmission = { signature, requestId: randomUUID() };
    job = requireMatrixJob(await api('/api/exams/' + exam.id + '/proposals/generate', { requestId: pendingSubmission.requestId, ...submission }, { 'X-PoC-Config': status.config?.fingerprint || 'legacy' }));
    pendingSubmission = null;
    preparing = false; lockSources(true); $('matrix-inputs').open = false; $('matrix-stop').disabled = false; syncPhase(); await poll();
  });
  $('matrix-stop').onclick = guard(async () => { await cancel(); if (job?.status === 'running' || (job?.status === 'complete' && lastCandidate?.jobId !== job?.jobId)) await poll(); });
  $('matrix-confirm-save').onclick = decide(async () => {
    if (!sameExam()) throw Error('Đề đã thay đổi. Chưa chấp nhận đề xuất cũ.');
    const nodes = [document.querySelector('#app'), dialog], wasInert = nodes.map(n => n.inert), focus = document.activeElement;
    const blockShortcut = event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); event.stopImmediatePropagation(); } };
    nodes.forEach(n => n.inert = true); document.addEventListener('keydown', blockShortcut, true);
    setStatus('Đang lưu bộ câu. Chờ đồng bộ xong trước khi sửa tiếp.');
    try {
      await c.persist();
      await api(base() + '/confirm', { baseRevision, teacherConfirmation: inline || $('matrix-final-check').checked });
      job.saved = true;
      let fresh;
      try { fresh = await db.get('state', { requireRemote: true }); }
      catch {
        const recovery = document.createElement('dialog');
        recovery.setAttribute('aria-labelledby', 'matrix-sync-title');
        recovery.innerHTML = '<div class="modal-head"><h2 id="matrix-sync-title">Bộ câu đã lưu</h2></div><div class="modal-body"><p role="status">Chưa tải lại được dữ liệu từ máy chủ. Kết nối lại rồi thử đồng bộ để tiếp tục sửa; không cần chấp nhận lần nữa.</p><button type="button" class="primary">Thử đồng bộ</button></div>';
        recovery.addEventListener('cancel', event => event.preventDefault()); document.body.append(recovery); recovery.showModal();
        fresh = await new Promise(resolve => {
          recovery.querySelector('button').onclick = async () => {
            const button = recovery.querySelector('button'); button.disabled = true;
            try { resolve(await db.get('state', { requireRemote: true })); }
            catch { recovery.querySelector('[role=status]').textContent = 'Chưa kết nối được. Bộ câu đã lưu vẫn giữ nguyên trên máy chủ. Thử đồng bộ khi mạng ổn định.'; }
            finally { button.disabled = false; }
          };
        });
        recovery.close(); recovery.remove();
      }
      Object.assign(c.getState(), fresh);
      if (inline) await options.finish('saved'); else { dialog.close(); c.render(); } c.toast('Đã lưu bộ câu theo ma trận. Có thể hoàn tác; câu mới vẫn chờ giáo viên duyệt.');
    } finally {
      nodes.forEach((n, i) => n.inert = wasInert[i]); document.removeEventListener('keydown', blockShortcut, true);
      if (focus?.isConnected) focus.focus(); else document.querySelector('.header-title')?.focus();
    }
  });
  $('matrix-download').onclick = guard(async () => {
    if (!canDownloadLog) return;
    const trace = await api(base() + '/trace');
    const report = await api(base() + '/report');
    const audit = status.matrixAgent ? await api(base() + '/audit') : null;
    const payload = { at: new Date().toISOString(), provider: status.aiProvider || 'ollama', model: status.model, modelSelection: 'preferred', actualModels: [...new Set((report.summary?.calls || []).map(call => call.model).filter(Boolean))], reviewer: status.reviewer, budget, source, approval, job, trace, reviews, report, audit, note: 'Log tác vụ; xem mode trong run_start để phân biệt fixture và AI thật. Nhận xét người rà cần khai đúng người thực hiện.' };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'Sinh_ma_tran_' + job.jobId + '.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $('matrix-review-pack').onclick = guard(async () => {
    if (!canDownloadLog) return;
    const response = await fetch(base() + '/review-pack', { headers: db.workspaceHeaders() });
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw Error(extractApiErrorMessage(error, 'Chưa tạo được phiếu rà.')); }
    const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
    link.href = url; link.download = 'Phieu_ra_' + job.jobId + '.zip'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  syncPhase();
  const latest = await api('/api/exams/' + exam.id + '/proposals/latest');
  if (latest && latest.baseRevision === baseRevision && !latest.saved && !latest.discarded) { job = latest; if (latest.input) { source = latest.input.sourceText || ''; $('matrix-source-text').value = source; $('matrix-source-name').value = latest.input.sourceName || ''; approval = latest.input.approval; $('matrix-source-mode').value = approval?.sources?.some(s => s.locator.kind === 'page') && sourceRefs.length ? 'attached' : approval?.sources?.length ? 'provided' : 'general'; sourceInput.readOnly = $('matrix-source-mode').value === 'attached'; if (sourceInput.readOnly) sourceInput.value = attachedPreview; } lockSources(job.status === 'running'); $('matrix-start').disabled = job.status === 'running'; $('matrix-stop').disabled = job.status !== 'running'; syncPhase(); await poll(); }
  if (options.autoStart && !job) { $('matrix-consent').checked = true; if (!sourceRefs.length) $('matrix-source-mode').value = 'general'; void $('matrix-start').onclick(); }
  return { refresh: updateConfirm };
}

const BACKEND_MATRIX_ROW_KEYS = [
  'type', 'pointsQ4', 'pointsByLevelQ4', 'points', 'pointsByLevel',
  'choiceGroup', 'subLevels', 'statementLevels', 'scoringMode',
  'topic', 'chapter', 'requirements', 'targets',
];

export function sanitizeMatrixRowForBackend(row) {
  const src = row && typeof row === 'object' ? row : {};
  const out = {};
  for (const key of BACKEND_MATRIX_ROW_KEYS) {
    if (src[key] !== undefined) out[key] = clone(src[key]);
  }
  out.topic = String(out.topic || '');
  out.targets = Array.isArray(out.targets) ? out.targets.map(x => Number(x) || 0) : [0, 0, 0];
  return out;
}

export function validateProposalTargetStillCurrent(exam, target) {
  if (!exam || !target || exam.id !== target.examId) {
    return { ok: false, status: 409, code: 'stale_snapshot', message: 'Đã chuyển sang đề khác sau khi tạo đề xuất.' };
  }
  if (target.baseRevision != null && exam.revision !== target.baseRevision) {
    return { ok: false, status: 409, code: 'stale_snapshot', message: 'Nội dung đề vừa được chỉnh sửa; bấm Tạo lại gợi ý để khớp bản mới nhất.' };
  }
  if (!target.questionId) return { ok: true, question: null };
  const question = (exam.questions || []).find(item => item.id === target.questionId);
  if (!question) {
    return { ok: false, status: 409, code: 'stale_snapshot', message: 'Câu hỏi đích không còn tồn tại trong đề.' };
  }
  const currentVersion = Number(question.v || 1);
  if (target.questionVersion != null && currentVersion !== Number(target.questionVersion)) {
    return { ok: false, status: 409, code: 'stale_snapshot', message: `Câu hỏi đã đổi phiên bản (v${target.questionVersion} → v${currentVersion}). Hãy tạo lại đề xuất để tránh ghi đè.` };
  }
  if (target.slotId && question.slotId && question.slotId !== target.slotId) {
    return { ok: false, status: 409, code: 'stale_snapshot', message: `Câu hỏi đã chuyển khỏi ô ${target.slotId}.` };
  }
  return { ok: true, question };
}

function validateQuestionFormulas(q) {
  const issues = [];
  for (const field of [q?.stem, ...(q?.options || []), q?.answerText, q?.explanation, ...((q?.rubric || []).map(r => r?.text))]) {
    if (typeof field !== 'string' || !field.trim()) continue;
    try {
      const res = validateMath(field);
      if (res && res.ok === false) issues.push(res.reason || 'Công thức LaTeX chưa cân bằng dấu $ hoặc ngoặc');
    } catch (err) {
      issues.push(err?.message || 'Công thức LaTeX chưa hợp lệ');
    }
  }
  return { ok: !issues.length, issues };
}

function normalizeQuestionPointsFields(slot, fallbackQuestion) {
  const p100 = slot?.pointsP100 != null ? Number(slot.pointsP100) : null;
  const points = p100 != null ? Number((p100 / 100).toFixed(2)) : Number(slot?.points ?? fallbackQuestion?.points ?? 0.25);
  const pointsQ4 = slot?.pointsQ4 != null ? Number(slot.pointsQ4) : Math.max(1, Math.round(points * 4));
  return { points, pointsQ4, pointsP100: p100 ?? Math.round(points * 100) };
}

function runSseFramesLocally(sseText, initialTelemetry, onTelemetry) {
  let state = clone(initialTelemetry);
  const parsed = parseProposalSse(String(sseText || ''));
  for (const rec of parsed.records) {
    state = reduceProposalSseState(state, rec);
    onTelemetry?.(state);
  }
  const patchFrame = [...parsed.records].reverse().find(r => r.type === 'patch' && r.data);
  return { telemetry: state, job: patchFrame?.data || null, records: parsed.records };
}

async function resolveProposalConfigFingerprint(opts) {
  let fp = String(opts?.configFingerprint || '').trim();
  if (!fp && !opts?.fetchImpl && typeof globalThis.fetch === 'function') {
    const st = await globalThis.fetch('/api/status', { headers: db.workspaceHeaders() }).then(r => r.ok ? r.json() : null).catch(() => null);
    fp = String(st?.config?.fingerprint || '').trim();
  }
  return fp;
}

async function runProposalActionViaEndpoints(exam, slot, question, request, opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const fp = await resolveProposalConfigFingerprint(opts);
  const apiHeaders = { 'Content-Type': 'application/json', ...db.workspaceHeaders(), ...(fp ? { 'X-PoC-Config': fp } : {}) };
  async function postJson(url, payload) {
    const res = await fetchImpl(url, { method: 'POST', headers: apiHeaders, body: JSON.stringify(payload) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = Error(extractApiErrorMessage(data, 'Yêu cầu đề xuất AI chưa thành công.'));
      err.status = res.status; err.code = data?.code || data?.detail?.code || 'server_error';
      throw err;
    }
    return data;
  }
  async function getJson(url) {
    const res = await fetchImpl(url, { headers: db.workspaceHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = Error(extractApiErrorMessage(data, 'Không đọc được trạng thái tác vụ.'));
      err.status = res.status; err.code = data?.code || data?.detail?.code || 'server_error';
      throw err;
    }
    return data;
  }
  const baseRevision = (Number.isInteger(exam?.revision) && exam.revision >= 1)
    ? exam.revision
    : await resolveAuthoritativeExamRevision(exam, opts?.context || null);
if(request.action==='generate-solution'){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  opts.signal?.addEventListener('abort',abort,{once:true});
  if(opts.signal?.aborted)controller.abort();
  const timer=setTimeout(()=>controller.abort(),190000);
  let response,job;
  try{
   response=await fetchImpl('/api/assistant/solution',{
    method:'POST',headers:{...apiHeaders,Accept:'text/event-stream'},signal:controller.signal,
    body:JSON.stringify({examId:exam.id,baseRevision,questionId:question.id,questionVersion:Number(question.v||1),consent:true}),
   });
   job=response.ok?await readSolutionResponse(response,opts.onProgress):await response.json().catch(()=>({}));
  }catch(error){
   if(error.name==='AbortError')throw Error('AI hết thời gian chờ tạo lời giải. Đề hiện tại được giữ nguyên.');
   throw error;
  }finally{clearTimeout(timer);opts.signal?.removeEventListener('abort',abort);}
  if(!response.ok){
   const error=Error(job.error||job.detail?.message||'AI chưa tạo được lời giải. Đề hiện tại được giữ nguyên.');
   error.status=response.status;error.code=job.code||job.detail?.code||'server_error';throw error;
  }
  return {job,telemetry:createProposalTelemetryState({status:'complete',statusText:'Đã tạo lời giải chờ duyệt',providerFamily:job.providerFamily||'managed',totalSlots:1,passedCount:1}),serverConfirmUrl:null};
 }

  const approval = await postJson(`/api/exams/${encodeURIComponent(exam.id)}/matrix/approve`, {
    baseRevision,
    sourceText: opts.sourceText || '',
    sourceName: opts.sourceName || 'Ma trận GDPT 2018 · Bàn soạn',
    sourceMode: opts.sourceText?.trim() ? 'provided' : 'general',
  });
  const submitBody = {
    requestId: opts.requestId || uid(),
    baseRevision,
    consent: true,
    requireEvidence: Boolean(opts.sourceText?.trim()),
    plan: approval.plan,
    sources: approval.sources || [],
    ...(question && request.action !== 'fill-cell' && request.replaceMode !== 'append' ? {
      repairTarget: {
        ordinal: Number(slot?.ordinal ?? Math.max(0, (exam.questions || []).findIndex(x => x.id === question.id))),
        questionId: question.id,
        questionVersion: Number(question.v || 1),
      },
    } : {}),
  };
  let job = await postJson(`/api/exams/${encodeURIComponent(exam.id)}/proposals/generate`, submitBody);
  let telemetry = createProposalTelemetryState({ jobId: job?.jobId || '', providerFamily: job?.providerFamily || '', totalSlots: approval?.plan?.slots?.length || 1, status: job?.status || 'running' });
  const emit = next => { telemetry = next; opts.onTelemetry?.(telemetry); };
  const activeJobId = String(job?.jobId || '');
  const sseSigCounts = new Map();
  let processedTraceCount = 0;
  const TRACE_TELEMETRY_EVENTS = new Set([
    'router_decision', 'router_fallback', 'batch_started', 'batch_completed',
    'batch_done', 'model_start', 'candidate_preview', 'question_done',
    'question_ready', 'question_draft', 'item_done', 'block',
    'blind_check', 'repair', 'early_stopped', 'cancelled', 'error', 'complete',
  ]);
  const applyTraceEvents = trace => {
    const safeTrace = Array.isArray(trace) ? trace : [];
    for (let idx = processedTraceCount; idx < safeTrace.length; idx++) {
      const ev = safeTrace[idx];
      const evType = String(ev?.event || ev?.type || '');
      if (!TRACE_TELEMETRY_EVENTS.has(evType)) continue;
      const sig = buildTelemetryEventSignature(evType, ev, activeJobId);
      const seenCount = sseSigCounts.get(sig) || 0;
      if (seenCount > 0) {
        sseSigCounts.set(sig, seenCount - 1);
        continue;
      }
      emit(reduceProposalSseState(telemetry, { type: 'progress', data: { jobId: activeJobId, type: evType, ...ev } }));
    }
    processedTraceCount = safeTrace.length;
  };
  const sse = await streamProposalEvents(exam.id, job.jobId, {
    fetchImpl,
    signal: opts.signal,
    onFrame: rec => {
      const recEvType = rec.type === 'progress' ? String(rec.data?.type || rec.data?.event || '') : String(rec.type || '');
      if (recEvType && rec.type !== 'patch') {
        const sig = buildTelemetryEventSignature(recEvType, rec.data || {}, activeJobId);
        sseSigCounts.set(sig, (sseSigCounts.get(sig) || 0) + 1);
      }
      emit(reduceProposalSseState(telemetry, rec));
      if (rec.type === 'patch' && rec.data) job = { ...job, ...rec.data };
    },
  }).catch(() => ({ supported: false, frames: [] }));
  if (sse?.supported && job.status === 'running') {
    job = await getJson(`/api/exams/${encodeURIComponent(exam.id)}/proposals/${encodeURIComponent(job.jobId)}/status`);
  }
  while (job.status === 'running') {
    if (opts.signal?.aborted) {
      await cancelMatrixJob(exam.id, activeJobId, { fetchImpl, telemetry, onTelemetry: emit });
      throw Error('Đã dừng tác vụ tạo đề xuất.');
    }
    const trace = await getJson(`/api/exams/${encodeURIComponent(exam.id)}/proposals/${encodeURIComponent(job.jobId)}/trace`).catch(() => []);
    applyTraceEvents(trace);
    await new Promise(r => setTimeout(r, 300));
    job = await getJson(`/api/exams/${encodeURIComponent(exam.id)}/proposals/${encodeURIComponent(job.jobId)}/status`);
  }
  emit(reduceProposalSseState(telemetry, { type: 'patch', data: job }));
  const serverConfirmUrl = request.confirmOnServer ? `/api/exams/${encodeURIComponent(exam.id)}/proposals/${encodeURIComponent(job.jobId)}/confirm` : null;
  return { job, telemetry, serverConfirmUrl };
}

async function runScopedPatchForAction(exam, question, field, prompt, opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const fp = await resolveProposalConfigFingerprint(opts);
  const targetField = field || (question.type === 'mcq' ? 'stem' : 'stem');
  const scope = { id: question.id, blockId: question.blockIds?.[targetField] || `${question.id}:${targetField}`, field: targetField };
  const res = await fetchImpl('/api/assistant/patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders(), ...(fp ? { 'X-PoC-Config': fp } : {}) },
    body: JSON.stringify({
      exam: clone(exam),
      effort: exam.aiEffort ?? 1,
      scopes: [scope],
      request: prompt,
      consent: opts.consent !== false,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = Error(extractApiErrorMessage(data, 'Trợ lý AI chưa tạo được bản xem trước cho thao tác này.'));
    err.status = res.status; err.code = data?.code || data?.detail?.code || 'server_error';
    throw err;
  }
  return data;
}

export async function buildMatrixActionDraft(c, request = {}, opts = {}) {
  const exam = request.exam || c.exam();
  const action = String(request.action || '');
  const slot = request.slot || {};
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const qIndex = request.questionId ? questions.findIndex(q => q.id === request.questionId) : -1;
  const question = qIndex >= 0 ? questions[qIndex] : null;
  if ((action === 'equivalent-question' || action === 'change-level' || action === 'generate-solution' || action === 'regenerate-question') && !question) {
    throw Error('Không tìm thấy câu hỏi cần thao tác trên đề.');
  }
  const actionTitles = {
    'fill-cell': 'Bù câu còn thiếu theo ma trận & YCCĐ',
    'equivalent-question': 'Tạo câu tương đương',
    'regenerate-question': 'Sinh lại câu hỏi này',
    'change-level': 'Đổi mức nhận thức câu hỏi',
    'generate-solution': 'Sinh lời giải & hướng dẫn chấm',
    'fix-cell-points': 'Đồng bộ điểm ô về đúng ma trận',
    'sync-cell-yccd': 'Đồng bộ YCCĐ / chương của ô',
  };
  const draftId = 'draft_' + uid();
  const useProposals = opts.forceProposalRoute || (action === 'equivalent-question' || action === 'regenerate-question' || action === 'fill-cell' || action === 'change-level' || action === 'generate-solution');
  const needsRemoteRevision = !['fix-cell-points', 'sync-cell-yccd'].includes(action) && !opts.sseText && !opts.proposalJob && useProposals;
  const baseRevision = (Number.isInteger(exam?.revision) && exam.revision >= 1)
    ? exam.revision
    : needsRemoteRevision
      ? await resolveAuthoritativeExamRevision(exam, c)
      : exam?.revision;
  const targetLevel = request.targetLevel != null ? Number(request.targetLevel) : Number(slot.level ?? question?.level ?? 0);
  const slotPoints = normalizeQuestionPointsFields(slot, question);

  if (action === 'fix-cell-points') {
    const targets = Array.isArray(request.questions) && request.questions.length ? request.questions : (question ? [question] : []);
    if (!targets.length) throw Error('Ô ma trận chưa có câu hỏi để đồng bộ điểm.');
    const changes = targets.map(item => ({
      id: item.id,
      ordinal: questions.findIndex(x => x.id === item.id),
      before: { ...clone(item) },
      after: { ...clone(item), ...slotPoints, v: Number(item.v || 1) + 1 },
    }));
    return {
      draftId, action, title: actionTitles[action], summaryLabel: 'Đồng bộ điểm ô ma trận trước khi lưu',
      examId: exam.id, baseRevision, slot, cellId: slot.cellId || null, slotId: slot.slotId || null,
      questionId: targets.length === 1 ? targets[0].id : null, questionVersion: targets.length === 1 ? Number(targets[0].v || 1) : null,
      changes, telemetry: createProposalTelemetryState({ providerFamily: 'deterministic', status: 'complete', statusText: 'Điều chỉnh điểm chuẩn ma trận (chưa ghi đè nội dung câu)' }),
      mathCheck: { ok: true, issues: [] },
    };
  }

  if (action === 'sync-cell-yccd') {
    const targets = Array.isArray(request.questions) && request.questions.length ? request.questions : (question ? [question] : []);
    if (!targets.length) throw Error('Ô ma trận chưa có câu hỏi để đồng bộ YCCĐ.');
    const changes = targets.map(item => ({
      id: item.id,
      ordinal: questions.findIndex(x => x.id === item.id),
      before: { ...clone(item) },
      after: {
        ...clone(item),
        topic: slot.topic || item.topic,
        chapter: slot.chapter || item.chapter || '',
        requirement: slot.requirement || item.requirement || '',
        cellId: slot.cellId || item.cellId || '',
        ...(slot.slotId ? { slotId: slot.slotId } : {}),
        v: Number(item.v || 1) + 1,
      },
    }));
    return {
      draftId, action, title: actionTitles[action], summaryLabel: 'Đồng bộ YCCĐ theo ma trận GDPT 2018',
      examId: exam.id, baseRevision, slot, cellId: slot.cellId || null, slotId: slot.slotId || null,
      questionId: targets.length === 1 ? targets[0].id : null, questionVersion: targets.length === 1 ? Number(targets[0].v || 1) : null,
      changes, telemetry: createProposalTelemetryState({ providerFamily: 'deterministic', status: 'complete', statusText: 'Khớp chương, chủ đề và YCCĐ (chưa ghi đè câu hỏi)' }),
      mathCheck: { ok: true, issues: [] },
    };
  }

  let proposalJob = opts.proposalJob || null;
  let telemetry = opts.telemetry || createProposalTelemetryState({ providerFamily: opts.providerFamily || '', totalSlots: Math.max(1, Number(request.missingCount || 1)), status: 'running' });
  let serverConfirmUrl = null;

  if (opts.sseText) {
    const replayed = runSseFramesLocally(opts.sseText, telemetry, opts.onTelemetry);
    telemetry = replayed.telemetry;
    proposalJob = replayed.job || proposalJob;
  } else if (!proposalJob) {
    const useProposals = opts.forceProposalRoute || (action === 'equivalent-question' || action === 'regenerate-question' || action === 'fill-cell' || action === 'change-level' || action === 'generate-solution');
    if (useProposals) {
      try {
        const res = await runProposalActionViaEndpoints(exam, slot, question, request, { ...opts, context: c });
        proposalJob = res.job; telemetry = res.telemetry; serverConfirmUrl = res.serverConfirmUrl;
      } catch (err) {
        if (err?.status === 409 || err?.code === 'stale_snapshot' || !question || action === 'fill-cell' || action === 'generate-solution') throw err;
        const patchPrompt = action === 'generate-solution'
          ? `Chỉ sinh hoặc hoàn thiện lời giải chi tiết và barem chấm cho câu hỏi hiện tại. Giữ nguyên đề bài, phương án, đáp án và mọi công thức LaTeX.`
          : action === 'change-level'
            ? `Viết lại câu hỏi sang mức ${LEVELS[targetLevel] || 'mới'} nhưng giữ đúng chủ đề "${slot.topic || question.topic || ''}", YCCĐ "${slot.requirement || question.requirement || ''}" và bảo toàn công thức toán.`
            : action === 'regenerate-question'
              ? `Sinh lại hoàn toàn câu hỏi này để khắc phục lỗi lệch/chưa đủ căn cứ, đảm bảo đúng chuẩn kiến thức, duy nhất một đáp án đúng, giữ đúng dạng câu, mức ${LEVELS[question.level || 0]} và YCCĐ "${slot.requirement || question.requirement || ''}".`
              : `Tạo một câu hỏi tương đương về cấu trúc, dạng câu, mức ${LEVELS[question.level || 0]} và YCCĐ "${slot.requirement || question.requirement || ''}", bảo toàn ký hiệu toán học.`;
        const patchRes = await runScopedPatchForAction(exam, question, action === 'generate-solution' ? 'explanation' : 'stem', patchPrompt, opts);
        const updated = clone(question);
        for (const edit of (patchRes.edits || [])) {
          if (edit.field === 'stem') updated.stem = edit.content;
          else if (edit.field === 'options') updated.options = edit.content;
          else if (edit.field === 'explanation') updated.explanation = edit.content;
          else if (edit.field === 'rubric') updated.rubric = edit.content;
          else if (edit.field === 'answer') updated.answer = edit.content;
          else if (edit.field === 'answerText') updated.answerText = edit.content;
          else if (edit.field === 'truthValues') updated.truthValues = edit.content;
        }
        proposalJob = { status: 'complete', proposal: { questions: [updated] } };
        telemetry = createProposalTelemetryState({ providerFamily: patchRes.providerUsed || 'managed', totalSlots: 1, passedCount: 1, status: 'complete', statusText: 'Đã tạo bản xem trước chờ duyệt' });
      }
    }
  }

  const rawCandidates = Array.isArray(proposalJob?.proposal?.questions) ? proposalJob.proposal.questions : [];
  if (!rawCandidates.length) throw Error('AI chưa trả về câu hỏi đề xuất cho thao tác này.');

  const missingCount = action === 'fill-cell' ? Math.max(1, Number(request.missingCount || 1)) : 1;
  const slotMatched = rawCandidates.filter(cand =>
    (slot.slotId && cand?.slotId === slot.slotId)
    || (slot.cellId && cand?.cellId === slot.cellId)
    || (question?.id && cand?.id === question.id)
    || (cand?.type === slot.type && Number(cand?.level) === Number(slot.level) && String(cand?.topic || '') === String(slot.topic || ''))
  );
  const picked = action === 'fill-cell'
    ? (slotMatched.length ? slotMatched : Number.isInteger(slot.ordinal) && rawCandidates.length > slot.ordinal ? rawCandidates.slice(slot.ordinal) : rawCandidates).slice(0, missingCount)
    : [slotMatched[0] || (Number.isInteger(slot.ordinal) && rawCandidates[slot.ordinal] ? rawCandidates[slot.ordinal] : rawCandidates[0])];
  const changes = [];
  for (let i = 0; i < picked.length; i++) {
    const cand = clone(picked[i] || {});
    if (action === 'fill-cell') {
      const nextQ = {
        ...cand,
        id: cand.id || uid(),
        v: 1,
        approved: false,
        createdBy: 'ai',
        type: slot.type || cand.type || 'mcq',
        level: Number(slot.level ?? cand.level ?? 0),
        topic: slot.topic || cand.topic || '',
        chapter: slot.chapter || cand.chapter || '',
        requirement: slot.requirement || cand.requirement || '',
        cellId: slot.cellId || cand.cellId || '',
        ...(slot.choiceGroup || cand.choiceGroup ? { choiceGroup: slot.choiceGroup || cand.choiceGroup } : {}),
        ...(slot.slotId || cand.slotId ? { slotId: slot.slotId || cand.slotId } : {}),
        ...(slot.scoringMode || cand.scoringMode ? { scoringMode: slot.scoringMode || cand.scoringMode } : {}),
        ...normalizeQuestionPointsFields(slot, cand),
      };
      changes.push({ id: nextQ.id, ordinal: cand.ordinal ?? slot.ordinal ?? (questions.length + i), insertAfterQuestionId: request.insertAfterQuestionId || null, before: null, after: nextQ });
    } else if (action === 'generate-solution') {
      const nextQ = {
        ...clone(question),
        explanation: cand.explanation || question.explanation || '',
        ...(Array.isArray(cand.solutionSteps) && cand.solutionSteps.length ? { solutionSteps: cand.solutionSteps } : {}),
        ...(Array.isArray(cand.rubric) ? { rubric: cand.rubric } : {}),
        v: Number(question.v || 1) + 1,
        approved: false,
      };
      changes.push({ id: question.id, ordinal: qIndex, before: clone(question), after: nextQ });
    } else if (action === 'change-level') {
      const nextLevel = Number(request.targetLevel ?? cand.level ?? targetLevel);
      const nextQ = {
        ...clone(question),
        ...cand,
        id: question.id,
        v: Number(question.v || 1) + 1,
        approved: false,
        level: nextLevel,
        type: question.type || cand.type || 'mcq',
        topic: cand.topic || question.topic || slot.topic || '',
        chapter: cand.chapter || question.chapter || slot.chapter || '',
        requirement: cand.requirement || question.requirement || slot.requirement || '',
        ...(request.targetSlot?.cellId ? { cellId: request.targetSlot.cellId } : question.cellId ? { cellId: question.cellId } : {}),
        ...(request.targetSlot?.slotId ? { slotId: request.targetSlot.slotId } : question.slotId ? { slotId: question.slotId } : {}),
        ...normalizeQuestionPointsFields(request.targetSlot || slot, question),
      };
      changes.push({ id: question.id, ordinal: qIndex, before: clone(question), after: nextQ });
    } else {
      const appendMode = request.replaceMode === 'append';
      const nextId = appendMode ? (cand.id && cand.id !== question.id ? cand.id : uid()) : question.id;
      const nextV = appendMode ? 1 : Number(question.v || 1) + 1;
      const nextQ = {
        ...clone(question),
        ...cand,
        id: nextId,
        v: nextV,
        approved: false,
        createdBy: 'ai',
        type: question.type || cand.type || 'mcq',
        level: Number(cand.level ?? question.level ?? slot.level ?? 0),
        topic: cand.topic || question.topic || slot.topic || '',
        chapter: cand.chapter || question.chapter || slot.chapter || '',
        requirement: cand.requirement || question.requirement || slot.requirement || '',
        ...(slot.cellId || question.cellId ? { cellId: slot.cellId || question.cellId } : {}),
        ...(slot.slotId || question.slotId ? { slotId: slot.slotId || question.slotId } : {}),
        ...normalizeQuestionPointsFields(slot, question),
      };
      if (!cand.independentCheck) delete nextQ.independentCheck;
      changes.push({ id: nextId, ordinal: qIndex + (appendMode ? 1 : 0), insertAfterQuestionId: appendMode ? question.id : null, before: appendMode ? null : clone(question), after: nextQ });
    }
  }

  const allIssues = [];
  for (const item of changes) {
    const checkRes = validateQuestionFormulas(item.after);
    if (!checkRes.ok) allIssues.push(...checkRes.issues);
  }
  return {
    draftId,
    action,
    title: actionTitles[action] || 'Duyệt thay đổi câu hỏi',
    summaryLabel: actionTitles[action] || 'Cập nhật câu hỏi theo ma trận',
    examId: exam.id,
    baseRevision,
    slot,
    cellId: slot.cellId || question?.cellId || null,
    slotId: slot.slotId || question?.slotId || null,
    questionId: request.action === 'fill-cell' || request.replaceMode === 'append' ? null : (question?.id || null),
    questionVersion: request.action === 'fill-cell' || request.replaceMode === 'append' ? null : (question ? Number(question.v || 1) : null),
    targetLevel,
    changes,
    telemetry,
    serverConfirmUrl,
    mathCheck: { ok: !allIssues.length, issues: allIssues },
  };
}

export async function applyApprovedMatrixAction(c, draft, opts = {}) {
  if (!draft || !Array.isArray(draft.changes) || !draft.changes.length) throw Error('Không có đề xuất hợp lệ để áp dụng.');
  const guardRes = validateProposalTargetStillCurrent(c.exam(), draft);
  if (!guardRes.ok) {
    const err = Error(guardRes.message); err.code = guardRes.code; err.status = guardRes.status; throw err;
  }
  if (draft.mathCheck && draft.mathCheck.ok === false) {
    throw Error('Đề xuất có lỗi công thức LaTeX (' + draft.mathCheck.issues[0] + '). Hãy tạo lại trước khi lưu.');
  }
  for (const item of draft.changes) {
    const checkRes = validateQuestionFormulas(item.after);
    if (!checkRes.ok) throw Error('Công thức LaTeX chưa hợp lệ ở bản đề xuất: ' + checkRes.issues[0]);
  }
  if (draft.serverConfirmUrl && opts.confirmOnServer !== false) {
    const fetchImpl = opts.fetchImpl || globalThis.fetch;
    const res = await fetchImpl(draft.serverConfirmUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...db.workspaceHeaders() },
      body: JSON.stringify({ baseRevision: draft.baseRevision, teacherConfirmation: true }),
    });
    if (res.status === 409) {
      const errPayload = await res.json().catch(() => ({}));
      const err = Error(extractApiErrorMessage(errPayload, 'Phiên bản đề đã thay đổi trên máy chủ.'));
      err.code = 'stale_snapshot'; err.status = 409; throw err;
    }
    if (!res.ok) {
      const errPayload = await res.json().catch(() => ({}));
      throw Error(extractApiErrorMessage(errPayload, 'Máy chủ từ chối xác nhận đề xuất.'));
    }
  }
  c.change(draft.summaryLabel || 'Áp dụng thao tác ma trận đã duyệt', target => {
    target.questions = Array.isArray(target.questions) ? target.questions : [];
    for (const item of draft.changes) {
      if (item.before) {
        const idx = target.questions.findIndex(q => q.id === item.before.id);
        if (idx >= 0) {
          target.questions[idx] = clone(item.after);
          if (draft.action === 'generate-solution' || draft.bulk) target.questions[idx].solutionBasis = solutionInputKey(target.questions[idx]);
        } else {
          target.questions.push(clone(item.after));
        }
      } else {
        if (item.insertAfterQuestionId) {
          const afterIdx = target.questions.findIndex(q => q.id === item.insertAfterQuestionId);
          if (afterIdx >= 0) { target.questions.splice(afterIdx + 1, 0, clone(item.after)); continue; }
        }
        if (Number.isInteger(item.ordinal) && item.ordinal >= 0 && item.ordinal <= target.questions.length) {
          target.questions.splice(item.ordinal, 0, clone(item.after));
        } else {
          target.questions.push(clone(item.after));
        }
      }
    }
  }, opts.renderPage === false ? { renderPage: false } : {});
  if (opts.waitForPersist !== false) await c.persist();
  return { ok: true, examRevision: c.exam().revision, appliedCount: draft.changes.length };
}

function safeMathPreviewHTML(text) {
  try { return richTextHTML(text || ''); }
  catch { return `<code>${esc(text || '')}</code>`; }
}

export function renderMatrixActionApprovalModalHTML(draft) {
  if (!draft) return '';
  const telemetryMarkup = draft.telemetry ? renderLiveTelemetryHTML(draft.telemetry) : '';
  const slot = draft.slot || {};
  const formulaOk = draft.mathCheck?.ok !== false;
  const metaPills = [
    slot.slotId ? `Ô ${slot.slotId}` : (slot.cellId ? `Ô ${slot.cellId}` : ''),
    slot.topic ? `Chủ đề: ${slot.topic}` : '',
    slot.level != null ? `Mức: ${LEVELS[draft.targetLevel ?? slot.level] || '—'}` : '',
    slot.points != null ? `${Number(slot.points).toLocaleString('vi-VN')}đ` : '',
  ].filter(Boolean);
  const rowsHTML = draft.changes.map(item => {
    const b = item.before, a = item.after;
    const verText = b ? `v${b.v || 1} → v${a.v || 1}` : `Thêm mới · v${a.v || 1}`;
    const stemChanged = !b || b.stem !== a.stem;
    const stepsChanged = !b || JSON.stringify(b.solutionSteps || []) !== JSON.stringify(a.solutionSteps || []);
    const expChanged = !b || (b.explanation || '') !== (a.explanation || '') || stepsChanged;
    const levelChanged = b && b.level !== a.level;
    const ptsChanged = b && (b.points !== a.points || b.pointsP100 !== a.pointsP100);
    return `<article class="matrix-action-diff-card">
   <header class="matrix-action-diff-head">
    <b>${b ? `Câu ${(item.ordinal ?? 0) + 1}` : 'Câu mới theo ma trận'} · ${esc(verText)}</b>
    <span class="pill">${esc(QUESTION_TYPES[a.type || 'mcq'] || 'Trắc nghiệm')}</span>
   </header>
   ${levelChanged ? `<p class="matrix-action-meta-change">Mức nhận thức: <del>${esc(LEVELS[b.level] || '—')}</del> → <ins>${esc(LEVELS[a.level] || '—')}</ins></p>` : ''}
   ${ptsChanged ? `<p class="matrix-action-meta-change">Điểm: <del>${Number(b.points || 0).toLocaleString('vi-VN')}đ</del> → <ins>${Number(a.points || 0).toLocaleString('vi-VN')}đ</ins></p>` : ''}
   ${stemChanged ? `<div class="diff diff-side-by-side">
    <div class="diff-col"><span class="diff-col-label">Hiện tại</span><div>${b ? safeMathPreviewHTML(b.stem) : '<i>Ô đang thiếu câu</i>'}</div></div>
    <div class="diff-col"><span class="diff-col-label">Đề xuất sau duyệt</span><div>${safeMathPreviewHTML(a.stem)}</div></div>
   </div>`: `<div class="matrix-action-kept-stem"><span class="diff-col-label">Giữ nguyên đề bài &amp; công thức</span><div>${safeMathPreviewHTML(a.stem)}</div></div>`}
   ${Array.isArray(a.options) && a.options.length && stemChanged ? `<ol class="matrix-action-opts" type="A">${a.options.map(opt => `<li>${safeMathPreviewHTML(opt)}</li>`).join('')}</ol>` : ''}
   ${draft.action === 'generate-solution' && b ? `<div class="diff diff-side-by-side solution-comparison">
    <div class="diff-col"><span class="diff-col-label">Lời giải hiện tại</span><div>${safeMathPreviewHTML(b.explanation || 'Chưa có giải thích đáp án.')}</div><ol>${(b.solutionSteps || []).map(step => `<li>${safeMathPreviewHTML(step)}</li>`).join('')}</ol></div>
    <div class="diff-col"><span class="diff-col-label">Lời giải mới · chỉ lưu khi Áp dụng</span><div>${safeMathPreviewHTML(a.explanation || '')}</div><ol>${(a.solutionSteps || []).map(step => `<li>${safeMathPreviewHTML(step)}</li>`).join('')}</ol></div>
   </div>` : ''}
   ${expChanged && draft.action !== 'generate-solution' ? `<div class="matrix-action-exp"><b>${a.type === 'essay' ? 'Giải thích đáp án:' : 'Lời giải ngắn gọn:'}</b><div>${safeMathPreviewHTML(a.explanation || '')}</div>${Array.isArray(a.solutionSteps) && a.solutionSteps.length ? `<div class="matrix-action-steps"><b>${a.type === 'essay' ? 'Đáp án chi tiết từng bước:' : 'Giải từng bước (Step-by-step):'}</b><ol>${a.solutionSteps.map((step, idx) => `<li><b>Bước ${idx + 1}:</b> ${safeMathPreviewHTML(String(step || '').replace(/^Bước\s*\d+\s*[:.)-]\s*/i, ''))}</li>`).join('')}</ol></div>` : ''}</div>` : ''}
  </article>`;
  }).join('');
  return `<div class="matrix-approval-modal" data-draft-id="${esc(draft.draftId)}">
  ${telemetryMarkup}
  <div class="matrix-approval-pills">${metaPills.map(p => `<span class="pill">${esc(p)}</span>`).join('')}<span class="pill ${formulaOk ? 'is-ok' : 'is-danger'}">${formulaOk ? '✓ Công thức LaTeX nguyên vẹn' : '✕ Lỗi công thức LaTeX'}</span></div>
  ${draft.slot?.requirement ? `<p class="matrix-approval-yccd"><b>YCCĐ đối chiếu:</b> ${esc(draft.slot.requirement)}</p>` : ''}
  <div class="matrix-action-diff-list">${rowsHTML}</div>
  <div class="modal-foot">
   <button type="button" data-action="cancel-matrix-action">✕ Hủy, giữ nguyên đề</button>
   <button type="button" class="primary" data-action="confirm-matrix-action" data-draft-id="${esc(draft.draftId)}"${formulaOk ? '' : ' disabled'}>✓ Duyệt và áp dụng lên đề</button>
  </div>
 </div>`;
}

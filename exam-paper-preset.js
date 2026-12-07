export const EXAM_PAPER_PRESETS_UI = [
  {
    id: 'classic',
    label: 'Mặc định bàn soạn',
    shortLabel: 'Mặc định',
    fontSize: 15,
    lineHeight: 1.5,
    description: 'Khổ bàn soạn chuẩn 15pt, giữ nguyên trình bày cổ điển.',
    defaults: {
      examPreset: 'classic',
      showAdminHeaderOnWeb: false,
      showScoreBox: false,
      writeOnPaper: false,
      partGrouping: 'none',
      partNumbering: 'continuous',
      showSignatureBlock: false,
    },
  },
  {
    id: 'bgd_thpt_2025',
    label: 'Chuẩn THPT 2025 (TT 24 / CV 7991)',
    shortLabel: 'Chuẩn THPT 2025',
    fontSize: 12,
    lineHeight: 1.15,
    description: 'Times New Roman 12pt, 2 cột Quốc hiệu/Trường, ô Mã đề, phân PHẦN I–IV, chữ ký cuối đề.',
    defaults: {
      examPreset: 'bgd_thpt_2025',
      officialHeader: true,
      showAdminHeaderOnWeb: true,
      font: 'Times New Roman',
      fontSize: 12,
      lineHeight: 1.15,
      partGrouping: 'auto',
      partNumbering: 'per_part',
      showScoreBox: false,
      writeOnPaper: false,
      showSignatureBlock: true,
    },
  },
  {
    id: 'school_periodic',
    label: 'Kiểm tra định kỳ THCS / THPT',
    shortLabel: 'Định kỳ THCS/THPT',
    fontSize: 12,
    lineHeight: 1.2,
    description: '12pt, Tổ chuyên môn, tùy chọn Khung Điểm – Lời phê & dòng chấm làm bài trên đề.',
    defaults: {
      examPreset: 'school_periodic',
      officialHeader: true,
      showAdminHeaderOnWeb: true,
      font: 'Times New Roman',
      fontSize: 12,
      lineHeight: 1.2,
      partGrouping: 'auto',
      partNumbering: 'per_part',
      showScoreBox: true,
      writeOnPaper: true,
      showSignatureBlock: false,
    },
  },
  {
    id: 'primary_tt27',
    label: 'Tiểu học (Thông tư 27/2020)',
    shortLabel: 'Tiểu học TT27',
    fontSize: 13,
    lineHeight: 1.3,
    description: 'Cỡ chữ 13pt thoáng rõ, Khung Điểm – Nhận xét GV, ô [  ] Đúng/Sai và dòng chấm làm bài.',
    defaults: {
      examPreset: 'primary_tt27',
      officialHeader: true,
      showAdminHeaderOnWeb: true,
      font: 'Times New Roman',
      fontSize: 13,
      lineHeight: 1.3,
      partGrouping: 'auto',
      partNumbering: 'per_part',
      showScoreBox: true,
      writeOnPaper: true,
      showSignatureBlock: false,
    },
  },
];

export const EXAM_PERIOD_SUGGESTIONS = [
  'KIỂM TRA GIỮA HỌC KỲ I',
  'KIỂM TRA CUỐI HỌC KỲ I',
  'KIỂM TRA GIỮA HỌC KỲ II',
  'KIỂM TRA CUỐI HỌC KỲ II',
  'KIỂM TRA ĐỊNH KỲ (45 PHÚT)',
  'KIỂM TRA THƯỜNG XUYÊN (15 PHÚT)',
  'KỲ THI THỬ TỐT NGHIỆP THPT',
];

export function normalizeExamPresetKey(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return EXAM_PAPER_PRESETS_UI.some(item => item.id === key) ? key : 'classic';
}

export function getExamPresetMeta(raw) {
  const key = normalizeExamPresetKey(raw);
  return EXAM_PAPER_PRESETS_UI.find(item => item.id === key) || EXAM_PAPER_PRESETS_UI[0];
}

export function applyExamPresetDefaults(layout, presetKey) {
  const next = { ...(layout && typeof layout === 'object' ? layout : {}) };
  const key = normalizeExamPresetKey(presetKey);
  const meta = getExamPresetMeta(key);
  Object.assign(next, meta.defaults);
  if (key === 'classic') {
    delete next.customFontSize;
    next.fontSize = 15;
    next.lineHeight = 1.5;
  } else {
    next.customFontSize = false;
  }
  return next;
}

export function extractSchoolProfilePatch(exam, previousProfile = {}) {
  const layout = exam?.layout && typeof exam.layout === 'object' ? exam.layout : {};
  const presetKey = normalizeExamPresetKey(layout.examPreset || exam?.examPreset);
  return {
    ...(previousProfile && typeof previousProfile === 'object' ? previousProfile : {}),
    department: String(exam?.department || '').trim(),
    school: String(exam?.school || '').trim(),
    teacherTeam: String(exam?.teacherTeam || '').trim(),
    examPeriod: String(exam?.examPeriod || '').trim(),
    academicYear: String(exam?.academicYear || '').trim(),
    defaultExamPreset: presetKey,
    layout: structuredClone(layout),
  };
}

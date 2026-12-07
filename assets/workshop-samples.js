/** Kho mẫu đề chuẩn tiếng Việt cho 9 môn học Workshop (GDPT 2018 & Cấu trúc BGD 2025). */

const normKey = s => String(s ?? '')
  .trim()
  .toLocaleLowerCase('vi-VN')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/\bquy/g, 'qui')
  .replace(/([bcdfghklmnpqrstvwxz])y(?![aeiou])/g, '$1i')
  .replace(/\s+/g, ' ');

const WORKSHOP_SUBJECT_ALIASES = {
  'toan': 'toan',
  'toan hoc': 'toan',
  'math': 'toan',
  'mathematics': 'toan',
  'ngu van': 'ngu van',
  'tieng viet': 'ngu van',
  'van': 'ngu van',
  'van hoc': 'ngu van',
  'literature': 'ngu van',
  'tieng anh': 'tieng anh',
  'anh': 'tieng anh',
  'anh van': 'tieng anh',
  'ngoai ngu': 'tieng anh',
  'english': 'tieng anh',
  'vat li': 'vat li',
  'li': 'vat li',
  'physics': 'vat li',
  'hoa hoc': 'hoa hoc',
  'hoa': 'hoa hoc',
  'chemistry': 'hoa hoc',
  'sinh hoc': 'sinh hoc',
  'sinh': 'sinh hoc',
  'biology': 'sinh hoc',
  'lich su': 'lich su',
  'su': 'lich su',
  'history': 'lich su',
  'dia li': 'dia li',
  'dia': 'dia li',
  'geography': 'dia li',
  'tin hoc': 'tin hoc',
  'tin': 'tin hoc',
  'khoa hoc may tinh': 'tin hoc',
  'informatics': 'tin hoc',
  'computer science': 'tin hoc',
  'cs': 'tin hoc',
  'cong nghe': 'cong nghe',
  'khoa hoc tu nhien': 'khoa hoc tu nhien',
  'khtn': 'khoa hoc tu nhien',
  'gdcd': 'gdcd',
  'giao duc cong dan': 'gdcd',
  'gdktpl': 'giao duc kinh te va phap luat',
  'gdkt pl': 'giao duc kinh te va phap luat',
  'giao duc kinh te va phap luat': 'giao duc kinh te va phap luat',
  'kinh te phap luat': 'giao duc kinh te va phap luat',
};

const subjectKey = s => {
  const k = normKey(s).replace(/&/g, ' ').replace(/\s+/g, ' ').trim();
  return WORKSHOP_SUBJECT_ALIASES[k] || k;
};

const isConfirmedPref = pref => Number.isSafeInteger(pref?.confirmedAt) && pref.confirmedAt > 0;

function filterScopedPrefs(prefs = [], subject = '', grade = '') {
  if (!Array.isArray(prefs)) return [];
  const eSub = subjectKey(subject);
  const eGrade = normKey(grade);
  return prefs.filter(pref => {
    if (!isConfirmedPref(pref)) return false;
    const scope = pref?.scopeType || (pref?.subject && pref?.grade ? 'subject_grade' : pref?.subject ? 'subject' : 'all');
    if (scope === 'all') return true;
    const pSub = String(pref?.subject || '').trim();
    if (scope === 'subject' || scope === 'subject_grade') {
      if (pSub && eSub && subjectKey(pSub) !== eSub) return false;
      if (scope === 'subject') return true;
      const pGrade = normKey(pref?.grade || '');
      return !pGrade || !eGrade || pGrade === eGrade;
    }
    return true;
  });
}

const escHtml = s => String(s ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[ch]));

const cellText = cell => (cell && typeof cell === 'object' ? String(cell.text ?? cell.label ?? '') : String(cell ?? ''));

const freshId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : `ws-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`);

const deepClone = value => (typeof structuredClone === 'function'
  ? structuredClone(value)
  : JSON.parse(JSON.stringify(value)));

/** Dựng bảng HTML chuẩn ngữ nghĩa có `<caption>`, `<thead><tr><th>` và `<tbody>`. */
export function renderWorkshopTableHTML(table) {
  if (!table || !Array.isArray(table.rows) || !table.rows.length) return '';
  const caption = table.caption ? `<caption>${escHtml(table.caption)}</caption>` : '';
  const hasHeader = table.hasHeader !== false && table.rows.length > 1;
  if (hasHeader) {
    const [headRow, ...bodyRows] = table.rows;
    const thead = `<thead><tr>${headRow.map(cell => `<th scope="col">${escHtml(cellText(cell))}</th>`).join('')}</tr></thead>`;
    const tbody = `<tbody>${bodyRows.map(row => `<tr>${row.map(cell => `<td>${escHtml(cellText(cell))}</td>`).join('')}</tr>`).join('')}</tbody>`;
    return `<table class="inserted-table workshop-data-table">${caption}${thead}${tbody}</table>`;
  }
  const tbody = `<tbody>${table.rows.map(row => `<tr>${row.map(cell => `<td>${escHtml(cellText(cell))}</td>`).join('')}</tr>`).join('')}</tbody>`;
  return `<table class="inserted-table workshop-data-table">${caption}${tbody}</table>`;
}

const mcq = (stem, options, answer, topic, level, points, explanation, extra = {}) => ({
  type: 'mcq',
  stem,
  options,
  answer,
  answerKnown: true,
  answerText: '',
  truthValues: [],
  points,
  topic,
  level,
  explanation,
  rubric: [],
  ...extra,
});

const tf = (stem, options, truthValues, topic, level, points, explanation, extra = {}) => ({
  type: 'truefalse',
  stem,
  options,
  answer: null,
  answerKnown: true,
  answerText: '',
  truthValues,
  points,
  topic,
  level,
  explanation,
  rubric: [],
  ...extra,
});

const shortQ = (stem, answerText, topic, level, points, explanation, extra = {}) => ({
  type: 'short',
  stem,
  options: [],
  answer: null,
  answerKnown: true,
  answerText: String(answerText),
  truthValues: [],
  points,
  topic,
  level,
  explanation,
  rubric: [],
  ...extra,
});

const essayQ = (stem, points, topic, level, explanation, rubric = [], extra = {}) => ({
  type: 'essay',
  stem,
  options: [],
  answer: null,
  answerKnown: false,
  answerText: '',
  truthValues: [],
  points,
  topic,
  level,
  explanation,
  rubric: rubric.map(([text, pts]) => ({ text, points: pts })),
  ...extra,
});

const PHYSICS_EXP_TABLE = {
  id: 'ws-tbl-vatli-nhiet',
  caption: 'Bảng 1. Kết quả đo nhiệt độ nước theo thời gian đun bằng dây điện trở công suất không đổi P = 120 W (m = 0,20 kg)',
  hasHeader: true,
  rows: [
    ['Lần đo', 'Thời gian t (s)', 'Nhiệt độ T (°C)', 'Độ tăng ΔT (K)', 'Nhiệt lượng Q = P·t (J)'],
    ['1', '0', '25,0', '0,0', '0'],
    ['2', '60', '33,5', '8,5', '7 200'],
    ['3', '120', '42,1', '17,1', '14 400'],
    ['4', '180', '50,6', '25,6', '21 600'],
    ['5', '240', '59,2', '34,2', '28 800'],
  ],
};

const GEO_STATS_TABLE = {
  id: 'ws-tbl-diali-vung',
  caption: 'Bảng 1. Tổng sản phẩm trên địa bàn (GRDP theo giá hiện hành) và cơ cấu kinh tế một số vùng năm 2024 (số liệu minh họa)',
  hasHeader: true,
  rows: [
    ['Vùng kinh tế', 'GRDP (nghìn tỉ đồng)', 'Nông – Lâm – Thủy sản (%)', 'Công nghiệp – Xây dựng (%)', 'Dịch vụ (%)'],
    ['Đồng bằng sông Hồng', '3 180', '5,4', '43,2', '51,4'],
    ['Đông Nam Bộ', '3 520', '3,8', '45,6', '50,6'],
    ['Đồng bằng sông Cửu Long', '1 290', '27,5', '28,4', '44,1'],
    ['Trung du và miền núi Bắc Bộ', '960', '19,2', '41,8', '39,0'],
  ],
};

export const WORKSHOP_SUBJECT_TEMPLATES = [
  {
    id: 'ws-toan-12-bgd2025',
    subject: 'Toán',
    grade: '12',
    minutes: 90,
    title: 'Đề minh họa BGD 2025 — Toán 12 (4 phần chuẩn)',
    shortTitle: 'Toán 12 · Cấu trúc BGD 2025',
    desc: '12 TNKQ · 4 Đúng/Sai (a-b-c-d) · 6 Trả lời ngắn · 1 Tự luận mở rộng (10,0 điểm)',
    badge: 'BGD 2025',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Đề gồm 4 phần: Phần I (12 câu TNKQ nhiều lựa chọn), Phần II (4 câu Đúng/Sai a–d), Phần III (6 câu Trả lời ngắn) và Phần IV (1 câu Tự luận mở rộng). Tổng 10,0 điểm.',
    fullExam: false,
    doc: {
      name: 'Khung đề minh họa Toán 12 · Cấu trúc BGD 2025',
      text: 'CẤU TRÚC ĐỀ THI TỐT NGHIỆP THPT TỪ 2025 — MÔN TOÁN 12\n\n[Chuyên đề 1] Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số.\n[Chuyên đề 2] Vectơ và hệ tọa độ trong không gian Oxyz.\n[Chuyên đề 3] Nguyên hàm, tích phân và ứng dụng hình học.\n[Chuyên đề 4] Các số đặc trưng đo mức độ phân tán của mẫu số liệu ghép nhóm & Xác suất có điều kiện.',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    matrix: [
      { topic: 'Hàm số & Đạo hàm', type: 'mcq', targets: [2, 2, 0, 0], points: 0.25 },
      { topic: 'Nguyên hàm & Tích phân', type: 'mcq', targets: [1, 2, 0, 0], points: 0.25 },
      { topic: 'Hình học Oxyz', type: 'mcq', targets: [2, 1, 0, 0], points: 0.25 },
      { topic: 'Thống kê & Xác suất', type: 'mcq', targets: [1, 1, 0, 0], points: 0.25 },
      { topic: 'Hàm số & Đạo hàm', type: 'truefalse', targets: [0, 1, 0, 0], points: 1 },
      { topic: 'Nguyên hàm & Tích phân', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Hình học Oxyz', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Thống kê & Xác suất', type: 'truefalse', targets: [0, 1, 0, 0], points: 1 },
      { topic: 'Ứng dụng thực tiễn Toán 12', type: 'short', targets: [0, 2, 3, 1], points: 0.25 },
      { topic: 'Tối ưu hóa & Biện luận tham số', type: 'essay', targets: [0, 0, 0, 1], points: 1.5 },
    ],
    questions: [
      mcq('Cho hàm số $y = x^3 - 3x + 2$. Hàm số đồng biến trên khoảng nào sau đây?', ['$(-1; 1)$', '$(-\\infty; -1)$', '$(0; 2)$', '$(-2; 0)$'], 1, 'Hàm số & Đạo hàm', 0, 0.25, '$y\' = 3x^2 - 3 > 0 \\Leftrightarrow x < -1$ hoặc $x > 1$.'),
      mcq('Đường tiệm cận ngang của đồ thị hàm số $y = \\frac{2x - 1}{x + 3}$ là đường thẳng nào?', ['$y = 2$', '$y = -3$', '$x = -3$', '$y = \\frac{1}{3}$'], 0, 'Hàm số & Đạo hàm', 0, 0.25, '$\\lim_{x \\to \\pm\\infty} \\frac{2x - 1}{x + 3} = 2$ nên tiệm cận ngang là $y = 2$.'),
      mcq('Giá trị lớn nhất của hàm số $f(x) = -x^2 + 4x + 1$ trên đoạn $[0; 3]$ bằng bao nhiêu?', ['$1$', '$4$', '$5$', '$6$'], 2, 'Hàm số & Đạo hàm', 1, 0.25, '$f\'(x) = -2x + 4 = 0 \\Leftrightarrow x = 2 \\in [0;3]$; $f(0)=1, f(2)=5, f(3)=4 \\Rightarrow \\max = 5$.'),
      mcq('Đồ thị hàm số $y = \\frac{x^2 + x + 1}{x - 1}$ có đường tiệm cận xiên là đường thẳng nào?', ['$y = x + 2$', '$y = x + 1$', '$y = x - 2$', '$y = 2x + 1$'], 0, 'Hàm số & Đạo hàm', 1, 0.25, 'Chia đa thức: $y = x + 2 + \\frac{3}{x - 1}$, suy ra tiệm cận xiên $y = x + 2$.'),
      mcq('Họ tất cả các nguyên hàm của hàm số $f(x) = 3x^2 + \\cos x$ là:', ['$x^3 + \\sin x + C$', '$x^3 - \\sin x + C$', '$6x - \\sin x + C$', '$3x^3 + \\sin x + C$'], 0, 'Nguyên hàm & Tích phân', 0, 0.25, '$\\int (3x^2 + \\cos x)\\,dx = x^3 + \\sin x + C$.'),
      mcq('Tính tích phân $I = \\int_0^2 (2x + 1)\\,dx$.', ['$4$', '$5$', '$6$', '$8$'], 2, 'Nguyên hàm & Tích phân', 1, 0.25, '$I = \\left.(x^2 + x)\\right|_0^2 = 4 + 2 = 6$.'),
      mcq('Diện tích hình phẳng giới hạn bởi đồ thị hàm số $y = x^2$, trục hoành và hai đường thẳng $x = 0, x = 3$ bằng:', ['$3$', '$6$', '$9$', '$27$'], 2, 'Nguyên hàm & Tích phân', 1, 0.25, '$S = \\int_0^3 x^2\\,dx = \\left.\\frac{x^3}{3}\\right|_0^3 = 9$.'),
      mcq('Trong không gian $Oxyz$, cho hai điểm $A(1; -2; 3)$ và $B(3; 0; 1)$. Tọa độ vectơ $\\overrightarrow{AB}$ là:', ['$(2; 2; -2)$', '$(4; -2; 4)$', '$(-2; -2; 2)$', '$(2; -2; -2)$'], 0, 'Hình học Oxyz', 0, 0.25, '$\\overrightarrow{AB} = (3-1; 0-(-2); 1-3) = (2; 2; -2)$.'),
      mcq('Trong không gian $Oxyz$, một vectơ pháp tuyến của mặt phẳng $(P): 2x - y + 3z - 5 = 0$ là:', ['$\\vec{n} = (2; -1; 3)$', '$\\vec{n} = (2; 1; 3)$', '$\\vec{n} = (2; -1; -5)$', '$\\vec{n} = (-1; 3; -5)$'], 0, 'Hình học Oxyz', 0, 0.25, 'Hệ số trước $x, y, z$ lần lượt là $(2; -1; 3)$.'),
      mcq('Trong không gian $Oxyz$, mặt cầu $(S): (x - 1)^2 + (y + 2)^2 + z^2 = 9$ có tâm $I$ và bán kính $R$ là:', ['$I(1; -2; 0), R = 3$', '$I(-1; 2; 0), R = 3$', '$I(1; -2; 0), R = 9$', '$I(1; 2; 0), R = 3$'], 0, 'Hình học Oxyz', 1, 0.25, 'Tâm $I(1; -2; 0)$ và bán kính $R = \\sqrt{9} = 3$.'),
      mcq('Khoảng biến thiên của mẫu số liệu ghép nhóm có nhóm đầu $[10; 20)$ và nhóm cuối $[50; 60)$ bằng:', ['$40$', '$50$', '$60$', '$10$'], 1, 'Thống kê & Xác suất', 0, 0.25, 'Khoảng biến thiên $R = u_{k+1} - u_1 = 60 - 10 = 50$.'),
      mcq('Cho hai biến cố $A, B$ với $P(B) = 0{,}5$ và $P(A \\cap B) = 0{,}2$. Xác suất có điều kiện $P(A \\mid B)$ bằng:', ['$0{,}1$', '$0{,}25$', '$0{,}4$', '$0{,}7$'], 2, 'Thống kê & Xác suất', 1, 0.25, '$P(A \\mid B) = \\frac{P(A \\cap B)}{P(B)} = \\frac{0{,}2}{0{,}5} = 0{,}4$.'),
      tf('Cho hàm số $f(x) = x^3 - 3x^2 + 2$. Xét tính đúng/sai của các mệnh đề sau:', [
        'a) Đạo hàm của hàm số là $f\'(x) = 3x^2 - 6x$.',
        'b) Hàm số đạt cực đại tại $x = 0$ với $f(0) = 2$.',
        'c) Hàm số đồng biến trên khoảng $(0; 2)$.',
        'd) Tiếp tuyến của đồ thị tại điểm $M(1; 0)$ có hệ số góc bằng $-3$.',
      ], [true, true, false, true], 'Hàm số & Đạo hàm', 1, 1, 'a) Đúng ($f\'(x)=3x^2-6x$). b) Đúng ($f\'(x)$ đổi dấu $+$ sang $-$ qua $0$). c) Sai (nghịch biến trên $(0;2)$). d) Đúng ($f\'(1)=-3$).'),
      tf('Một chất điểm chuyển động thẳng với vận tốc $v(t) = 3t^2 - 6t + 5$ (m/s), trong đó $t \\ge 0$ tính bằng giây. Xét các khẳng định sau:', [
        'a) Vận tốc ban đầu tại $t = 0$ là $5\\text{ m/s}$.',
        'b) Gia tốc của chất điểm tại thời điểm $t$ là $a(t) = 6t - 6\\text{ (m/s}^2\\text{)}$.',
        'c) Quãng đường đi được trong $2$ giây đầu tiên là $6\\text{ m}$.',
        'd) Chất điểm đạt vận tốc nhỏ nhất bằng $2\\text{ m/s}$ tại $t = 1\\text{ s}$.',
      ], [true, true, true, true], 'Nguyên hàm & Tích phân', 2, 1, 'a) $v(0)=5$ Đúng. b) $a(t)=v\'(t)=6t-6$ Đúng. c) $v(t)=3(t-1)^2+2>0$, $s=\\int_0^2(3t^2-6t+5)dt=[t^3-3t^2+5t]_0^2=8-12+10=6$ Đúng. d) $\\min v = v(1) = 2$ Đúng.'),
      tf('Trong không gian $Oxyz$, cho mặt phẳng $(P): x + 2y - 2z + 3 = 0$ và điểm $M(1; 0; 2)$. Xét các khẳng định sau:', [
        'a) Vectơ $\\vec{n} = (1; 2; -2)$ là một vectơ pháp tuyến của $(P)$.',
        'b) Điểm $M$ thuộc mặt phẳng $(P)$.',
        'c) Khoảng cách từ $M$ đến $(P)$ bằng $0$.',
        'd) Đường thẳng đi qua $M$ và vuông góc với $(P)$ có vectơ chỉ phương $\\vec{u} = (1; 2; -2)$.',
      ], [true, true, true, true], 'Hình học Oxyz', 2, 1, 'Thay $M(1;0;2)$ vào $(P)$: $1 + 0 - 4 + 3 = 0$, nên $M \\in (P)$ và $d(M,(P))=0$. Cả 4 ý đều Đúng.'),
      tf('Một xưởng có hai dây chuyền I và II sản xuất lần lượt $60\\%$ và $40\\%$ tổng số sản phẩm. Tỉ lệ sản phẩm đạt chuẩn của dây chuyền I là $95\\%$, của dây chuyền II là $90\\%$. Chọn ngẫu nhiên 1 sản phẩm từ kho:', [
        'a) Xác suất sản phẩm do dây chuyền I sản xuất là $0{,}6$.',
        'b) Xác suất sản phẩm đạt chuẩn biết nó thuộc dây chuyền II là $0{,}9$.',
        'c) Xác suất sản phẩm được chọn đạt chuẩn là $0{,}93$.',
        'd) Biết sản phẩm đạt chuẩn, xác suất để nó thuộc dây chuyền I lớn hơn $0{,}65$.',
      ], [true, true, true, false], 'Thống kê & Xác suất', 1, 1, 'c) $P(C)=0{,}6\\cdot 0{,}95+0{,}4\\cdot 0{,}90=0{,}57+0{,}36=0{,}93$ Đúng. d) $P(I\\mid C)=0{,}57/0{,}93 \\approx 0{,}613 < 0{,}65$ nên Sai.'),
      shortQ('Tìm giá trị nhỏ nhất của hàm số $y = x + \\frac{4}{x}$ trên khoảng $(0; +\\infty)$.', '4', 'Ứng dụng thực tiễn Toán 12', 1, 0.25, 'Theo bất đẳng thức AM–GM: $x + \\frac{4}{x} \\ge 2\\sqrt{4} = 4$, dấu bằng tại $x = 2$.'),
      shortQ('Tính tích phân $\\int_1^3 (2x - 1)\\,dx$.', '6', 'Ứng dụng thực tiễn Toán 12', 1, 0.25, '$[x^2 - x]_1^3 = (9-3) - (1-1) = 6$.'),
      shortQ('Trong không gian $Oxyz$, tính khoảng cách từ điểm $A(2; -1; 2)$ đến gốc tọa độ $O$.', '3', 'Ứng dụng thực tiễn Toán 12', 2, 0.25, '$OA = \\sqrt{2^2 + (-1)^2 + 2^2} = \\sqrt{9} = 3$.'),
      shortQ('Một hộp có $5$ bi đỏ và $3$ bi xanh. Lấy ngẫu nhiên lần lượt $2$ bi không hoàn lại. Tính xác suất để cả $2$ bi đều màu đỏ (viết dạng phân số tối giản).', '5/14', 'Ứng dụng thực tiễn Toán 12', 2, 0.25, '$P = \\frac{5}{8} \\cdot \\frac{4}{7} = \\frac{20}{56} = \\frac{5}{14}$.'),
      shortQ('Tính thể tích khối tròn xoay tạo thành khi quay hình phẳng giới hạn bởi $y = \\sqrt{x}$, $y = 0$, $x = 0$, $x = 4$ quanh trục $Ox$ theo đơn vị $\\pi$ (chỉ nhập hệ số trước $\\pi$).', '8', 'Ứng dụng thực tiễn Toán 12', 2, 0.25, '$V = \\pi \\int_0^4 x\\,dx = \\pi \\cdot \\left.\\frac{x^2}{2}\\right|_0^4 = 8\\pi$. Hệ số là $8$.'),
      shortQ('Một bể chứa hình hộp chữ nhật không nắp có đáy là hình vuông cạnh $x$ (m) và thể tích $32\\text{ m}^3$. Tìm $x$ để diện tích toàn phần cần xây là nhỏ nhất.', '4', 'Ứng dụng thực tiễn Toán 12', 3, 0.25, 'Chiều cao $h = 32/x^2$. Diện tích $S(x) = x^2 + 4xh = x^2 + \\frac{128}{x}$. $S\'(x) = 2x - \\frac{128}{x^2} = 0 \\Leftrightarrow x^3 = 64 \\Leftrightarrow x = 4$.'),
      essayQ('Cho hàm số $y = x^3 - 3mx^2 + 3(m^2 - 1)x$.\na) Khảo sát sự biến thiên và tìm cực trị của hàm số khi $m = 1$.\nb) Tìm tất cả các giá trị thực của tham số $m$ để đồ thị hàm số có hai điểm cực trị $A, B$ sao cho khoảng cách từ gốc tọa độ $O$ đến đường thẳng $AB$ lớn nhất.', 1.5, 'Tối ưu hóa & Biện luận tham số', 3, 'a) Khi $m=1$: $y=x^3-3x^2$, $y\'=3x^2-6x=0 \\Leftrightarrow x=0$ (CĐ $y=0$) hoặc $x=2$ (CT $y=-4$).\nb) $y\'=3(x^2-2mx+m^2-1)=0$ có hai nghiệm phân biệt $x_1=m-1, x_2=m+1$ với mọi $m$. Đường thẳng đi qua hai điểm cực trị có phương trình $y = -2x + 2m^3 - 2m$ hay $2x + y - 2m(m^2-1) = 0$. Tùy điều kiện ràng buộc miền tham số giáo viên chốt tiêu chí chấm theo lập luận.', [
        ['Tính đúng $y\'$, lập bảng biến thiên và kết luận cực đại $(0;0)$, cực tiểu $(2;-4)$ khi $m=1$', 0.5],
        ['Chứng minh hàm số luôn có hai điểm cực trị $x_1 = m-1, x_2 = m+1$ với mọi $m \\in \\mathbb{R}$', 0.5],
        ['Lập được phương trình đường thẳng qua hai điểm cực trị và biện luận khoảng cách từ $O$', 0.5],
      ]),
    ],
  },
  {
    id: 'ws-tin-hoc-12-tracks',
    subject: 'Tin học',
    grade: '12',
    minutes: 50,
    title: 'Đề kiểm tra Tin học 12 — 2 hướng KHMT & Ứng dụng (kèm câu 5 lựa chọn A–E)',
    shortTitle: 'Tin học 12 · 2 hướng lựa chọn + A–E',
    desc: 'Phần chung (có câu 5 lựa chọn A–E) + Nhánh tự chọn KHMT & Ứng dụng (10,0 điểm hiệu lực)',
    badge: '2 hướng + A–E',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Thí sinh làm toàn bộ Phần chung và chọn ĐÚNG MỘT trong hai nhánh tự chọn: Nhánh KHMT (Khoa học máy tính) hoặc Nhánh Ứng dụng (Tin học ứng dụng). Lưu ý có câu hỏi 5 phương án lựa chọn A–E.',
    fullExam: false,
    doc: {
      name: 'Khung đề Tin học 12 · 2 định hướng GDPT 2018',
      text: 'TIN HỌC 12 — CẤU TRÚC PHẦN CHUNG VÀ HAI ĐỊNH HƯỚNG TỰ CHỌN\n\n[Phần chung] Trí tuệ nhân tạo (AI), Mạng máy tính & Internet, Đạo đức số, HTML & CSS.\n[Định hướng KHMT] Học máy (Machine Learning), Khoa học dữ liệu, Mô phỏng và phân tích dữ liệu.\n[Định hướng Ứng dụng] Quản trị CSDL, Bảo trì thiết bị số, Thiết kế trang web đa phương tiện.',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    matrix: [
      { topic: 'Trí tuệ nhân tạo & Mạng máy tính', type: 'mcq', targets: [2, 2, 0, 0], points: 1 },
      { topic: 'HTML & CSS cơ bản', type: 'truefalse', targets: [0, 1, 1, 0], points: 1 },
      { topic: 'Khoa học dữ liệu & Học máy', type: 'mcq', targets: [1, 1, 0, 0], points: 1, choiceGroup: 'KHMT' },
      { topic: 'Mô phỏng & Thuật toán KHMT', type: 'truefalse', targets: [0, 0, 1, 1], points: 1, choiceGroup: 'KHMT' },
      { topic: 'Thiết kế Web & Đa phương tiện', type: 'mcq', targets: [1, 1, 0, 0], points: 1, choiceGroup: 'Ứng dụng' },
      { topic: 'Quản trị hệ thống & CSDL ứng dụng', type: 'truefalse', targets: [0, 0, 1, 1], points: 1, choiceGroup: 'Ứng dụng' },
    ],
    questions: [
      mcq('Thiết bị nào hoạt động ở tầng mạng để định tuyến các gói tin giữa những mạng LAN khác nhau trên Internet?', ['Hub', 'Repeater', 'Router', 'Access Point', 'Patch Panel'], 2, 'Trí tuệ nhân tạo & Mạng máy tính', 0, 1, 'Router (bộ định tuyến) đọc địa chỉ IP đích và chuyển tiếp gói tin giữa các mạng khác nhau. (Câu 5 lựa chọn A–E).'),
      mcq('Giao thức nào đảm nhiệm việc truyền tải trang web có mã hóa bảo mật giữa trình duyệt và máy chủ?', ['FTP', 'SMTP', 'TELNET', 'HTTPS', 'ICMP'], 3, 'Trí tuệ nhân tạo & Mạng máy tính', 0, 1, 'HTTPS (HTTP over TLS/SSL) mã hóa dữ liệu truyền tải trên web. (Câu 5 lựa chọn A–E).'),
      mcq('Trong ứng dụng Trí tuệ nhân tạo, hệ thống nhận dạng giọng nói chuyển lời nói thành văn bản thuộc lĩnh vực nào?', ['Xử lý ngôn ngữ tự nhiên và nhận dạng tiếng nói', 'Chỉ là lưu trữ tệp âm thanh tĩnh', 'Bộ định tuyến mạng cục bộ', 'Định dạng bảng tính thủ công'], 0, 'Trí tuệ nhân tạo & Mạng máy tính', 1, 1, 'Nhận dạng tiếng nói (ASR) kết hợp xử lý ngôn ngữ tự nhiên là nhánh tiêu biểu của AI.'),
      mcq('Hành vi nào sau đây thể hiện ứng xử nhân văn và tuân thủ pháp luật trong không gian mạng?', ['Chia sẻ tin đồn chưa kiểm chứng để tăng tương tác', 'Trích dẫn rõ nguồn tác giả khi sử dụng học liệu mở', 'Đăng ảnh riêng tư của bạn học khi chưa được đồng ý', 'Tạo tài khoản giả mạo để bình luận công kích'], 1, 'Trí tuệ nhân tạo & Mạng máy tính', 1, 1, 'Tôn trọng bản quyền và ghi rõ nguồn trích dẫn là chuẩn mực đạo đức số.'),
      tf('Cho đoạn mã HTML tạo bảng điểm: `<table border="1"><thead><tr><th>Họ tên</th><th>Điểm</th></tr></thead><tbody><tr><td>An</td><td>9</td></tr></tbody></table>`. Xét các nhận định sau:', [
        'a) Thẻ `<thead>` dùng để nhóm hàng tiêu đề của bảng.',
        'b) Thẻ `<th>` mặc định hiển thị chữ in đậm và căn giữa ô tiêu đề.',
        'c) Bảng trên có tổng cộng 3 cột dữ liệu.',
        'd) Có thể dùng thuộc tính CSS `border-collapse: collapse;` để gộp đường viền bảng gọn gàng hơn.',
      ], [true, true, false, true], 'HTML & CSS cơ bản', 1, 1, 'Bảng chỉ có 2 cột (Họ tên, Điểm) nên ý c) Sai; a), b), d) đều Đúng.'),
      tf('Xét một tệp CSS có quy tắc: `.card > h3 { color: #0f4c81; } #hero .card { padding: 16px; }`. Xét các phát biểu sau:', [
        'a) Bộ chọn `.card > h3` chỉ áp dụng cho thẻ `<h3>` là con trực tiếp của phần tử có lớp `card`.',
        'b) Bộ chọn `#hero` nhắm tới phần tử có thuộc tính `id="hero"`.',
        'c) Trong CSS, độ ưu tiên của bộ chọn lớp (`.card`) cao hơn bộ chọn định danh (`#hero`).',
        'd) Thuộc tính `padding: 16px;` tạo khoảng đệm bên trong đường viền phần tử.',
      ], [true, true, false, true], 'HTML & CSS cơ bản', 2, 1, 'ID selector `#hero` luôn có độ ưu tiên cao hơn class selector `.card`, nên c) Sai.'),
      mcq('[Nhánh KHMT] Trong học máy có giám sát (Supervised Learning), bài toán dự đoán điểm thi (giá trị số thực liên tục) thuộc loại nào?', ['Phân cụm (Clustering)', 'Hồi quy (Regression)', 'Giảm chiều dữ liệu', 'Luật kết hợp', 'Khai phá đồ thị không nhãn'], 1, 'Khoa học dữ liệu & Học máy', 0, 1, 'Dự đoán biến liên tục là bài toán Hồi quy (Regression).', { choiceGroup: 'KHMT' }),
      mcq('[Nhánh KHMT] Khi đánh giá mô hình phân loại mất cân bằng lớp (ví dụ phát hiện thư rác), vì sao không nên chỉ nhìn vào độ chính xác tổng thể (Accuracy)?', ['Vì Accuracy luôn bằng 0', 'Vì mô hình đoán tất cả là lớp đa số vẫn đạt Accuracy cao nhưng bỏ sót lớp thiểu số', 'Vì Accuracy không dùng được cho dữ liệu nhị phân', 'Vì Accuracy yêu cầu GPU chuyên dụng'], 1, 'Khoa học dữ liệu & Học máy', 1, 1, 'Khi lớp thiểu số chiếm tỉ lệ nhỏ, cần xem thêm Precision, Recall và F1-score.', { choiceGroup: 'KHMT' }),
      tf('[Nhánh KHMT] Một nhóm học sinh dùng mô phỏng Monte Carlo để ước lượng số $\\pi$ bằng cách gieo ngẫu nhiên $N$ điểm vào hình vuông cạnh $2$ ngoại tiếp đường tròn bán kính $1$. Xét các nhận định sau:', [
        'a) Tỉ số diện tích hình tròn trên hình vuông bằng $\\frac{\\pi}{4}$.',
        'b) Nếu có $k$ điểm rơi vào hình tròn thì ước lượng $\\pi \\approx \\frac{4k}{N}$.',
        'c) Khi $N$ càng lớn, sai số ước lượng có xu hướng giảm dần.',
        'd) Chỉ cần $N = 5$ điểm là luôn cho kết quả chính xác tới 4 chữ số thập phân.',
      ], [true, true, true, false], 'Mô phỏng & Thuật toán KHMT', 2, 1, 'Phương pháp Monte Carlo hội tụ chậm $O(1/\\sqrt{N})$, $N=5$ không thể chính xác 4 chữ số thập phân.', { choiceGroup: 'KHMT' }),
      tf('[Nhánh KHMT] Trong phân tích dữ liệu lớn, quy trình tiền xử lý dữ liệu trước khi huấn luyện mô hình cần đảm bảo:', [
        'a) Xử lý giá trị khuyết thiếu (missing values) và loại bỏ bản ghi trùng lặp bất thường.',
        'b) Tách riêng tập huấn luyện (train) và tập kiểm thử (test) trước khi chuẩn hóa thống kê để tránh rò rỉ dữ liệu.',
        'c) Trộn nhãn của tập test vào tập train để tăng độ chính xác đánh giá khách quan.',
        'd) Kiểm tra phân bố dữ liệu để phát hiện ngoại lai (outliers).',
      ], [true, true, false, true], 'Mô phỏng & Thuật toán KHMT', 3, 1, 'Trộn dữ liệu test vào train gây rò rỉ dữ liệu (data leakage), làm sai lệch đánh giá nên c) Sai.', { choiceGroup: 'KHMT' }),
      mcq('[Nhánh Ứng dụng] Để tạo liên kết mở sang tab mới an toàn trong trang web giới thiệu trường học, thuộc tính nào nên kết hợp cùng `target="_blank"`?', ['rel="noopener noreferrer"', 'type="module"', 'controls="true"', 'alt="blank"', 'method="post"'], 0, 'Thiết kế Web & Đa phương tiện', 0, 1, '`rel="noopener noreferrer"` giúp ngăn cửa sổ mới truy cập `window.opener`.', { choiceGroup: 'Ứng dụng' }),
      mcq('[Nhánh Ứng dụng] Khi nhúng ảnh minh họa vào bài viết trên website, việc điền thuộc tính `alt` đầy đủ mang lại lợi ích trực tiếp nào?', ['Tăng dung lượng ảnh gốc lên gấp đôi', 'Hỗ trợ trình đọc màn hình cho người khiếm thị và hiển thị mô tả khi ảnh lỗi tải', 'Tự động chuyển ảnh sang định dạng PDF', 'Tắt toàn bộ CSS của trang web'], 1, 'Thiết kế Web & Đa phương tiện', 1, 1, 'Thuộc tính `alt` là tiêu chuẩn trợ năng (accessibility) và SEO quan trọng.', { choiceGroup: 'Ứng dụng' }),
      tf('[Nhánh Ứng dụng] Khi thiết kế một trang web tin tức bằng công cụ tạo web trực quan hoặc HTML/CSS, xét các nhận định sau:', [
        'a) Bố cục đáp ứng (Responsive Web Design) giúp trang web hiển thị rõ ràng trên cả màn hình máy tính và điện thoại.',
        'b) Thanh điều hướng (navigation bar) nên đặt nhất quán ở đầu trang và có nhãn ngắn gọn.',
        'c) Nên dùng ảnh dung lượng 20 MB chưa nén làm ảnh thu nhỏ để trang tải nhanh hơn.',
        'd) Độ tương phản màu chữ và nền đạt chuẩn WCAG giúp người đọc đỡ mỏi mắt.',
      ], [true, true, false, true], 'Quản trị hệ thống & CSDL ứng dụng', 2, 1, 'Ảnh 20 MB chưa nén làm chậm tốc độ tải trang nghiêm trọng nên c) Sai.', { choiceGroup: 'Ứng dụng' }),
      tf('[Nhánh Ứng dụng] Trong quản trị sao lưu dữ liệu cho phòng máy thực hành của trường THPT:', [
        'a) Áp dụng nguyên tắc sao lưu 3–2–1 giúp giảm rủi ro mất dữ liệu khi hỏng ổ cứng.',
        'b) Cần kiểm thử khôi phục định kỳ để bảo đảm bản sao lưu không bị hỏng.',
        'c) Đặt mật khẩu tài khoản quản trị là `123456` để mọi học sinh đều có thể tự đăng nhập sửa hệ thống.',
        'd) Ghi nhật ký các lần bảo trì thiết bị giúp theo dõi tuổi thọ phần cứng hiệu quả.',
      ], [true, true, false, true], 'Quản trị hệ thống & CSDL ứng dụng', 3, 1, 'Mật khẩu yếu và chia sẻ quyền quản trị gây mất an toàn hệ thống nghiêm trọng nên c) Sai.', { choiceGroup: 'Ứng dụng' }),
    ],
  },
  {
    id: 'ws-tieng-anh-12-bgd2025',
    subject: 'Tiếng Anh',
    grade: '12',
    minutes: 50,
    title: 'Đề minh họa BGD 2025 — Tiếng Anh 12 (Đọc điền, Sắp xếp, Đọc hiểu)',
    shortTitle: 'Tiếng Anh 12 · Cấu trúc BGD 2025',
    desc: '10 câu chuẩn cấu trúc mới: Đọc điền thông báo, Sắp xếp hội thoại/đoạn văn, Đọc hiểu (10,0 điểm)',
    badge: 'BGD 2025',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Read the announcements, dialogues, and passage carefully. Choose the letter A, B, C, or D to indicate the best answer to each of the following questions.',
    fullExam: false,
    doc: {
      name: 'Reading & Cloze Materials — English 12 (BGD 2025 Format)',
      text: 'PART 1 — ANNOUNCEMENT (Questions 1–3)\nGREEN CAMPUS DAY 2026\nOur school is delighted to invite all students to join Green Campus Day this Saturday. Participants will take part (1) _____ planting native trees and sorting recyclable waste. All volunteers are requested to bring reusable water bottles so that we can cut down on single-use plastic. Together, we can build an (2) _____ learning environment. Remember (3) _____ at the main gate by 7:30 a.m.\n\nPART 2 — PASSAGE ON DIGITAL LITERACY (Questions 6–10)\nIn an era where artificial intelligence generates articles and images within seconds, digital literacy has become an essential life skill for high school students. Rather than passively accepting every headline on social media, digitally literate learners verify sources, compare perspectives, and question emotional language. Schools across Vietnam are integrating media-verification workshops into regular lessons so students can evaluate online information critically while maintaining respectful communication.',
    },
    quote: {
      text: 'In an era where artificial intelligence generates articles and images within seconds, digital literacy has become an essential life skill for high school students. Rather than passively accepting every headline on social media, digitally literate learners verify sources, compare perspectives, and question emotional language.',
      chosen: 'ws-eng-quote-1',
      versions: [],
    },
    data: [],
    matrix: [
      { topic: 'Đọc điền thông báo (Cloze)', type: 'mcq', targets: [2, 1, 0, 0], points: 1 },
      { topic: 'Sắp xếp hội thoại & đoạn văn', type: 'mcq', targets: [0, 1, 1, 0], points: 1 },
      { topic: 'Đọc hiểu (Reading Comprehension)', type: 'mcq', targets: [1, 2, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Read the announcement "GREEN CAMPUS DAY 2026" and choose the best word for blank (1): "Participants will take part (1) _____ planting native trees..."', ['in', 'on', 'at', 'for'], 0, 'Đọc điền thông báo (Cloze)', 0, 1, 'Cụm động từ cố định "take part in + V-ing" (tham gia vào).'),
      mcq('Choose the best word for blank (2): "Together, we can build an (2) _____ learning environment."', ['eco-friendly', 'ecology', 'ecologist', 'ecologically'], 0, 'Đọc điền thông báo (Cloze)', 0, 1, 'Trước danh từ "learning environment" cần tính từ "eco-friendly" (thân thiện với môi trường).'),
      mcq('Choose the correct verb form for blank (3): "Remember (3) _____ at the main gate by 7:30 a.m."', ['gathering', 'to gather', 'gather', 'gathered'], 1, 'Đọc điền thông báo (Cloze)', 1, 1, '"Remember + to V" diễn tả việc cần nhớ phải làm trong tương lai.'),
      mcq('Mark the letter A, B, C, or D to indicate the best arrangement of utterances to make a meaningful exchange:\na. Nam: Thanks! I practiced speaking every evening for two weeks.\nb. Linh: Congratulations on winning first prize in the English speaking contest!\nc. Linh: Your hard work really paid off.', ['b - a - c', 'a - b - c', 'c - b - a', 'b - c - a'], 0, 'Sắp xếp hội thoại & đoạn văn', 1, 1, 'Trình tự tự nhiên: Linh chúc mừng (b) → Nam cảm ơn và chia sẻ cách luyện (a) → Linh khen sự nỗ lực (c).'),
      mcq('Choose the best arrangement of sentences to make a coherent paragraph about lifelong learning:\na. Secondly, continuous learning helps workers adapt smoothly to rapid technological shifts.\nb. In today\'s fast-changing world, lifelong learning is no longer optional.\nc. First of all, it broadens personal horizons and keeps the mind active.\nd. Therefore, developing daily study habits brings lasting benefits at every stage of life.', ['b - c - a - d', 'c - b - a - d', 'b - a - c - d', 'd - b - c - a'], 0, 'Sắp xếp hội thoại & đoạn văn', 2, 1, 'Câu chủ đề (b) → Luận điểm 1 "First of all" (c) → Luận điểm 2 "Secondly" (a) → Kết luận "Therefore" (d).'),
      mcq('According to the passage on Digital Literacy, what is the main idea of the text?', ['Social media should be banned in all schools.', 'Digital literacy helps students critically evaluate online information in the AI era.', 'Artificial intelligence replaces teachers in high schools.', 'Students no longer need to read printed books.'], 1, 'Đọc hiểu (Reading Comprehension)', 0, 1, 'Đoạn văn nhấn mạnh vai trò của năng lực số trong việc kiểm chứng và đánh giá thông tin thời đại AI.'),
      mcq('The word "verify" in the passage is closest in meaning to _____.', ['ignore', 'check the accuracy of', 'publish quickly', 'delete permanently'], 1, 'Đọc hiểu (Reading Comprehension)', 1, 1, '"verify sources" nghĩa là kiểm chứng độ chính xác của nguồn tin.'),
      mcq('Which of the following is NOT mentioned as a habit of digitally literate learners?', ['Verifying sources', 'Comparing perspectives', 'Questioning emotional language', 'Creating viral advertisements'], 3, 'Đọc hiểu (Reading Comprehension)', 1, 1, 'Bài đọc nêu 3 thói quen đầu, không đề cập đến việc tạo quảng cáo lan truyền.'),
      mcq('Why are schools integrating media-verification workshops into regular lessons?', ['To help students evaluate online information critically and communicate respectfully', 'To reduce the number of subjects in Grade 12', 'To encourage students to accept every social media headline', 'To train students to avoid using the Internet completely'], 0, 'Đọc hiểu (Reading Comprehension)', 2, 1, 'Câu cuối đoạn văn nêu rõ mục đích: đánh giá thông tin có phê phán và giao tiếp tôn trọng.'),
      mcq('What can be inferred from the passage about headlines written with overly emotional language?', ['They are always written by qualified scientists.', 'They deserve closer scrutiny because they may mislead readers.', 'They are impossible to verify online.', 'They are preferred in academic workshops.'], 1, 'Đọc hiểu (Reading Comprehension)', 3, 1, 'Việc người có năng lực số đặt câu hỏi với ngôn ngữ kích động cho thấy các tiêu đề này dễ gây dẫn dắt, cần kiểm chứng kỹ.'),
    ],
  },
  {
    id: 'ws-vat-li-12-nhiet-dientu',
    subject: 'Vật lí',
    grade: '12',
    minutes: 50,
    title: 'Đề kiểm tra Vật lí 12 — Nhiệt học & Điện từ (kèm bảng số liệu thí nghiệm)',
    shortTitle: 'Vật lí 12 · Nhiệt học & Điện từ',
    desc: 'TNKQ · Đúng/Sai từ bảng thí nghiệm chuẩn <thead>/<caption> · Trả lời ngắn (10,0 điểm)',
    badge: 'Có bảng TN',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Đề gồm 3 phần: TNKQ, Đúng/Sai dựa trên bảng số liệu thí nghiệm đo nhiệt dung riêng, và Trả lời ngắn. Lấy $R = 8{,}31\\text{ J/(mol}\\cdot\\text{K)}$.',
    fullExam: false,
    doc: {
      name: 'Tư liệu thí nghiệm Vật lí 12 · Nhiệt học & Cảm ứng điện từ',
      text: 'VẬT LÍ 12 — NHIỆT HỌC VÀ ĐIỆN TỪ\n\n[Thí nghiệm 1] Đo nhiệt dung riêng của nước bằng nhiệt lượng kế điện: $Q = P \\cdot t = m c \\Delta T$.\n[Chuyên đề 2] Phương trình trạng thái khí lí tưởng: $\\frac{pV}{T} = \\text{const}$, $pV = nRT$.\n[Chuyên đề 3] Từ thông $\\Phi = N B S \\cos\\alpha$ và định luật Faraday $e_c = -\\frac{\\Delta \\Phi}{\\Delta t}$.',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    tableHtml: renderWorkshopTableHTML(PHYSICS_EXP_TABLE),
    matrix: [
      { topic: 'Vật lí nhiệt & Khí lí tưởng', type: 'mcq', targets: [2, 2, 0, 0], points: 1 },
      { topic: 'Từ trường & Cảm ứng điện từ', type: 'mcq', targets: [1, 1, 0, 0], points: 1 },
      { topic: 'Thí nghiệm nhiệt dung riêng', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Cảm ứng điện từ (Đúng/Sai)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Tính toán Nhiệt – Điện từ', type: 'short', targets: [0, 0, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Theo định luật I nhiệt động lực học $\\Delta U = A + Q$, quy ước $Q > 0$ có ý nghĩa gì?', ['Hệ truyền nhiệt lượng ra môi trường ngoài', 'Hệ nhận nhiệt lượng từ môi trường ngoài', 'Hệ thực hiện công ra ngoài', 'Nội năng của hệ không đổi'], 1, 'Vật lí nhiệt & Khí lí tưởng', 0, 1, 'Quy ước chuẩn SGK Vật lí 12: $Q > 0$ là hệ nhận nhiệt lượng, $A > 0$ là hệ nhận công.'),
      mcq('Trong hệ SI, đơn vị của nhiệt dung riêng $c$ là:', ['$\\text{J/kg}$', '$\\text{J/(kg}\\cdot\\text{K)}$', '$\\text{J/K}$', '$\\text{W/K}$'], 1, 'Vật lí nhiệt & Khí lí tưởng', 0, 1, 'Từ $Q = m c \\Delta T \\Rightarrow c = \\frac{Q}{m\\Delta T}$ có đơn vị $\\text{J/(kg}\\cdot\\text{K)}$.'),
      mcq('Một lượng khí lí tưởng xác định biến đổi đẳng nhiệt. Khi thể tích giảm đi một nửa thì áp suất của khối khí:', ['Giảm đi một nửa', 'Tăng gấp đôi', 'Không đổi', 'Tăng gấp bốn'], 1, 'Vật lí nhiệt & Khí lí tưởng', 1, 1, 'Định luật Boyle: $pV = \\text{const}$, thể tích giảm $2$ lần nên áp suất tăng $2$ lần.'),
      mcq('Nhiệt độ $27^\\circ\\text{C}$ tương ứng với bao nhiêu độ trên thang nhiệt độ tuyệt đối Kelvin?', ['$246\\text{ K}$', '$273\\text{ K}$', '$300\\text{ K}$', '$310\\text{ K}$'], 2, 'Vật lí nhiệt & Khí lí tưởng', 1, 1, '$T(\\text{K}) = t(^\\circ\\text{C}) + 273 = 27 + 273 = 300\\text{ K}$.'),
      mcq('Độ lớn lực từ tác dụng lên đoạn dây dẫn thẳng dài $l$ mang dòng điện $I$ đặt vuông góc với cảm ứng từ $\\vec{B}$ là:', ['$F = BIl$', '$F = \\frac{BI}{l}$', '$F = BIl\\cos 90^\\circ$', '$F = \\frac{B}{Il}$'], 0, 'Từ trường & Cảm ứng điện từ', 0, 1, 'Khi $\\alpha = 90^\\circ$, $\\sin 90^\\circ = 1$ nên $F = BIl$.'),
      mcq('Từ thông qua khung dây kín phẳng diện tích $S$ gồm $N$ vòng đặt trong từ trường đều $B$ đạt cực đại khi góc giữa pháp tuyến $\\vec{n}$ và $\\vec{B}$ bằng:', ['$90^\\circ$', '$60^\\circ$', '$45^\\circ$', '$0^\\circ$'], 3, 'Từ trường & Cảm ứng điện từ', 1, 1, '$\\Phi = NBS\\cos\\alpha$ đạt cực đại khi $\\cos\\alpha = 1 \\Leftrightarrow \\alpha = 0^\\circ$.'),
      tf('Dựa vào bảng số liệu thí nghiệm đo nhiệt dung riêng của nước ($m = 0{,}20\\text{ kg}$, công suất $P = 120\\text{ W}$) dưới đây, xét tính đúng/sai của các nhận định:', [
        'a) Sau $240\\text{ s}$, nhiệt lượng dây điện trở tỏa ra là $28\\,800\\text{ J}$.',
        'b) Độ tăng nhiệt độ của nước tỉ lệ gần như bậc nhất với thời gian đun $t$.',
        'c) Từ lần đo thứ 5, giá trị nhiệt dung riêng thực nghiệm $c = \\frac{Q}{m\\Delta T} \\approx 4\\,211\\text{ J/(kg}\\cdot\\text{K)}$.',
        'd) Nếu có hao phí nhiệt ra môi trường ngoài thì giá trị $c$ tính theo $P\\cdot t / (m\\Delta T)$ sẽ nhỏ hơn giá trị thực của nước.',
      ], [true, true, true, false], 'Thí nghiệm nhiệt dung riêng', 2, 1, 'a,b,c) Đúng ($28800/(0,2\\times 34,2)\\approx 4210,5$). d) Sai: có hao phí thì $\\Delta T$ nhỏ hơn lí tưởng nên mẫu số nhỏ hơn, làm $c$ đo được LỚN hơn giá trị thực.', {
        tables: [deepClone(PHYSICS_EXP_TABLE)],
        tableHtml: renderWorkshopTableHTML(PHYSICS_EXP_TABLE),
      }),
      tf('Một khung dây dẫn phẳng gồm $N = 100$ vòng, diện tích mỗi vòng $S = 20\\text{ cm}^2$, đặt vuông góc với cảm ứng từ $\\vec{B}$. Trong thời gian $\\Delta t = 0{,}2\\text{ s}$, cảm ứng từ tăng đều từ $0{,}1\\text{ T}$ lên $0{,}5\\text{ T}$. Xét các khẳng định:', [
        'a) Diện tích mỗi vòng dây đổi sang đơn vị SI là $2 \\times 10^{-3}\\text{ m}^2$.',
        'b) Độ biến thiên từ thông qua khung dây là $\\Delta \\Phi = 0{,}08\\text{ Wb}$.',
        'c) Độ lớn suất điện động cảm ứng xuất hiện trong khung dây bằng $0{,}4\\text{ V}$.',
        'd) Nếu cảm ứng từ giữ không đổi ở mức $0{,}5\\text{ T}$ thì dòng điện cảm ứng trong khung đạt cực đại.',
      ], [true, true, true, false], 'Cảm ứng điện từ (Đúng/Sai)', 2, 1, 'a,b,c) $\\Delta\\Phi = 100\\cdot 2\\cdot 10^{-3}\\cdot (0{,}5-0{,}1) = 0{,}08\\text{ Wb}$, $|e_c|=0{,}08/0{,}2=0{,}4\\text{ V}$. d) Sai vì $\\Delta\\Phi = 0 \\Rightarrow e_c = 0$.'),
      shortQ('Một lượng khí lí tưởng ở áp suất $2\\text{ atm}$ và thể tích $6\\text{ lít}$ được nén đẳng nhiệt xuống còn $3\\text{ lít}$. Tính áp suất mới của khối khí theo đơn vị $\\text{atm}$.', '4', 'Tính toán Nhiệt – Điện từ', 2, 1, '$p_2 = \\frac{p_1 V_1}{V_2} = \\frac{2 \\cdot 6}{3} = 4\\text{ atm}$.'),
      shortQ('Một khung dây dẫn có điện trở $R = 2\\,\\Omega$ chịu suất điện động cảm ứng $e_c = 0{,}5\\text{ V}$ trong khoảng thời gian $\\Delta t = 4\\text{ s}$. Tính cường độ dòng điện cảm ứng chạy trong khung (đơn vị A).', '0,25', 'Tính toán Nhiệt – Điện từ', 3, 1, '$I_c = \\frac{|e_c|}{R} = \\frac{0{,}5}{2} = 0{,}25\\text{ A}$.'),
    ],
  },
  {
    id: 'ws-hoa-hoc-12-este-pin',
    subject: 'Hóa học',
    grade: '12',
    minutes: 50,
    title: 'Đề kiểm tra Hóa học 12 — Este, Lipit & Pin điện hóa (KaTeX chuẩn)',
    shortTitle: 'Hóa học 12 · Este, Lipit & Pin điện hóa',
    desc: 'Công thức KaTeX sạch chuẩn · TNKQ, Đúng/Sai và Trả lời ngắn tính $E^\\circ_{\\text{pin}}$ (10,0 điểm)',
    badge: 'KaTeX sạch',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Cho nguyên tử khối: $\\text{H}=1, \\text{C}=12, \\text{O}=16, \\text{Na}=23, \\text{Cu}=64, \\text{Zn}=65$. Làm đủ 3 phần: TNKQ, Đúng/Sai và Trả lời ngắn.',
    fullExam: false,
    doc: {
      name: 'Chuyên đề Hóa học 12 · Este – Lipit & Pin điện hóa',
      text: 'HÓA HỌC 12 — ESTE, LIPIT VÀ PIN ĐIỆN HÓA\n\n[Phần 1] Phản ứng xà phòng hóa este: $\\text{RCOOR}\' + \\text{NaOH} \\xrightarrow{t^\\circ} \\text{RCOONa} + \\text{R}\'\\text{OH}$.\n[Phần 2] Sức điện động chuẩn của pin Galvani: $E^\\circ_{\\text{pin}} = E^\\circ_{\\text{cathode}} - E^\\circ_{\\text{anode}}$ với $E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}} = -0{,}76\\text{ V}$, $E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0{,}34\\text{ V}$.',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    matrix: [
      { topic: 'Este & Lipit', type: 'mcq', targets: [2, 1, 0, 0], points: 1 },
      { topic: 'Pin điện hóa & Thế điện cực', type: 'mcq', targets: [1, 2, 0, 0], points: 1 },
      { topic: 'Thí nghiệm xà phòng hóa (Đ/S)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Pin Galvani Zn–Cu (Đ/S)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Tính toán Este & Pin điện hóa', type: 'short', targets: [0, 0, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Công thức cấu tạo thu gọn của ethyl acetate là:', ['$\\text{HCOOCH}_3$', '$\\text{CH}_3\\text{COOCH}_3$', '$\\text{CH}_3\\text{COOC}_2\\text{H}_5$', '$\\text{C}_2\\text{H}_5\\text{COOCH}_3$'], 2, 'Este & Lipit', 0, 1, 'Ethyl acetate tạo từ acetic acid ($\\text{CH}_3\\text{COOH}$) và ethanol ($\\text{C}_2\\text{H}_5\\text{OH}$).'),
      mcq('Thủy phân hoàn toàn tristearin $(\\text{C}_{17}\\text{H}_{35}\\text{COO})_3\\text{C}_3\\text{H}_5$ trong dung dịch $\\text{NaOH}$ dư đun nóng thu được glycerol và muối nào?', ['$\\text{C}_{17}\\text{H}_{35}\\text{COONa}$', '$\\text{C}_{15}\\text{H}_{31}\\text{COONa}$', '$\\text{C}_{17}\\text{H}_{33}\\text{COONa}$', '$\\text{CH}_3\\text{COONa}$'], 0, 'Este & Lipit', 0, 1, 'Tristearin tạo sodium stearate ($\\text{C}_{17}\\text{H}_{35}\\text{COONa}$) và glycerol.'),
      mcq('Este nào sau đây có mùi thơm đặc trưng của chuối chín?', ['Isoamyl acetate', 'Methyl formate', 'Vinyl acetate', 'Phenyl acetate'], 0, 'Este & Lipit', 1, 1, 'Isoamyl acetate ($\\text{CH}_3\\text{COOCH}_2\\text{CH}_2\\text{CH}(\\text{CH}_3)_2$) có mùi chuối chín.'),
      mcq('Trong pin điện hóa $\\text{Zn}-\\text{Cu}$ hoạt động bình thường, quá trình oxi hóa xảy ra ở điện cực nào?', ['Ở cathode ($\\text{Cu}$)', 'Ở anode ($\\text{Zn}$)', 'Ở cầu muối $\\text{KCl}$', 'Không xảy ra quá trình oxi hóa'], 1, 'Pin điện hóa & Thế điện cực', 0, 1, 'Ở anode xảy ra sự oxi hóa: $\\text{Zn} \\rightarrow \\text{Zn}^{2+} + 2e^-$.'),
      mcq('Cho $E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}} = -0{,}76\\text{ V}$ và $E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0{,}34\\text{ V}$. Sức điện động chuẩn $E^\\circ_{\\text{pin}}$ của pin $\\text{Zn}-\\text{Cu}$ bằng:', ['$0{,}42\\text{ V}$', '$1{,}10\\text{ V}$', '$-1{,}10\\text{ V}$', '$0{,}76\\text{ V}$'], 1, 'Pin điện hóa & Thế điện cực', 1, 1, '$E^\\circ_{\\text{pin}} = E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} - E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}} = 0{,}34 - (-0{,}76) = 1{,}10\\text{ V}$.'),
      mcq('Chiều di chuyển của dòng electron ở mạch ngoài trong pin Galvani $\\text{Zn}-\\text{Cu}$ là:', ['Từ cực đồng sang cực kẽm', 'Từ cực kẽm sang cực đồng', 'Đi qua cầu muối từ dung dịch này sang dung dịch kia', 'Đổi chiều liên tục theo chu kì'], 1, 'Pin điện hóa & Thế điện cực', 1, 1, 'Electron đi từ anode ($\\text{Zn}$, cực âm) qua dây dẫn ngoài tới cathode ($\\text{Cu}$, cực dương).'),
      tf('Thực hiện thí nghiệm đun nóng $4{,}4\\text{ g}$ ethyl acetate ($\\text{CH}_3\\text{COOC}_2\\text{H}_5$, $M = 88$) với $100\\text{ mL}$ dung dịch $\\text{NaOH } 1\\text{ M}$. Xét các phát biểu sau:', [
        'a) Số mol ethyl acetate ban đầu là $0{,}05\\text{ mol}$.',
        'b) Phản ứng xảy ra một chiều và được gọi là phản ứng xà phòng hóa.',
        'c) Sau phản ứng hoàn toàn, lượng $\\text{NaOH}$ còn dư là $0{,}05\\text{ mol}$.',
        'd) Sản phẩm hữu cơ sau phản ứng không tan trong nước nên tách thành hai lớp rõ rệt.',
      ], [true, true, true, false], 'Thí nghiệm xà phòng hóa (Đ/S)', 2, 1, 'Sau xà phòng hóa hoàn toàn, $\\text{CH}_3\\text{COONa}$ và $\\text{C}_2\\text{H}_5\\text{OH}$ đều tan tốt trong nước tạo dung dịch đồng nhất nên d) Sai.'),
      tf('Xét pin Galvani tạo bởi hai cặp oxi hóa – khử chuẩn $\\text{Fe}^{2+}/\\text{Fe}$ ($E^\\circ = -0{,}44\\text{ V}$) và $\\text{Ag}^+/\\text{Ag}$ ($E^\\circ = +0{,}80\\text{ V}$):', [
        'a) Điện cực $\\text{Fe}$ đóng vai trò anode (cực âm).',
        'b) Tại cathode xảy ra quá trình khử $\\text{Ag}^+ + 1e^- \\rightarrow \\text{Ag}$.',
        'c) Sức điện động chuẩn của pin là $E^\\circ_{\\text{pin}} = 1{,}24\\text{ V}$.',
        'd) Trong quá trình pin hoạt động, khối lượng thanh $\\text{Fe}$ tăng dần.',
      ], [true, true, true, false], 'Pin Galvani Zn–Cu (Đ/S)', 2, 1, 'Thanh $\\text{Fe}$ bị oxi hóa tan thành $\\text{Fe}^{2+}$ nên khối lượng thanh $\\text{Fe}$ giảm dần, ý d) Sai.'),
      shortQ('Đun nóng $8{,}8\\text{ g}$ ethyl acetate ($M = 88$) với dung dịch $\\text{NaOH}$ vừa đủ. Tính khối lượng muối $\\text{CH}_3\\text{COONa}$ ($M = 82$) thu được theo đơn vị gam.', '8,2', 'Tính toán Este & Pin điện hóa', 2, 1, '$n_{\\text{este}} = 8{,}8/88 = 0{,}1\\text{ mol} \\Rightarrow m_{\\text{muối}} = 0{,}1 \\times 82 = 8{,}2\\text{ g}$.'),
      shortQ('Tính sức điện động chuẩn $E^\\circ_{\\text{pin}}$ (đơn vị V) của pin $\\text{Mg}-\\text{Cu}$ biết $E^\\circ_{\\text{Mg}^{2+}/\\text{Mg}} = -2{,}36\\text{ V}$ và $E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0{,}34\\text{ V}$.', '2,7', 'Tính toán Este & Pin điện hóa', 3, 1, '$E^\\circ_{\\text{pin}} = 0{,}34 - (-2{,}36) = 2{,}70\\text{ V}$.'),
    ],
  },
  {
    id: 'ws-ngu-van-12-doc-nl',
    subject: 'Ngữ văn',
    grade: '12',
    minutes: 120,
    title: 'Đề kiểm tra Ngữ văn 12 — Đọc hiểu & Nghị luận (kèm barem chấm chi tiết)',
    shortTitle: 'Ngữ văn 12 · Đọc hiểu & Nghị luận',
    desc: 'Ngữ liệu mới · 4 câu Đọc hiểu (4,0đ) + Nghị luận xã hội (2,0đ) + Nghị luận văn học (4,0đ)',
    badge: 'Barem chi tiết',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Thí sinh làm đủ hai phần: Phần I. Đọc hiểu (4,0 điểm) và Phần II. Viết (6,0 điểm). Trình bày rõ ràng, mạch lạc.',
    fullExam: true,
    doc: {
      name: 'Ngữ liệu Đọc hiểu & Nghị luận Ngữ văn 12 · Nhóm biên soạn Workshop',
      text: 'NGỮ LIỆU ĐỌC HIỂU (Tự biên soạn minh họa cho Workshop 2026)\n\n"Có những chuyến tàu rời ga trong sương sớm mà người đi không mang theo gì ngoài một cuốn sổ nhỏ và niềm tin vào những chân trời chưa đặt tên. Tuổi trẻ đôi khi giống như khoảng lặng trước bình minh: vừa chênh vênh trước những ngã rẽ, vừa rực sáng bởi khát vọng tự mình viết nên hành trình. Điều làm nên bản lĩnh của một con người không phải là chưa từng vấp ngã, mà là sau mỗi lần đối diện với giới hạn của bản thân, họ biết lắng nghe, sửa sai và bước tiếp bằng sự tỉnh táo lẫn lòng nhân ái."',
    },
    quote: {
      text: 'Có những chuyến tàu rời ga trong sương sớm mà người đi không mang theo gì ngoài một cuốn sổ nhỏ và niềm tin vào những chân trời chưa đặt tên. Tuổi trẻ đôi khi giống như khoảng lặng trước bình minh: vừa chênh vênh trước những ngã rẽ, vừa rực sáng bởi khát vọng tự mình viết nên hành trình. Điều làm nên bản lĩnh của một con người không phải là chưa từng vấp ngã, mà là sau mỗi lần đối diện với giới hạn của bản thân, họ biết lắng nghe, sửa sai và bước tiếp bằng sự tỉnh táo lẫn lòng nhân ái.',
      chosen: 'ws-van-quote-1',
      versions: [],
    },
    data: [],
    matrix: [
      { topic: 'Đọc hiểu văn bản', type: 'essay', targets: [1, 1, 1, 0], pointsByLevel: [0.5, 1.0, 1.5, null] },
      { topic: 'Đọc hiểu liên hệ thực tiễn', type: 'essay', targets: [0, 0, 1, 0], points: 1.0 },
      { topic: 'Nghị luận xã hội', type: 'essay', targets: [0, 0, 1, 0], points: 2.0 },
      { topic: 'Nghị luận văn học', type: 'essay', targets: [0, 0, 0, 1], points: 4.0 },
    ],
    questions: [
      essayQ('Đọc ngữ liệu trên và xác định phương thức biểu đạt chính được sử dụng trong đoạn trích.', 0.5, 'Đọc hiểu văn bản', 0, 'Phương thức biểu đạt chính: Nghị luận (kết hợp yếu tố biểu cảm).', [
        ['Nêu đúng phương thức biểu đạt chính là Nghị luận', 0.5],
      ]),
      essayQ('Chỉ ra và nêu tác dụng của biện pháp tu từ so sánh trong câu: "Tuổi trẻ đôi khi giống như khoảng lặng trước bình minh: vừa chênh vênh trước những ngã rẽ, vừa rực sáng bởi khát vọng tự mình viết nên hành trình."', 1.0, 'Đọc hiểu văn bản', 1, 'So sánh "tuổi trẻ" với "khoảng lặng trước bình minh". Tác dụng: tăng sức gợi hình, gợi cảm; làm nổi bật trạng thái vừa băn khoăn vừa tràn đầy hy vọng và khát vọng vươn lên của tuổi trẻ.', [
        ['Chỉ đúng biện pháp tu từ so sánh ("tuổi trẻ" với "khoảng lặng trước bình minh")', 0.25],
        ['Nêu được tác dụng nghệ thuật: diễn đạt sinh động, giàu hình ảnh, tăng sức biểu cảm', 0.25],
        ['Nêu được tác dụng nội dung: khắc họa nét đẹp đan xen giữa trăn trở và khát vọng của tuổi trẻ', 0.5],
      ]),
      essayQ('Theo tác giả, điều gì làm nên bản lĩnh của một con người? Anh/chị hiểu như thế nào về sự kết hợp giữa "sự tỉnh táo" và "lòng nhân ái" khi bước tiếp sau vấp ngã?', 1.5, 'Đọc hiểu văn bản', 2, 'Theo tác giả, bản lĩnh nằm ở việc biết lắng nghe, sửa sai và bước tiếp bằng sự tỉnh táo lẫn lòng nhân ái. "Sự tỉnh táo" giúp nhìn rõ nguyên nhân thất bại và giữ lý trí vững vàng; "lòng nhân ái" giúp không trở nên cay nghiệt, biết bao dung với mình và người khác.', [
        ['Trích dẫn/nêu đúng quan điểm của tác giả trong ngữ liệu', 0.5],
        ['Giải thích hợp lý ý nghĩa của "sự tỉnh táo"', 0.5],
        ['Giải thích hợp lý ý nghĩa của "lòng nhân ái" và mối liên kết giữa hai phẩm chất', 0.5],
      ]),
      essayQ('Anh/chị có đồng tình với quan điểm: bản lĩnh không phải là chưa từng vấp ngã mà là cách đứng dậy sau giới hạn của bản thân không? Vì sao? (Trình bày khoảng 5–7 dòng).', 1.0, 'Đọc hiểu liên hệ thực tiễn', 2, 'Học sinh nêu rõ quan điểm (đồng tình/đồng tình một phần) và lý giải thuyết phục, có liên hệ thực tế học tập/cuộc sống của người trẻ.', [
        ['Nêu rõ lập trường cá nhân', 0.25],
        ['Lập luận chặt chẽ, sâu sắc, không sáo rỗng, đúng dung lượng', 0.75],
      ]),
      essayQ('Viết một đoạn văn nghị luận (khoảng 200 chữ) trình bày suy nghĩ của anh/chị về ý nghĩa của việc "dám đối diện với giới hạn của bản thân" đối với học sinh cuối cấp hiện nay.', 2.0, 'Nghị luận xã hội', 2, 'Đảm bảo cấu trúc đoạn văn nghị luận 200 chữ; giải thích khái niệm, phân tích ý nghĩa (nhận diện điểm yếu, rèn nghị lực, mở rộng năng lực), bàn luận mở rộng và liên hệ bản thân.', [
        ['Đảm bảo hình thức đoạn văn, dung lượng khoảng 200 chữ, diễn đạt mạch lạc', 0.25],
        ['Giải thích đúng khái niệm "đối diện với giới hạn của bản thân"', 0.25],
        ['Phân tích được các khía cạnh ý nghĩa và dẫn chứng thực tế tiêu biểu', 1.0],
        ['Bàn luận mở rộng (phê phán thái độ né tránh/tự ti) và rút ra bài học hành động', 0.5],
      ]),
      essayQ('Viết bài văn nghị luận (khoảng 600 chữ) phân tích vẻ đẹp của hình tượng con người vượt qua nghịch cảnh để giữ gìn phẩm giá và khát vọng sống trong một tác phẩm văn học hiện đại Việt Nam mà anh/chị đã học hoặc tự chọn.', 4.0, 'Nghị luận văn học', 3, 'Bài viết đảm bảo bố cục 3 phần Mở – Thân – Kết; giới thiệu tác phẩm và vấn đề nghị luận; phân tích cụ thể nhân vật qua chi tiết nghệ thuật tiêu biểu; đánh giá đặc sắc nghệ thuật và thông điệp nhân văn.', [
        ['Đảm bảo cấu trúc bài văn nghị luận, xác định đúng vấn đề nghị luận', 0.5],
        ['Giới thiệu khái quát tác giả, tác phẩm và hoàn cảnh thử thách của nhân vật', 0.5],
        ['Phân tích sâu sắc diễn biến tâm lý, hành động và phẩm giá nhân vật bằng dẫn chứng cụ thể', 1.5],
        ['Đánh giá nghệ thuật xây dựng nhân vật, ngôn ngữ, điểm nhìn trần thuật', 0.75],
        ['Sáng tạo, lập luận giàu cảm xúc, liên hệ ý nghĩa nhân sinh đương đại, chuẩn chính tả/diễn đạt', 0.75],
      ]),
    ],
  },
  {
    id: 'ws-sinh-hoc-11-tdc',
    subject: 'Sinh học',
    grade: '11',
    minutes: 45,
    title: 'Đề kiểm tra Sinh học 11 — Trao đổi chất & Chuyển hóa năng lượng',
    shortTitle: 'Sinh học 11 · Trao đổi chất & Năng lượng',
    desc: 'Quang hợp C3/C4/CAM · Hô hấp tế bào · Tuần hoàn & Miễn dịch (10,0 điểm)',
    badge: 'GDPT 2018',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Đề gồm 3 phần: TNKQ nhiều lựa chọn, Đúng/Sai và Trả lời ngắn về Trao đổi chất và chuyển hóa năng lượng ở sinh vật.',
    fullExam: false,
    doc: {
      name: 'Chuyên đề Sinh học 11 · Trao đổi chất & Chuyển hóa năng lượng',
      text: 'SINH HỌC 11 — CHƯƠNG 1: TRAO ĐỔI CHẤT VÀ CHUYỂN HÓA NĂNG LƯỢNG\n\n[Bài 1] Trao đổi nước và khoáng ở thực vật (mạch gỗ xylem, mạch rây phloem).\n[Bài 2] Quang hợp ở thực vật C3, C4, CAM; hô hấp hiếu khí giải phóng khoảng 30–32 ATP/phân tử glucose.\n[Bài 3] Hệ tuần hoàn hở, hệ tuần hoàn kín và đáp ứng miễn dịch ở động vật.',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    matrix: [
      { topic: 'Trao đổi nước & Quang hợp thực vật', type: 'mcq', targets: [2, 1, 0, 0], points: 1 },
      { topic: 'Hô hấp, Tuần hoàn & Miễn dịch', type: 'mcq', targets: [1, 2, 0, 0], points: 1 },
      { topic: 'Quang hợp C3/C4/CAM (Đúng/Sai)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Sinh lý tuần hoàn (Đúng/Sai)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Tính toán Sinh học 11', type: 'short', targets: [0, 0, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Ở thực vật trên cạn, cơ quan chủ yếu thực hiện quá trình hấp thụ nước và ion khoáng từ đất là:', ['Lá non', 'Rễ (chủ yếu vùng lông hút)', 'Thân gỗ', 'Hoa và quả'], 1, 'Trao đổi nước & Quang hợp thực vật', 0, 1, 'Tế bào lông hút ở rễ có bề mặt tiếp xúc lớn, thành mỏng giúp hấp thụ nước và khoáng hiệu quả.'),
      mcq('Bào quan trực tiếp thực hiện quá trình quang hợp ở tế bào thực vật là:', ['Ti thể', 'Lục lạp', 'Ribosome', 'Bộ máy Golgi'], 1, 'Trao đổi nước & Quang hợp thực vật', 0, 1, 'Lục lạp chứa hệ sắc tố diệp lục hấp thụ ánh sáng cho pha sáng và hệ enzyme cho pha tối.'),
      mcq('Điểm khác biệt nổi bật về thời gian cố định $\\text{CO}_2$ sơ cấp của thực vật CAM (như xương rồng, dứa) là:', ['Cố định $\\text{CO}_2$ vào ban đêm khi khí khổng mở để tiết kiệm nước', 'Chỉ cố định $\\text{CO}_2$ vào giữa trưa nắng gắt', 'Không cần ánh sáng cho toàn bộ quá trình quang hợp', 'Không sử dụng chu trình Calvin'], 0, 'Trao đổi nước & Quang hợp thực vật', 1, 1, 'Thực vật CAM mở khí khổng ban đêm cố định $\\text{CO}_2$ thành malic acid, ban ngày đóng khí khổng để giảm thoát hơi nước.'),
      mcq('Động vật nào sau đây có hệ tuần hoàn kép với tim 4 ngăn hoàn chỉnh?', ['Cá chép', 'Châu chấu', 'Chim bồ câu', 'Giun đất'], 2, 'Hô hấp, Tuần hoàn & Miễn dịch', 0, 1, 'Chim và thú có hệ tuần hoàn kép, tim 4 ngăn hoàn chỉnh, máu giàu $\\text{O}_2$ không pha trộn máu giàu $\\text{CO}_2$.'),
      mcq('Tế bào nào trực tiếp sản xuất kháng thể trong đáp ứng miễn dịch dịch thể ở người?', ['Hồng cầu', 'Tương bào (biệt hóa từ tế bào lympho B)', 'Tiểu cầu', 'Tế bào biểu bì da'], 1, 'Hô hấp, Tuần hoàn & Miễn dịch', 1, 1, 'Lympho B hoạt hóa biệt hóa thành tương bào tiết kháng thể đặc hiệu kháng nguyên.'),
      mcq('Trong hô hấp hiếu khí ở tế bào nhân thực, giai đoạn tạo ra nhiều phân tử ATP nhất là:', ['Đường phân ở tế bào chất', 'Chu trình Krebs ở chất nền ti thể', 'Chuỗi chuyền electron hô hấp ở màng trong ti thể', 'Lên men lactic'], 2, 'Hô hấp, Tuần hoàn & Miễn dịch', 1, 1, 'Chuỗi chuyền electron hô hấp tạo phần lớn ATP (khoảng 26–28 ATP trên tổng 30–32 ATP).'),
      tf('Xét sự thích nghi của ba nhóm thực vật C3, C4 và CAM với điều kiện môi trường. Đánh giá đúng/sai các nhận định sau:', [
        'a) Thực vật C4 (ngô, mía) có năng suất sinh học cao hơn C3 trong điều kiện ánh sáng mạnh, nhiệt độ cao.',
        'b) Ở thực vật C3, sản phẩm ổn định đầu tiên của chu trình Calvin là hợp chất 3 carbon (3-PGA).',
        'c) Thực vật CAM có năng suất sinh học cao nhất trong cả ba nhóm nhờ đóng khí khổng ban ngày.',
        'd) Cả ba nhóm thực vật C3, C4 và CAM đều có chu trình Calvin tạo đường.',
      ], [true, true, false, true], 'Quang hợp C3/C4/CAM (Đúng/Sai)', 2, 1, 'Thực vật CAM sinh trưởng chậm, năng suất thấp nhất do tích trữ $\\text{CO}_2$ hạn chế, nên c) Sai.'),
      tf('Một người trưởng thành khỏe mạnh lúc nghỉ ngơi có nhịp tim $75\\text{ nhịp/phút}$ và thể tích tâm thu mỗi lần co bóp là $70\\text{ mL}$. Xét các phát biểu sau:', [
        'a) Thời gian một chu kì tim lúc nghỉ là $0{,}8\\text{ giây}$.',
        'b) Cung lượng tim (lượng máu tim bơm trong 1 phút) bằng $5{,}25\\text{ lít/phút}$.',
        'c) Khi vận động mạnh, hệ giao cảm kích thích làm tăng nhịp tim và lực co cơ tim.',
        'd) Trong hệ mạch, vận tốc máu chảy nhanh nhất ở mao mạch.',
      ], [true, true, true, false], 'Sinh lý tuần hoàn (Đúng/Sai)', 2, 1, 'Vận tốc máu chậm nhất ở mao mạch (do tổng tiết diện lớn nhất) để thuận lợi trao đổi chất, nên d) Sai.'),
      shortQ('Một chu kì tim kéo dài $0{,}8\\text{ giây}$ gồm pha co tâm nhĩ $0{,}1\\text{ s}$, pha co tâm thất $0{,}3\\text{ s}$ và pha dãn chung. Tính thời gian pha dãn chung (đơn vị giây).', '0,4', 'Tính toán Sinh học 11', 2, 1, '$t_{\\text{dãn chung}} = 0{,}8 - (0{,}1 + 0{,}3) = 0{,}4\\text{ giây}$.'),
      shortQ('Nếu mỗi phân tử glucose qua hô hấp hiếu khí tạo trung bình $32\\text{ ATP}$ thì $5\\text{ phân tử}$ glucose tạo ra bao nhiêu phân tử ATP?', '160', 'Tính toán Sinh học 11', 3, 1, '$5 \\times 32 = 160\\text{ ATP}$.'),
    ],
  },
  {
    id: 'ws-lich-su-12-1945-1975',
    subject: 'Lịch sử',
    grade: '12',
    minutes: 50,
    title: 'Đề kiểm tra Lịch sử 12 — Việt Nam 1945–1975 (kèm Đúng/Sai tư liệu)',
    shortTitle: 'Lịch sử 12 · VN 1945–1975 + Tư liệu',
    desc: 'Cách mạng tháng Tám · Điện Biên Phủ 1954 · Đại thắng mùa Xuân 1975 + 2 câu Đúng/Sai tư liệu (10,0đ)',
    badge: 'Đ/S tư liệu',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Đề gồm 2 phần theo cấu trúc thi tốt nghiệp THPT môn Lịch sử: Phần I (8 câu TNKQ nhiều lựa chọn) và Phần II (2 câu Đúng/Sai phân tích tư liệu lịch sử).',
    fullExam: false,
    doc: {
      name: 'Tư liệu Lịch sử Việt Nam 1945–1975 · Chương trình Lịch sử 12',
      text: 'LỊCH SỬ VIỆT NAM 1945–1975\n\n[Tư liệu 1] Tuyên ngôn Độc lập (2/9/1945) khai sinh nước Việt Nam Dân chủ Cộng hòa.\n[Tư liệu 2] Chiến thắng Điện Biên Phủ (7/5/1954) đập tan kế hoạch Nava, dẫn tới Hiệp định Giơ-ne-vơ.\n[Tư liệu 3] Cuộc Tổng tiến công và nổi dậy mùa Xuân 1975 với 3 chiến dịch lớn: Tây Nguyên, Huế – Đà Nẵng, Hồ Chí Minh (30/4/1975).',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [],
    matrix: [
      { topic: 'Cách mạng tháng Tám & Kháng chiến chống Pháp (1945–1954)', type: 'mcq', targets: [2, 2, 0, 0], points: 1 },
      { topic: 'Kháng chiến chống Mỹ cứu nước (1954–1975)', type: 'mcq', targets: [2, 2, 0, 0], points: 1 },
      { topic: 'Phân tích tư liệu lịch sử 1945–1975', type: 'truefalse', targets: [0, 0, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Sự kiện nào ngày 2/9/1945 tại Quảng trường Ba Đình đã khai sinh ra nước Việt Nam Dân chủ Cộng hòa?', ['Hội nghị toàn quốc của Đảng ở Tân Trào', 'Chủ tịch Hồ Chí Minh đọc bản Tuyên ngôn Độc lập', 'Cuộc Tổng tuyển cử bầu Quốc hội khóa I', 'Chiến thắng Việt Bắc thu – đông'], 1, 'Cách mạng tháng Tám & Kháng chiến chống Pháp (1945–1954)', 0, 1, 'Ngày 2/9/1945, Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập tại Quảng trường Ba Đình (Hà Nội).'),
      mcq('Thắng lợi quân sự nào năm 1954 đã trực tiếp quyết định việc chấm dứt chiến tranh xâm lược của thực dân Pháp ở Đông Dương?', ['Chiến dịch Biên giới thu – đông 1950', 'Chiến dịch Hòa Bình 1951', 'Chiến dịch Điện Biên Phủ 1954', 'Chiến dịch Việt Bắc 1947'], 2, 'Cách mạng tháng Tám & Kháng chiến chống Pháp (1945–1954)', 0, 1, 'Chiến thắng Điện Biên Phủ (7/5/1954) đập tan hoàn toàn kế hoạch Nava, tạo cơ sở ký Hiệp định Giơ-ne-vơ.'),
      mcq('Đường lối kháng chiến chống thực dân Pháp (1946–1954) của Đảng ta mang tính chất nổi bật nào?', ['Toàn dân, toàn diện, trường kì, tự lực cánh sinh và tranh thủ sự ủng hộ quốc tế', 'Chỉ dựa vào chiến tranh chính quy tại các đô thị lớn', 'Chỉ đấu tranh ngoại giao không sử dụng lực lượng vũ trang', 'Tiến hành chiến tranh chớp nhoáng trong vài tuần'], 0, 'Cách mạng tháng Tám & Kháng chiến chống Pháp (1945–1954)', 1, 1, 'Đường lối toàn dân, toàn diện, trường kì, tự lực cánh sinh phát huy sức mạnh tổng hợp của cả dân tộc.'),
      mcq('Hiệp định Giơ-ne-vơ (7/1954) quy định sông Bến Hải (vĩ tuyến 17) là:', ['Biên giới quốc gia vĩnh viễn chia cắt hai nước', 'Giới tuyến quân sự tạm thời chờ tổng tuyển cử thống nhất đất nước', 'Khu vực phi quân sự kéo dài suốt 50 năm', 'Ranh giới hành chính giữa Bắc Bộ và Trung Bộ'], 1, 'Cách mạng tháng Tám & Kháng chiến chống Pháp (1945–1954)', 1, 1, 'Hiệp định Giơ-ne-vơ ghi rõ vĩ tuyến 17 chỉ là giới tuyến quân sự tạm thời, không phải biên giới lãnh thổ.'),
      mcq('Phong trào "Đồng khởi" (1959–1960) ở miền Nam Việt Nam nổ ra tiêu biểu đầu tiên tại tỉnh nào?', ['Bến Tre', 'Quảng Trị', 'Lạng Sơn', 'Hải Dương'], 0, 'Kháng chiến chống Mỹ cứu nước (1954–1975)', 0, 1, 'Phong trào Đồng khởi bùng nổ mạnh mẽ ở huyện Mỏ Cày (Bến Tre) rồi lan rộng khắp miền Nam.'),
      mcq('Chiến thắng "Điện Biên Phủ trên không" (12/1972) của quân dân miền Bắc đã buộc Mỹ phải:', ['Mở rộng chiến lược Chiến tranh đặc biệt', 'Ngừng ném bom miền Bắc và kí Hiệp định Pa-ri (1/1973)', 'Đưa thêm 50 vạn quân viễn chinh vào miền Nam', 'Rút khỏi Hội đồng Bảo an Liên Hợp Quốc'], 1, 'Kháng chiến chống Mỹ cứu nước (1954–1975)', 0, 1, 'Sau 12 ngày đêm cuối năm 1972, Mỹ buộc phải ký Hiệp định Pa-ri về chấm dứt chiến tranh, lập lại hòa bình ở Việt Nam.'),
      mcq('Trong cuộc Tổng tiến công và nổi dậy mùa Xuân 1975, chiến dịch nào mở màn làm rung chuyển toàn bộ hệ thống phòng ngự của quân đội Sài Gòn?', ['Chiến dịch Tây Nguyên', 'Chiến dịch Huế – Đà Nẵng', 'Chiến dịch Hồ Chí Minh', 'Chiến dịch Đường 9 – Nam Lào'], 0, 'Kháng chiến chống Mỹ cứu nước (1954–1975)', 1, 1, 'Chiến dịch Tây Nguyên (3/1975) với trận then chốt Buôn Ma Thuột mở màn đại thắng mùa Xuân 1975.'),
      mcq('Điểm giống nhau cốt lõi giữa Cách mạng tháng Tám năm 1945 và cuộc kháng chiến chống Mỹ cứu nước (1954–1975) là:', ['Đều kết hợp sức mạnh dân tộc với sức mạnh thời đại dưới sự lãnh đạo của Đảng', 'Đều chỉ diễn ra trong thời gian 15 ngày', 'Đều có sự can thiệp quân sự trực tiếp của phát xít Nhật', 'Đều chỉ tiến hành khởi nghĩa vũ trang ở nông thôn'], 0, 'Kháng chiến chống Mỹ cứu nước (1954–1975)', 1, 1, 'Sự lãnh đạo đúng đắn của Đảng và kết hợp sức mạnh dân tộc với sức mạnh thời đại là nhân tố thắng lợi hàng đầu.'),
      tf('Đọc đoạn tư liệu sau: "Cuộc kháng chiến chống thực dân Pháp kết thúc thắng lợi bằng Chiến dịch Điện Biên Phủ năm 1954 đã chứng minh một chân lí của thời đại: một dân tộc đất không rộng, người không đông nhưng đoàn kết chặt chẽ và có đường lối đúng đắn hoàn toàn có thể đánh thắng đội quân xâm lược nhà nghề." Xét các nhận định sau:', [
        'a) Chiến dịch Điện Biên Phủ là thắng lợi quân sự đỉnh cao trong cuộc kháng chiến chống Pháp (1945–1954).',
        'b) Tư liệu khẳng định vai trò quyết định của khối đại đoàn kết toàn dân và đường lối lãnh đạo đúng đắn.',
        'c) Chiến thắng Điện Biên Phủ năm 1954 đã hoàn thành ngay lập tức nhiệm vụ thống nhất hoàn toàn hai miền Nam – Bắc.',
        'd) Thắng lợi này cổ vũ mạnh mẽ phong trào giải phóng dân tộc trên thế giới chống chủ nghĩa thực dân cũ.',
      ], [true, true, false, true], 'Phân tích tư liệu lịch sử 1945–1975', 2, 1, 'Sau 1954 đất nước tạm thời bị chia cắt ở vĩ tuyến 17, đến năm 1975 mới thống nhất hoàn toàn nên c) Sai.'),
      tf('Đọc đoạn tư liệu sau: "Trong 55 ngày đêm (từ 4/3 đến 30/4/1975), quân và dân ta đã tiến hành liên tiếp ba chiến dịch lớn: Tây Nguyên, Huế – Đà Nẵng và Hồ Chí Minh, giải phóng hoàn toàn miền Nam, kết thúc 21 năm kháng chiến chống Mỹ cứu nước." Xét các nhận định sau:', [
        'a) Chiến dịch Hồ Chí Minh là chiến dịch kết thúc thắng lợi cuộc Tổng tiến công và nổi dậy mùa Xuân 1975.',
        'b) Thời cơ chiến lược năm 1975 được Bộ Chính trị nắm bắt kịp thời với phương châm "thần tốc, táo bạo, bất ngờ, chắc thắng".',
        'c) Ba chiến dịch lớn mùa Xuân 1975 diễn ra rời rạc trong suốt 3 năm liên tiếp.',
        'd) Đại thắng mùa Xuân 1975 mở ra kỉ nguyên cả nước độc lập, thống nhất, đi lên chủ nghĩa xã hội.',
      ], [true, true, false, true], 'Phân tích tư liệu lịch sử 1945–1975', 3, 1, 'Tư liệu nêu rõ 3 chiến dịch diễn ra liên tiếp chỉ trong 55 ngày đêm (4/3–30/4/1975), nên c) Sai.'),
    ],
  },
  {
    id: 'ws-dia-li-12-tunhien-vung',
    subject: 'Địa lí',
    grade: '12',
    minutes: 50,
    title: 'Đề kiểm tra Địa lí 12 — Tự nhiên & Kinh tế vùng (bảng thống kê <thead>)',
    shortTitle: 'Địa lí 12 · Tự nhiên & Kinh tế vùng',
    desc: 'Địa lí tự nhiên VN · Chuyển dịch cơ cấu vùng kèm bảng thống kê chuẩn <thead> & biểu đồ (10,0 điểm)',
    badge: 'Bảng thống kê',
    school: 'TRƯỜNG THPT · BẢN WORKSHOP 2026',
    instructions: 'Đề gồm 3 phần: TNKQ, Đúng/Sai từ bảng thống kê GRDP các vùng kinh tế (bảng HTML chuẩn <thead>) và Trả lời ngắn tính toán địa lí.',
    fullExam: false,
    doc: {
      name: 'Tư liệu Địa lí 12 · Tự nhiên Việt Nam & Các vùng kinh tế',
      text: 'ĐỊA LÍ 12 — ĐỊA LÍ TỰ NHIÊN VÀ CÁC VÙNG KINH TẾ VIỆT NAM\n\n[Phần 1] Vị trí địa lí, thiên nhiên nhiệt đới ẩm gió mùa, sự phân hóa theo Bắc – Nam và đai cao.\n[Phần 2] Phân hóa phát triển giữa các vùng kinh tế: Đồng bằng sông Hồng, Đông Nam Bộ (tỉ trọng công nghiệp – dịch vụ cao) và Đồng bằng sông Cửu Long (trọng điểm lương thực – thủy sản).',
    },
    quote: { text: '', chosen: null, versions: [] },
    data: [
      { label: 'ĐB sông Hồng', value: 3180 },
      { label: 'Đông Nam Bộ', value: 3520 },
      { label: 'ĐB sông Cửu Long', value: 1290 },
      { label: 'TDMN Bắc Bộ', value: 960 },
    ],
    tableHtml: renderWorkshopTableHTML(GEO_STATS_TABLE),
    matrix: [
      { topic: 'Địa lí tự nhiên Việt Nam', type: 'mcq', targets: [2, 2, 0, 0], points: 1 },
      { topic: 'Địa lí các vùng kinh tế', type: 'mcq', targets: [1, 1, 0, 0], points: 1 },
      { topic: 'Phân tích bảng số liệu kinh tế vùng', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Tự nhiên phân hóa đa dạng (Đ/S)', type: 'truefalse', targets: [0, 0, 1, 0], points: 1 },
      { topic: 'Tính toán số liệu Địa lí', type: 'short', targets: [0, 0, 1, 1], points: 1 },
    ],
    questions: [
      mcq('Nguyên nhân chủ yếu làm cho thiên nhiên nước ta có tính chất nhiệt đới ẩm gió mùa là:', ['Nằm hoàn toàn trong vùng nội chí tuyến, tiếp giáp Biển Đông và trong khu vực gió mùa châu Á', 'Lãnh thổ hẹp ngang và không có núi cao', 'Chịu ảnh hưởng trực tiếp của dòng biển lạnh quanh năm', 'Nằm sâu trong nội địa đại lục Á – Âu'], 0, 'Địa lí tự nhiên Việt Nam', 0, 1, 'Vị trí nội chí tuyến + giáp Biển Đông + hoạt động gió mùa quyết định tính chất nhiệt đới ẩm gió mùa.'),
      mcq('Vào mùa đông, miền Bắc nước ta có nền nhiệt độ hạ thấp chủ yếu do tác động của:', ['Gió mùa Tây Nam', 'Gió mùa Đông Bắc', 'Tín phong bán cầu Nam', 'Bão nhiệt đới từ Biển Đông'], 1, 'Địa lí tự nhiên Việt Nam', 0, 1, 'Gió mùa Đông Bắc từ khối khí lạnh phương Bắc tràn xuống làm miền Bắc có mùa đông lạnh.'),
      mcq('Ranh giới tự nhiên chủ yếu phân chia phần lãnh thổ phía Bắc và phần lãnh thổ phía Nam nước ta là:', ['Dãy Hoàng Liên Sơn', 'Dãy Bạch Mã (vĩ tuyến 16°B)', 'Sông Hồng', 'Cao nguyên Lâm Viên'], 1, 'Địa lí tự nhiên Việt Nam', 1, 1, 'Dãy Bạch Mã là bức chắn địa hình quan trọng ngăn gió mùa Đông Bắc, tạo ranh giới phân hóa Bắc – Nam.'),
      mcq('Vùng kinh tế nào là trọng điểm sản xuất lương thực và thủy sản lớn nhất của cả nước?', ['Đông Nam Bộ', 'Đồng bằng sông Cửu Long', 'Tây Nguyên', 'Trung du và miền núi Bắc Bộ'], 1, 'Địa lí các vùng kinh tế', 0, 1, 'Đồng bằng sông Cửu Long có diện tích đất phù sa rộng, mạng lưới sông ngòi kênh rạch dày đặc.'),
      mcq('Thế mạnh hàng đầu giúp Trung du và miền núi Bắc Bộ phát triển mạnh công nghiệp thủy điện là:', ['Địa hình dốc và hệ thống sông ngòi có trữ năng thủy điện lớn nhất cả nước', 'Có nhiều mỏ dầu khí ngoài khơi', 'Địa hình đồng bằng châu thổ rộng lớn', 'Khí hậu cận xích đạo quanh năm nóng'], 0, 'Địa lí tự nhiên Việt Nam', 1, 1, 'Hệ thống sông Hồng – sông Đà có độ dốc lớn, lưu lượng nước dồi dào, tập trung các nhà máy thủy điện lớn (Sơn La, Hòa Bình, Lai Châu).'),
      mcq('Đông Nam Bộ dẫn đầu cả nước về giá trị sản xuất công nghiệp chủ yếu nhờ:', ['Vị trí thuận lợi, hạ tầng phát triển, lao động có tay nghề và thu hút mạnh vốn FDI', 'Diện tích rừng tự nhiên lớn nhất cả nước', 'Có sản lượng lúa gạo lớn nhất nước', 'Ít chịu ảnh hưởng của quá trình đô thị hóa'], 0, 'Địa lí các vùng kinh tế', 1, 1, 'Đông Nam Bộ hội tụ cơ sở hạ tầng, nguồn nhân lực chất lượng cao và dòng vốn đầu tư lớn.'),
      tf('Dựa vào bảng thống kê GRDP và cơ cấu kinh tế các vùng năm 2024 dưới đây, xét tính đúng/sai của các nhận định:', [
        'a) Đông Nam Bộ có quy mô GRDP cao nhất trong 4 vùng được thống kê.',
        'b) Đồng bằng sông Cửu Long có tỉ trọng khu vực Nông – Lâm – Thủy sản cao nhất trong 4 vùng ($27{,}5\\%$).',
        'c) Tỉ trọng ngành Dịch vụ ở Đồng bằng sông Hồng thấp hơn ở Trung du và miền núi Bắc Bộ.',
        'd) Cả Đồng bằng sông Hồng và Đông Nam Bộ đều có tổng tỉ trọng Công nghiệp – Xây dựng và Dịch vụ vượt $94\\%$.',
      ], [true, true, false, true], 'Phân tích bảng số liệu kinh tế vùng', 2, 1, 'a,b,d) Đúng ($43{,}2+51{,}4=94{,}6\\%$, $45{,}6+50{,}6=96{,}2\\%$). c) Sai vì ĐB sông Hồng là $51{,}4\\% > 39{,}0\\%$.', {
        tables: [deepClone(GEO_STATS_TABLE)],
        tableHtml: renderWorkshopTableHTML(GEO_STATS_TABLE),
      }),
      tf('Xét sự phân hóa thiên nhiên theo độ cao ở Việt Nam. Đánh giá các phát biểu sau:', [
        'a) Việt Nam có 3 đai cao: đai nhiệt đới gió mùa, đai cận nhiệt đới gió mùa trên núi và đai ôn đới gió mùa trên núi.',
        'b) Đai ôn đới gió mùa trên núi (trên $2\\,600\\text{ m}$) chỉ xuất hiện ở dãy Hoàng Liên Sơn.',
        'c) Ở miền Bắc, giới hạn trên của đai nhiệt đới gió mùa cao hơn ở miền Nam.',
        'd) Càng lên cao nhiệt độ trung bình càng giảm (trung bình giảm khoảng $0{,}6^\\circ\\text{C}$ mỗi $100\\text{ m}$).',
      ], [true, true, false, true], 'Tự nhiên phân hóa đa dạng (Đ/S)', 2, 1, 'Ở miền Bắc đai nhiệt đới hạ thấp ($600\\text{–}700\\text{ m}$) hơn so với miền Nam ($900\\text{–}1\\,000\\text{ m}$) do mùa đông lạnh, nên c) Sai.'),
      shortQ('Theo bảng thống kê trên, quy mô GRDP của Đông Nam Bộ lớn hơn Đồng bằng sông Hồng bao nhiêu nghìn tỉ đồng?', '340', 'Tính toán số liệu Địa lí', 2, 1, '$3\\,520 - 3\\,180 = 340$ (nghìn tỉ đồng).'),
      shortQ('Theo bảng thống kê trên, tính tổng GRDP của cả 4 vùng kinh tế (đơn vị: nghìn tỉ đồng).', '8950', 'Tính toán số liệu Địa lí', 3, 1, '$3\\,180 + 3\\,520 + 1\\,290 + 960 = 8\\,950$ (nghìn tỉ đồng).'),
    ],
  },
];

/** Trả về danh sách tóm tắt toàn bộ 9 mẫu đề Workshop. */
export function listWorkshopTemplates() {
  return WORKSHOP_SUBJECT_TEMPLATES.map(t => ({
    id: t.id,
    subject: t.subject,
    grade: t.grade,
    minutes: t.minutes,
    title: t.title,
    shortTitle: t.shortTitle,
    desc: t.desc,
    badge: t.badge,
    questionCount: t.questions.length,
  }));
}

/** Tra cứu mẫu đề Workshop theo mã `id`. */
export function getWorkshopTemplateById(id) {
  const key = String(id || '').trim();
  if (!key) return null;
  return WORKSHOP_SUBJECT_TEMPLATES.find(t => t.id === key) || null;
}

/** Tra cứu các mẫu đề Workshop phù hợp theo tên môn học (không phân biệt hoa/thường, dấu). */
export function findWorkshopTemplatesBySubject(subject) {
  const target = subjectKey(subject);
  if (!target) return [];
  return WORKSHOP_SUBJECT_TEMPLATES.filter(t => subjectKey(t.subject) === target);
}

/** Dựng một đối tượng `exam` hoàn chỉnh, có UUID mới, tương thích 100% với `core.js` và `app.js`. */
export function buildWorkshopExam(templateOrId, prefs = [], profile = null) {
  const tpl = typeof templateOrId === 'string'
    ? (getWorkshopTemplateById(templateOrId) || findWorkshopTemplatesBySubject(templateOrId)[0] || WORKSHOP_SUBJECT_TEMPLATES[0])
    : (templateOrId || WORKSHOP_SUBJECT_TEMPLATES[0]);
  const docId = freshId();
  const docText = String(tpl.doc?.text || '');
  const doc = {
    id: docId,
    name: String(tpl.doc?.name || `Tài liệu mẫu · ${tpl.subject} ${tpl.grade}`),
    kind: 'text',
    version: 1,
    sample: true,
    text: docText,
    pages: [{ number: 1, text: docText }],
  };
  const questions = (tpl.questions || []).map(rawQ => {
    const q = deepClone(rawQ);
    q.id = freshId();
    q.v = 1;
    q.check = null;
    q.source = { docId, location: doc.name };
    if (Array.isArray(q.tables)) {
      q.tables = q.tables.map(tbl => ({ ...deepClone(tbl), id: freshId() }));
    }
    return q;
  });
  const quoteObj = deepClone(tpl.quote || { text: '', chosen: null, versions: [] });
  if (quoteObj.text && (!Array.isArray(quoteObj.versions) || !quoteObj.versions.length)) {
    const verId = freshId();
    quoteObj.chosen = verId;
    quoteObj.versions = [{
      id: verId,
      label: 'Ngữ liệu chuẩn Workshop',
      text: quoteObj.text,
      docId,
      location: 'Ngữ liệu chính',
    }];
  }
  const now = Date.now();
  return {
    id: freshId(),
    templateId: tpl.id,
    title: tpl.title,
    subject: tpl.subject,
    grade: String(tpl.grade || profile?.grade || '12'),
    minutes: Number(tpl.minutes) || 50,
    school: String(profile?.school || tpl.school || 'TRƯỜNG THPT · BẢN WORKSHOP 2026'),
    department: String(profile?.department || ''),
    ...(profile?.teacherTeam ? { teacherTeam: String(profile.teacherTeam) } : {}),
    ...(profile?.examPeriod ? { examPeriod: String(profile.examPeriod) } : {}),
    ...(profile?.academicYear ? { academicYear: String(profile.academicYear) } : {}),
    ...(profile?.layout && typeof profile.layout === 'object' ? { layout: deepClone(profile.layout) } : {}),
    workflowStatus: 'draft',
    instructions: tpl.instructions || 'Đọc kỹ và làm theo yêu cầu của từng phần.',
    sample: true,
    fullExam: Boolean(tpl.fullExam),
    questions,
    docs: [doc],
    data: deepClone(tpl.data || []),
    matrix: deepClone(tpl.matrix || []),
    matrixConfirmed: false,
    quote: quoteObj,
    appliedPrefs: deepClone(filterScopedPrefs(prefs, tpl.subject, String(tpl.grade || profile?.grade || '12'))),
    chat: [{
      role: 'assistant',
      text: `Đã mở mẫu đề Workshop: ${tpl.title} (${questions.length} câu/bài). Thầy cô có thể chỉnh sửa trực tiếp trên giấy A4, xem ma trận, và xuất đề để sử dụng.`,
    }],
    history: [],
    undo: [],
    redo: [],
    revision: 1,
    updated: now,
  };
}

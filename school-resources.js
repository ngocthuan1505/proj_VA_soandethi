import {esc} from './core.js';
import {SCHOOL_MATRIX_PRESETS, SCHOOL_RESOURCES} from './assets/school-resources.js';

function normalized(text) {
  return text.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function filterSchoolResources({grade = '', query = ''} = {}) {
  const words = normalized(query).trim().split(/\s+/).filter(Boolean);
  return SCHOOL_RESOURCES.filter((entry) => {
    if (grade && !entry.grades.includes(Number(grade))) return false;
    const gradeNames = entry.grades.map((number) => 'lớp ' + number).join(' ');
    const text = normalized([entry.subject, entry.kind, entry.period, entry.publisher, gradeNames].join(' '));
    return words.every((word) => text.includes(word));
  });
}

export function openSchoolResources(ctx) {
  const gradeOptions = [...new Set(SCHOOL_RESOURCES.flatMap(({grades}) => grades))].sort((a, b) => a - b);
  ctx.modal('Tài liệu trường học', `
    <p>Đề kiểm tra, đáp án và ma trận do Bộ, Sở hoặc trường công bố. Mở bản gốc để tải tệp thầy cô được phép dùng, rồi nhập vào đề hoặc ma trận.</p>
    <div class="toolbar-row" id="school-resource-filters">
      <label for="school-resource-grade">Khối lớp<select id="school-resource-grade"><option value="">Tất cả khối</option>${gradeOptions.map((grade) => `<option value="${grade}">Lớp ${grade}</option>`).join('')}</select></label>
      <label for="school-resource-query">Tìm theo môn, loại tệp hoặc nơi công bố<input type="search" id="school-resource-query" placeholder="Ví dụ: Toán, cuối kỳ, ma trận"></label>
    </div>
    <p role="status" id="school-resource-count"></p>
    <div id="school-resource-results"></div>
    <div class="modal-foot">
      <button type="button" data-action="home-school-matrix">Nhập tệp ma trận vào đề mới</button>
      <button type="button" class="primary" data-action="home-school-import">Nhập tài liệu vào đề mới</button>
    </div>`);
  const grade = document.querySelector('#school-resource-grade');
  const query = document.querySelector('#school-resource-query');
  const count = document.querySelector('#school-resource-count');
  const results = document.querySelector('#school-resource-results');
  const draw = () => {
    const entries = filterSchoolResources({grade: grade.value, query: query.value});
    count.textContent = entries.length + ' tài liệu hoặc bộ tài liệu';
    results.innerHTML = entries.map((entry) => `
      <article class="small-card" data-school-resource="${esc(entry.id)}">
        <h3>${esc(entry.subject)} · ${esc(entry.period)}</h3>
        <p>${esc(entry.kind)} · Lớp ${esc(entry.grades.join(', '))} · ${esc(entry.publisher)}</p>
        <a href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer" aria-label="Mở nguồn gốc: ${esc(entry.subject)} · ${esc(entry.period)} · ${esc(entry.publisher)}">Mở nguồn gốc ↗</a>
        ${Object.hasOwn(SCHOOL_MATRIX_PRESETS, entry.id) ? `
          <button type="button" data-action="home-school-matrix-preset" data-id="${esc(entry.id)}">${esc(SCHOOL_MATRIX_PRESETS[entry.id].label)}</button>
          ${SCHOOL_MATRIX_PRESETS[entry.id].note ? `<p class="hint">${esc(SCHOOL_MATRIX_PRESETS[entry.id].note)}</p>` : ''}
        ` : ''}
      </article>`).join('') || '<p>Chưa tìm thấy tài liệu. Thử chọn khối khác hoặc dùng từ khóa ngắn hơn.</p>';
  };
  grade.addEventListener('change', draw);
  query.addEventListener('input', draw);
  draw();
  query.focus();
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
 textbookAssetUrl,
 normalizeTextbooks,
 filterTextbooks,
 emptyTextbookCatalogHTML,
 textbookCatalogHTML,
} from '../assets/ui/textbook-catalog.js';

test('Danh mục khôi phục có PDF và bìa SGK thật, ID và đường dẫn hợp lệ', async () => {
 const raw = JSON.parse(await fs.readFile(new URL('../assets/textbook-catalog.json', import.meta.url), 'utf8'));
 assert.equal(raw.version, 1);
 const books = normalizeTextbooks(raw);
 assert.equal(books.length, raw.books.length);
 const sgk = raw.books.filter(book => book.sourceCollection?.startsWith('sgk-'));
 assert.equal(sgk.length, 13);
 for (const book of sgk) {
  const pdf = await fs.open(new URL('..' + book.fileUrl, import.meta.url));
  try { const header = Buffer.alloc(5); await pdf.read(header, 0, 5, 0); assert.equal(header.toString(), '%PDF-'); } finally { await pdf.close(); }
  assert.ok(book.pageCount > 0);
  const cover = await fs.readFile(new URL('..' + book.coverUrl, import.meta.url));
  assert.equal(cover.readUInt16BE(0), 0xffd8);
  assert.ok(cover.length < 150000, 'Bìa đủ nhẹ để hiển thị trong thư viện');
 }
});

test('emptyTextbookCatalogHTML hướng dẫn chọn Bài SGK hoặc Tải tệp lên', () => {
 const emptyHtml = emptyTextbookCatalogHTML();
 assert.match(emptyHtml, /Chưa có sách giáo khoa trong thư mục máy/);
 assert.match(emptyHtml, /Bài SGK/);
 assert.match(emptyHtml, /Tải tệp lên/);
 const pickerHtml = textbookCatalogHTML();
 assert.match(pickerHtml, /data-textbook-add/);
 assert.match(pickerHtml, /Chưa chọn sách/);
});

test('normalizeTextbooks lọc đường dẫn ngoài thư mục textbooks, trùng id và phần mở rộng không hợp lệ', () => {
 assert.equal(textbookAssetUrl('/assets/textbooks/toan-10/chuong1.pdf'), '/assets/textbooks/toan-10/chuong1.pdf');
 assert.equal(textbookAssetUrl('/assets/textbooks/../secret.pdf'), '');
 assert.equal(textbookAssetUrl('/assets/textbooks/%2e%2e/secret.pdf'), '');
 assert.equal(textbookAssetUrl('https://example.com/a.pdf'), '');

 const books = normalizeTextbooks({
  version: 1,
  books: [
   { id: 'sgk-toan-10', title: 'Toán 10 Tập 1', authors: ['Nguyễn Văn A'], category: 'Toán học', level: 'THPT', country: 'Việt Nam', fileUrl: '/assets/textbooks/toan-10.pdf', pageCount: 120 },
   { id: 'sgk-toan-10', title: 'Bản trùng', fileUrl: '/assets/textbooks/toan-10-dup.pdf' },
   { id: 'bad-ext', title: 'Script', fileUrl: '/assets/textbooks/run.exe' },
   { id: 'bad-path', title: 'Traversal', fileUrl: '/assets/textbooks/../x.pdf' },
   { id: 'sgk-vat-ly-11', title: 'Vật lí 11', authors: 'Trần Thị B', category: 'Vật lí', level: 'THPT', country: 'Việt Nam', fileUrl: '/assets/textbooks/ly-11.docx', pageCount: 80 },
  ],
 });

 assert.equal(books.length, 2);
 assert.equal(books[0].authors, 'Nguyễn Văn A');
 assert.equal(books[1].id, 'sgk-vat-ly-11');
});

test('filterTextbooks hỗ trợ tìm không dấu tiếng Việt và bộ lọc chuyên mục', () => {
 const books = normalizeTextbooks([
  { id: 'b1', title: 'Giải tích 12 nâng cao', authors: 'Lê Văn C', publisher: 'NXB Giáo Dục', category: 'Toán học', level: 'Lớp 12', country: 'Việt Nam', fileUrl: '/assets/textbooks/giai-tich-12.pdf' },
  { id: 'b2', title: 'Đại số tuyến tính', authors: 'Phạm D', publisher: 'NXB Đại Học', category: 'Toán học', level: 'Đại học', country: 'Việt Nam', fileUrl: '/assets/textbooks/dai-so.pdf' },
  { id: 'b3', title: 'Hình học 10', authors: 'Hoàng E', publisher: 'NXB Giáo Dục', category: 'Hình học', level: 'Lớp 10', country: 'Việt Nam', fileUrl: '/assets/textbooks/hinh-hoc-10.pdf' },
 ]);

 assert.deepEqual(filterTextbooks(books, { query: 'giai tich' }).map(b => b.id), ['b1']);
 assert.deepEqual(filterTextbooks(books, { query: 'nxb', category: 'Toán học', level: 'Đại học' }).map(b => b.id), ['b2']);
 assert.deepEqual(filterTextbooks(books, { query: 'hinh' }).map(b => b.id), ['b3']);
});

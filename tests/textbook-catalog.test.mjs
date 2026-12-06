import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTextbooks,filterTextbooks,textbookAssetUrl} from '../textbook-catalog.js';
const book={id:'hoa-11',title:'Hóa học 11',authors:['Tác giả A','Tác giả B'],category:'Khoa học',level:'Lớp 11',country:'Việt Nam',fileUrl:'/assets/textbooks/hoa-11.pdf'};
test('Danh mục local có sách được cung cấp và không chứa dữ liệu fixture',async()=>{
 const {readFile}=await import('node:fs/promises');
 const data=JSON.parse(await readFile(new URL('../assets/textbook-catalog.json',import.meta.url),'utf8'));
 const books=normalizeTextbooks(data);
 assert.equal(books.length,data.books.length);assert.ok(books.length>=16);
 assert.ok(books.every(book=>!book.title.startsWith('Kiểm thử')&&book.pageCount>0));
 assert.deepEqual(normalizeTextbooks({books:[]}),[]);
});
test('Chỉ nhận sách có tệp hợp lệ tại thư mục sách và ID không trùng',()=>{
 const books=normalizeTextbooks({books:[book,book,{...book,id:'bad',fileUrl:'https://example.test/private.pdf'},{...book,id:'no-title',title:''}]});
 assert.equal(books.length,1);assert.equal(books[0].authors,'Tác giả A, Tác giả B');
 for(const url of ['/assets/textbooks/../secret.pdf','/assets/textbooks/%2e%2e/secret.pdf','/assets/textbooks/%5c..%5csecret.pdf','//example.test/a.pdf','javascript:alert(1)'])assert.equal(textbookAssetUrl(url),'');
});
test('Tìm không dấu và phối hợp đúng chủ đề/trình độ/quốc gia',()=>{
 const books=normalizeTextbooks([book,{...book,id:'toan-10',title:'Toán 10',level:'Lớp 10'}]);
 assert.equal(filterTextbooks(books,{query:'hoa hoc',level:'Lớp 11',country:'Việt Nam'}).length,1);
 assert.equal(filterTextbooks(books,{query:'hoa hoc',level:'Lớp 10'}).length,0);
 assert.equal(filterTextbooks(books,{category:'Khoa học'}).length,2);
});

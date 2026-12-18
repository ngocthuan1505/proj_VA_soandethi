import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceTypeInfo,sourceTypeIcon} from '../assets/ui/source-icons.js';

for(const [name,source,type] of [
 ['PDF tải lên',{name:'Bài học.PDF',kind:'text'},'pdf'],
 ['Word tải lên',{name:'Tài liệu.docx',kind:'text'},'word'],
 ['Slide tải lên',{name:'Trình chiếu.pptx',kind:'slides'},'slides'],
 ['Excel tải lên',{name:'Điểm.xlsx'},'sheet'],
 ['CSV',{name:'Điểm.csv'},'sheet'],
 ['PDF có query',{url:'https://example.test/book.PDF?download=1#page=2'},'pdf'],
 ['MIME không có đuôi',{url:'https://example.test/download',contentType:'APPLICATION/PDF; charset=binary'},'pdf'],
 ['Link trả HTML',{url:'https://example.test/book.pdf',contentType:'text/html'},'link'],
 ['YouTube ngắn',{url:'https://youtu.be/abcdefghijk?t=2'},'youtube'],
 ['YouTube mobile',{sourceUrl:'https://m.youtube.com/watch?v=abcdefghijk'},'youtube'],
 ['Tên miền giả YouTube',{url:'https://youtube.com.example.test/watch?v=x'},'link'],
 ['Google Docs',{url:'https://docs.google.com/document/d/abcdefghi/edit'},'word'],
 ['Google Sheets',{sourceType:'google_sheet',name:'Bảng tính'},'sheet'],
 ['Google Slides',{url:'https://docs.google.com/presentation/d/abcdefghi/edit'},'slides'],
 ['Ảnh MIME',{mimeType:'image/png',name:'Đổi tên'},'image'],
 ['Âm thanh',{name:'Bài nghe.MP3'},'audio'],
 ['Video',{name:'Minh họa.mp4'},'video'],
 ['Ghi chú',{notebookNote:true,name:'Bài học.pdf'},'note'],
 ['Văn bản dán',{kind:'text',name:'Nội dung'},'text'],
 ['Link web',{sourceUrl:'https://example.test/lesson'},'link'],
 ['Loại chưa biết',{name:'Tệp.zip'},'file'],
 ['Tên tệp lạ',{name:'Tệp.constructor'},'file'],
 ['Đổi tên vẫn giữ loại',{originalName:'Bài.docx',name:'Nội dung'},'word'],
 ['Đổi tên nguồn cũ',{sourceFormat:'pdf',name:'Nội dung'},'pdf'],
 ['URL chuyển hướng',{sourceUrl:'https://drive.google.com/file/d/abcdefghi/view',resolvedUrl:'https://example.test/book.pdf'},'pdf'],
])test('Nhận diện nguồn · '+name,()=>assert.equal(sourceTypeInfo(source).type,type));

test('Biểu tượng không đưa metadata người dùng vào SVG',()=>{
 const html=sourceTypeIcon({name:'<img src=x onerror=alert(1)>',sourceFormat:'<script>'});
 assert.ok(!html.includes('<img'));
 assert.ok(!html.includes('<script>'));
 assert.match(html,/data-source-type="file"/);
 assert.match(sourceTypeIcon({name:'a.pdf'}),/aria-label="PDF"/);
});

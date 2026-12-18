import test from 'node:test';
import assert from 'node:assert/strict';
import {withDocumentTypography} from '../assets/ui/editor.js';

test('Đổi cỡ chữ của ô chưa mount giữ công thức, màu, in đậm và cấu trúc bảng',()=>{
 const doc={type:'doc',content:[{type:'table',attrs:{id:'table-1'},content:[{type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',attrs:{id:'p-1'},content:[{type:'text',text:'Nghiệm',marks:[{type:'bold'},{type:'textStyle',attrs:{color:'#123456',fontFamily:'Arial',fontSize:'12pt'}}]},{type:'mathInline',attrs:{id:'math-1',latex:'x^2=4',display:false}}]}]}]}]}]};
 const before=JSON.stringify(doc),result=withDocumentTypography(doc,'fontSize','18pt');
 const paragraph=result.content[0].content[0].content[0].content[0];
 assert.equal(result.content[0].attrs.id,'table-1');
 assert.equal(paragraph.attrs.id,'p-1');
 assert.deepEqual(paragraph.content[0].marks,[{type:'bold'},{type:'textStyle',attrs:{color:'#123456',fontFamily:'Arial',fontSize:'18pt'}}]);
 assert.deepEqual(paragraph.content[1].attrs,{id:'math-1',latex:'x^2=4',display:false});
 assert.equal(JSON.stringify(doc),before,'Không sửa bản snapshot trước định dạng');
});

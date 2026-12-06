import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
for(const file of ['index.html','assets/team-login.html','assets/online-login.html','assets/exam-room.html']){
 test(`Tiêu đề tab ${file} là ExaMaker`,()=>{
  const html=readFileSync(new URL('../'+file,import.meta.url),'utf8');
  assert.equal(html.match(/<title>(.*?)<\/title>/s)?.[1],'ExaMaker');
 });
}

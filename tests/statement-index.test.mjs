import test from 'node:test';
import assert from 'node:assert/strict';
import {statementIndexLabel} from '../assets/ui/statement-index.js';
test('uses a single parenthesized index and keeps existing statement text intact',()=>{
 for(let i=0;i<4;i++){
  const letter=String.fromCharCode(97+i),text=`${letter}) Khẳng định $x^2=4$.`;
  assert.equal(statementIndexLabel(text,i),'');
  assert.equal(statementIndexLabel('  '+text,i),'');
  assert.equal(statementIndexLabel('Khẳng định $x^2=4$.',i),letter+')');
 }
 assert.equal(statementIndexLabel('a(x) là một hàm số.',0),'a)');
 assert.equal(statementIndexLabel('$a>0$.',0),'a)');
});

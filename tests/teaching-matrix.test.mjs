import test from 'node:test';
import assert from 'node:assert/strict';
import {distribute,matrixSummary,generationRows,compareMatrix,teachingHeader,validateRatio,structureMatches,specificationData,GRADUATION_SUBJECTS,applyPresetStructure,applyGraduationSubject,moveMatrixCell,canDropMatrixCell,allowedTypesForMatrix,presetParts,structureName} from '../assets/teaching-matrix.js';
const model=()=>({ratio:[40,30,30],rows:[{chapter:'I',topic:'Hàm số',type:'mcq',points:.25,targets:[1,0,0,0],requirements:['Biết','Hiểu','Vận dụng']},{chapter:'II',topic:'Xác suất',type:'mcq',points:.25,targets:[0,0,0,0]}],parts:{mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:6,points:.5},essay:{count:0,points:1}}});
test('phân bổ giữ số câu từng dạng, đủ 10 điểm và các yêu cầu',()=>{const m=model();distribute(m);const s=matrixSummary(m);assert.deepEqual(s.counts,{mcq:12,truefalse:4,short:6,essay:0});assert.equal(s.total,10);assert(m.rows.every(r=>r.targets.every(Number.isInteger)));assert.equal(m.rows.find(r=>r.topic==='Hàm số').requirements[0],'Biết');assert(generationRows(m).every(r=>r.targets.length===4));});
test('đối chiếu dùng mức dạng số, phát hiện thiếu câu và đổi điểm dù tổng điểm giữ nguyên',()=>{const m=model();distribute(m);const questions=generationRows(m).flatMap(r=>r.targets.flatMap((n,level)=>Array.from({length:n},()=>({topic:r.topic,type:r.type,level,points:r.points}))));assert.equal(compareMatrix(m,{questions}).ok,true);assert.equal(compareMatrix(m,{questions:questions.slice(1)}).ok,false);const changed=structuredClone(questions);changed[0].points+=.1;changed[1].points-=.1;assert.equal(compareMatrix(m,{questions:changed}).ok,false);});
test('phân bổ từ chối phạm vi trống, không làm mất dữ liệu gốc',()=>{const m=model();m.rows=[];assert.throws(()=>distribute(m),/Phạm vi/);assert.deepEqual(m.rows,[]);});
test('ma trận cũ thiếu loại câu vẫn giữ số câu, điểm và đặt lại bộ đếm cơ cấu',()=>{const m={id:'legacy',rows:[{topic:'Đọc biểu đồ',targets:[1,0,1],points:.25}],parts:{mcq:{count:0,points:.25}}};teachingHeader({teachingMatrices:[m]},'');assert.equal(m.rows[0].type,'mcq');assert.deepEqual(m.rows[0].targets,[1,0,1,0]);assert.equal(matrixSummary(m).counts.mcq,2);assert.equal(matrixSummary(m).total,.5);assert.equal(m.parts,undefined);});
test('tỉ lệ phải có ba số hợp lệ và cộng 100%, không tự sửa giá trị nhập sai',()=>{assert.equal(validateRatio([40,30,30]).valid,true);assert.equal(validateRatio([33.3,33.3,33.4]).valid,true);assert.equal(validateRatio([100,30,30]).message,'Ba mức đang cộng 160%, cần 100%.');for(const values of [[-1,51,50],[101,0,-1],['',50,50],[Infinity,0,0],[NaN,50,50],[50,50]])assert.equal(validateRatio(values).valid,false);});
test('trạng thái khớp kiểm tra cơ cấu số câu và điểm, không chỉ tổng 10 điểm',()=>{const m=model();distribute(m);assert.equal(structureMatches(m),true);m.parts.mcq.count++;assert.equal(matrixSummary(m).total,10);assert.equal(structureMatches(m),false);m.parts.mcq.count--;m.rows[0].points=.5;assert.equal(structureMatches(m),false);});
test('cơ cấu 11,5 điểm được cân về 10, giữ 23 câu và khớp 40/40/20',()=>{const m=model();m.ratio=[40,40,20];m.parts={mcq:{count:4,points:.25},truefalse:{count:5,points:1},short:{count:8,points:.5},essay:{count:6,points:.25}};const result=distribute(m),s=matrixSummary(m);assert(Math.abs(s.total-10)<1e-8);assert.deepEqual(s.counts,{mcq:4,truefalse:5,short:8,essay:6});assert.deepEqual(s.ratios.map(v=>Math.round(v*100)/100),[40,40,20]);assert.equal(result.adjusted,true);assert.equal(result.exact,true);assert.equal(structureMatches(m),true);});
test('cơ cấu mặc định tìm được tỉ lệ chính xác thay vì chia lần lượt bị lệch',()=>{for(const ratio of [[40,30,30],[40,40,20],[30,40,30]]){const m=model();m.ratio=ratio;const result=distribute(m);assert.equal(result.exact,true);assert.deepEqual(matrixSummary(m).ratios.map(v=>Math.round(v)),ratio);}});
test('không thể khớp tuyệt đối thì báo tỉ lệ gần nhất, giữ mục tiêu',()=>{const m=model();m.ratio=[33.3,33.3,33.4];m.parts={mcq:{count:10,points:1},truefalse:{count:0,points:1},short:{count:0,points:.5},essay:{count:0,points:1}};const result=distribute(m);assert.equal(result.exact,false);assert(result.notice.includes('không thể khớp chính xác'));assert.deepEqual(m.ratio,[33.3,33.3,33.4]);assert.equal(matrixSummary(m).total,10);assert.equal(structureMatches(m),false);});
test('cơ cấu không thể cân đúng 10 theo bước 0,05 thì không sửa mẫu',()=>{const m=model();m.parts={mcq:{count:3,points:1},truefalse:{count:0,points:1},short:{count:0,points:.5},essay:{count:0,points:1}};const original=structuredClone(m);assert.throws(()=>distribute(m),/Không thể giữ số câu/);assert.deepEqual(m,original);});
test('bản đặc tả gom theo chương/nội dung, giữ tổng câu và mã vị trí theo dạng',()=>{const m=model();distribute(m);const groups=specificationData(m);assert.equal(groups.length,2);assert.equal(groups.flatMap(g=>g.counts).flatMap(c=>Object.values(c)).reduce((a,n)=>a+n,0),22);const refs=groups.flatMap(g=>g.refs).flatMap(r=>r.mcq||[]);assert.equal(new Set(refs).size,12);assert(refs.includes('C1'));assert(refs.includes('C12'));assert(m.rows[0].requirements[0]==='Biết');});

test('cấu trúc đề tốt nghiệp THPT QĐ 764 đúng điểm từng môn và khóa 0 điểm các phần không có',()=>{
  assert.equal(GRADUATION_SUBJECTS.length,8);
  const expected={
    toan:{mcq:[12,.25],truefalse:[4,1],short:[6,.5],essay:[0,0]},
    vat_li:{mcq:[18,.25],truefalse:[4,1],short:[6,.25],essay:[0,0]},
    hoa_hoc:{mcq:[18,.25],truefalse:[4,1],short:[6,.25],essay:[0,0]},
    sinh_hoc:{mcq:[18,.25],truefalse:[4,1],short:[6,.25],essay:[0,0]},
    dia_li:{mcq:[18,.25],truefalse:[4,1],short:[6,.25],essay:[0,0]},
    lich_su:{mcq:[24,.25],truefalse:[4,1],short:[0,0],essay:[0,0]},
    gdktpl:{mcq:[24,.25],truefalse:[4,1],short:[0,0],essay:[0,0]},
    ngoai_ngu:{mcq:[40,.25],truefalse:[0,0],short:[0,0],essay:[0,0]},
  };
  for(const [subId,spec] of Object.entries(expected)){
    const m=model();
    applyGraduationSubject(m,subId,{redistribute:true});
    const s=matrixSummary(m);
    assert.equal(m.structure,'graduation');
    assert.equal(m.graduationSubject,subId);
    assert(Math.abs(s.total-10)<1e-6,`Tổng điểm ${subId} phải bằng 10`);
    for(const [type,[cnt,pts]] of Object.entries(spec)){
      assert.equal(s.counts[type],cnt,`${subId}.${type} phải có ${cnt} câu`);
      assert.equal(m.parts[type].count,cnt);
      assert.equal(m.parts[type].points,pts);
    }
    assert.equal(structureMatches(m),true,`${subId} phải khớp cấu trúc`);
  }
  // Lịch sử không có Trả lời ngắn và Tự luận -> cố thêm điểm/câu vào phần không có phải bị đánh dấu không khớp
  const hist=model();
  applyGraduationSubject(hist,'lich_su',{redistribute:true});
  assert.deepEqual(allowedTypesForMatrix(hist),['mcq','truefalse']);
  assert.equal(hist.rows.some(r=>r.type==='short'||r.type==='essay'),false);
  assert.match(structureName(hist),/Lịch sử.*6 - 4 điểm/);
  hist.rows.push({chapter:'I',topic:'Hàm số',type:'short',points:.5,targets:[1,0,0,0]});
  assert.equal(structureMatches(hist),false);

  // Phần CV 7991 giữ nguyên
  assert.deepEqual(presetParts('mixed'),{mcq:{count:12,points:.25},truefalse:{count:2,points:1},short:{count:4,points:.5},essay:{count:3,points:1}});
  assert.deepEqual(presetParts('no-short'),{mcq:{count:12,points:.25},truefalse:{count:4,points:1},short:{count:0,points:.5},essay:{count:3,points:1}});
});

test('kéo thả giữa các ô: giữ nguyên cấu trúc khi ở chế độ cố định và tự do mọi ô khi ở Cấu trúc tự do',()=>{
  const m=model();
  m.structure='graduation';
  m.graduationSubject='toan';
  distribute(m);
  const beforeCounts=structuredClone(matrixSummary(m).counts);
  const mcqIdx=m.rows.findIndex(r=>r.type==='mcq'&&r.targets.some(n=>n>0));
  const tfIdx=m.rows.findIndex(r=>r.type==='truefalse');
  const srcLvl=m.rows[mcqIdx].targets.findIndex(n=>n>0);
  const dstLvl=(srcLvl+1)%3;
  const origSrc=m.rows[mcqIdx].targets[srcLvl];
  const origDst=m.rows[mcqIdx].targets[dstLvl];

  // 1. Kéo thả giữa các mức độ khó trong cùng dạng câu (được phép, giữ nguyên cấu trúc điểm & số câu)
  const sameTypeRes=moveMatrixCell(m,{row:mcqIdx,level:srcLvl},{row:mcqIdx,level:dstLvl});
  assert.equal(sameTypeRes.ok,true);
  assert.deepEqual(matrixSummary(m).counts,beforeCounts);
  assert.equal(matrixSummary(m).total,10);
  if(origDst===0){
    assert.equal(m.rows[mcqIdx].targets[srcLvl],0);
    assert.equal(m.rows[mcqIdx].targets[dstLvl],origSrc);
  }else{
    assert.equal(m.rows[mcqIdx].targets[srcLvl],origDst);
    assert.equal(m.rows[mcqIdx].targets[dstLvl],origSrc);
  }

  // 2. Kéo thả sang dạng câu khác (Nhiều lựa chọn -> Đúng/Sai) bị CHẶN khi giữ cấu trúc cố định
  const blockedCheck=canDropMatrixCell(m,{row:mcqIdx,level:dstLvl},{row:tfIdx,level:0,type:'truefalse'});
  assert.equal(blockedCheck.ok,false);
  const blockedRes=moveMatrixCell(m,{row:mcqIdx,level:dstLvl},{row:tfIdx,level:0,type:'truefalse'});
  assert.equal(blockedRes.ok,false);
  assert.deepEqual(matrixSummary(m).counts,beforeCounts);

  // 3. Chuyển sang Cấu trúc tự do -> cho phép kéo thả tự do sang dạng câu khác (kể cả Tự luận chưa có dòng!)
  m.structure='free';
  const freeCheck=canDropMatrixCell(m,{row:mcqIdx,level:dstLvl},{row:mcqIdx,level:2,type:'essay'});
  assert.equal(freeCheck.ok,true);
  const movedCount=m.rows[mcqIdx].targets[dstLvl];
  const freeRes=moveMatrixCell(m,{row:mcqIdx,level:dstLvl},{row:mcqIdx,level:2,type:'essay'},{single:true});
  assert.equal(freeRes.ok,true);
  assert.equal(freeRes.createdRow,true);
  assert.equal(m.rows[mcqIdx].targets[dstLvl],movedCount-1);
  const essayRow=m.rows.find(r=>r.type==='essay');
  assert.ok(essayRow);
  assert.equal(essayRow.targets[2],1);
  assert.equal(m.parts.essay.count,1);
});

test('kéo thả tự do chuyển toàn bộ câu của 1 dòng sang dạng khác sẽ đổi tại chỗ (không nhân bản dòng) và không hoán đổi ngược số từ dòng khác về ô cũ',()=>{
  const m={
    structure:'free',
    ratio:[40,30,30],
    parts:{mcq:{count:4,points:.25},truefalse:{count:1,points:1},short:{count:0,points:.5},essay:{count:0,points:1}},
    rows:[
      {chapter:'I',topic:'Hàm số',type:'mcq',points:.25,targets:[4,0,0,0],requirements:['','','']},
      {chapter:'I',topic:'Hàm số',type:'truefalse',points:1,targets:[1,0,0,0],requirements:['','','']},
    ],
  };

  // 1. Kéo ô duy nhất (1 câu) của dòng Đúng/Sai sang cột Tự luận trên cùng dòng -> ĐỔI DẠNG TẠI CHỖ, vẫn chỉ có 2 dòng (không copy thành 3 dòng!)
  const convertRes=moveMatrixCell(m,{row:1,level:0},{row:1,level:2,type:'essay'});
  assert.equal(convertRes.ok,true);
  assert.equal(convertRes.convertedInPlace,true);
  assert.equal(convertRes.createdRow,false);
  assert.equal(m.rows.length,2);
  assert.equal(m.rows[1].type,'essay');
  assert.deepEqual(m.rows[1].targets,[0,0,1,0]);

  // 2. Kéo ô 1 câu ở Tự luận (row 1) thả vào ô gạch chéo Nhiều lựa chọn · Biết (nơi dòng 0 cùng chủ đề đang có 4 câu) -> CỘNG dồn 4+1=5 (KHÔNG đổi ngược 4 về ô cũ!) và dọn sạch dòng Tự luận rỗng
  const mergeRes=moveMatrixCell(m,{row:1,level:2},{row:1,level:0,type:'mcq'});
  assert.equal(mergeRes.ok,true);
  assert.equal(mergeRes.removedEmptyRow,true);
  assert.equal(m.rows.length,1);
  assert.equal(m.rows[0].type,'mcq');
  assert.deepEqual(m.rows[0].targets,[5,0,0,0]);
  assert.equal(m.parts.mcq.count,5);
  assert.equal(m.parts.essay.count,0);
});

test('ca biên: tỉ lệ sai khi chọn môn THPT vẫn lọc sạch dạng cấm, nhánh tự chọn chặn kéo xuyên nhánh, mức Vận dụng cao và Alt/Shift hoạt động chuẩn',()=>{
  // 1. Tỉ lệ lỗi (100/30/30) khi áp môn Lịch sử -> không crash và vẫn xóa sạch dòng Trả lời ngắn / Tự luận
  const badRatio=model();
  badRatio.ratio=[100,30,30];
  badRatio.rows.push({chapter:'II',topic:'Xác suất',type:'short',points:.5,targets:[2,0,0,0]});
  badRatio.rows.push({chapter:'II',topic:'Xác suất',type:'essay',points:1,targets:[1,0,0,0]});
  applyGraduationSubject(badRatio,'lich_su',{redistribute:true});
  assert.equal(badRatio.rows.some(r=>r.type==='short'||r.type==='essay'),false);
  assert.equal(badRatio.parts.short.points,0);
  assert.equal(badRatio.parts.essay.points,0);

  // 2. Kéo thả ở chế độ phân nhánh (Chung + KHMT/Ứng dụng) bị chặn nếu khác nhánh, cho phép trong cùng nhánh
  const branched={
    structure:'custom',
    ratio:[40,30,30],
    rows:[
      {chapter:'I',topic:'A',type:'mcq',choiceGroup:'KHMT',points:.25,targets:[2,1,0,0]},
      {chapter:'I',topic:'B',type:'mcq',choiceGroup:'Ứng dụng',points:.25,targets:[3,0,0,0]},
    ],
  };
  assert.equal(canDropMatrixCell(branched,{row:0,level:0},{row:1,level:1}).ok,false);
  const sameBranchMerge=moveMatrixCell(branched,{row:0,level:0},{row:0,level:1},{merge:true});
  assert.equal(sameBranchMerge.ok,true);
  assert.equal(sameBranchMerge.action,'merge');
  assert.deepEqual(branched.rows[0].targets,[0,3,0,0]);

  // 3. Kéo thả mức Vận dụng cao (level 3) & Alt (chuyển đúng 1 câu) & kéo ô 0 (bị từ chối) & thả đúng ô cũ (bị từ chối)
  const vdc={
    structure:'free',
    ratio:[40,30,30],
    parts:{mcq:{count:4,points:.25},truefalse:{count:0,points:1},short:{count:0,points:.5},essay:{count:0,points:1}},
    rows:[{chapter:'I',topic:'Hàm số',type:'mcq',points:.25,targets:[1,0,0,3]}],
  };
  assert.equal(canDropMatrixCell(vdc,{row:0,level:1},{row:0,level:2}).ok,false); // ô nguồn = 0
  assert.equal(canDropMatrixCell(vdc,{row:0,level:3},{row:0,level:3}).ok,false); // cùng 1 ô
  const singleMove=moveMatrixCell(vdc,{row:0,level:3},{row:0,level:2},{single:true});
  assert.equal(singleMove.ok,true);
  assert.deepEqual(vdc.rows[0].targets,[1,0,1,2]);

  // 4. distribute() ở chế độ free vẫn giữ structure === 'free'
  const freeBal=model();
  freeBal.structure='free';
  freeBal.parts={mcq:{count:4,points:.25},truefalse:{count:5,points:1},short:{count:8,points:.5},essay:{count:6,points:.25}};
  distribute(freeBal);
  assert.equal(freeBal.structure,'free');
  assert(Math.abs(matrixSummary(freeBal).total-10)<1e-6);
});

test('chọn cấu trúc không có trả lời ngắn thì chuyển hết câu trả lời ngắn đi', () => {
  const m={ratio:[40,30,30],structure:'graduation',parts:presetParts('graduation'),rows:[
    {chapter:'C1',topic:'T1',type:'mcq',points:.25,targets:[12,0,0,0],requirements:['','','']},
    {chapter:'C1',topic:'T2',type:'short',points:.5,targets:[6,0,0,0],requirements:['','','']},
  ]};
  const result=applyPresetStructure(m,'no-short');
  assert.equal(result.redistributed,true);
  assert.equal(m.rows.some(r=>r.type==='short'),false);
  const count=type=>m.rows.filter(r=>r.type===type).reduce((n,r)=>n+r.targets.reduce((a,b)=>a+b,0),0);
  assert.deepEqual([count('mcq'),count('truefalse'),count('essay')],[12,4,3]);
});

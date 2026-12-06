// Đơn vị nguyên 0,05 điểm để tránh tích lũy sai số trong bản xem trước.
export function balanceParts(parts){
 const result=structuredClone(parts||{}),entries=Object.entries(result).filter(([,p])=>p&&p.count>0);
 for(const p of Object.values(result)){
  if(!p||!Number.isInteger(p.count)||p.count<0||p.count>100)throw Error('Số câu cần là số nguyên 0–100; điểm mỗi câu theo bước 0,05.');
  if(p.count>0&&(!Number.isFinite(p.points)||p.points<=0||Math.abs(p.points*20-Math.round(p.points*20))>1e-6))throw Error('Số câu cần là số nguyên 0–100; điểm mỗi câu theo bước 0,05.');
 }
 const count=entries.reduce((n,[,p])=>n+p.count,0),before=entries.reduce((n,[,p])=>n+p.count*p.points,0);
 if(!count||count>200)throw Error('Cần từ 1 đến 200 câu để chia 10 điểm, tối thiểu 0,05 điểm/câu.');
 if(Math.abs(before-10)<1e-6)return {parts:result,adjusted:false,before};
 let dp=new Float64Array(201).fill(Infinity);dp[0]=0;
 const choices=[];
 for(const [,p] of entries){const next=new Float64Array(201).fill(Infinity),choice=new Int16Array(201).fill(-1),ideal=p.points*20*10/before;
  for(let sum=0;sum<=200;sum++)if(Number.isFinite(dp[sum]))for(let units=1;sum+units*p.count<=200;units++){
   const dest=sum+units*p.count,cost=dp[sum]+p.count*((units-ideal)/Math.max(ideal,1))**2;
   if(cost<next[dest]){next[dest]=cost;choice[dest]=units;}
  }choices.push(choice);dp=next;
 }
 if(!Number.isFinite(dp[200]))throw Error('Không thể giữ số câu từng dạng và chia đúng 10 điểm theo bước 0,05. Hãy đổi số câu trong Cấu trúc. Ma trận chưa bị thay đổi.');
 let sum=200;for(let k=entries.length-1;k>=0;k--){const p=entries[k][1],units=choices[k][sum];p.points=units/20;sum-=units*p.count;}
 return {parts:result,adjusted:true,before};
}

export function allocateLevels(parts,ratio){
 const items=Object.entries(parts||{}).flatMap(([type,p])=>p&&p.count>0?Array.from({length:p.count},(_,ordinal)=>({type,ordinal,units:Math.round((Number(p.points)||0)*20)})):[]);
 const width=201,size=width*width,choices=[];
 let reachable=new Uint8Array(size);reachable[0]=1;
 let prefix=0;
 for(const item of items){const next=new Uint8Array(size),choice=new Int8Array(size).fill(-1),p=item.units;
  for(let b=0;b<=prefix;b++)for(let h=0;h<=prefix-b;h++){
   const index=b*width+h;if(!reachable[index])continue;
   for(let level=0;level<3;level++){const nb=b+(level===0?p:0),nh=h+(level===1?p:0);if(nb>200||nh>200)continue;const dest=nb*width+nh;if(!next[dest]){next[dest]=1;choice[dest]=level;}}
  }prefix+=p;choices.push(choice);reachable=next;
 }
 if(prefix!==200)throw Error('Cơ cấu cần đủ 10 điểm trước khi chia mức độ.');
 const rawRatio=Array.isArray(ratio)?ratio.map(v=>Number(v)||0):[40,30,30];
 const foldedRatio=rawRatio.length>=4?[rawRatio[0],rawRatio[1],rawRatio[2]+rawRatio[3]]:[rawRatio[0]||0,rawRatio[1]||0,rawRatio[2]||0];
 const target=foldedRatio.map(v=>v*2);let best=-1,cost=Infinity;
 for(let b=0;b<=200;b++)for(let h=0;h<=200-b;h++){const index=b*width+h;if(!reachable[index])continue;const v=200-b-h,delta=(b-target[0])**2+(h-target[1])**2+(v-target[2])**2;if(delta<cost-1e-9){best=index;cost=delta;}}
 if(best<0)throw Error('Chưa tìm được cách chia mức độ.');
 const totals=[Math.floor(best/width),best%width,200-Math.floor(best/width)-best%width];
 let b=totals[0],h=totals[1];
 for(let k=items.length-1;k>=0;k--){const level=choices[k][b*width+h];items[k].level=level;if(level===0)b-=items[k].units;if(level===1)h-=items[k].units;}
 return {items,ratios:totals.map(n=>n/2),exact:cost<1e-9};
}

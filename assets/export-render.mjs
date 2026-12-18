import katex from './katex/katex.mjs';
import './katex/contrib/mhchem.mjs';
import {renderFigure} from '../assets/ui/geometry.js';
import {dataChartSVG} from '../assets/ui/core.js';

// Chỉ trình bày dữ liệu do Python chọn; không gọi mạng hoặc dịch vụ AI.
export async function renderExportAssets(input){
 const math={};for(const latex of input.math||[]){
  const template=document.createElement('template');
  template.innerHTML=katex.renderToString(latex,{output:'mathml',throwOnError:true,trust:false,strict:'ignore',maxExpand:1000,maxSize:40});
  const mathEl=template.content.querySelector('math');
  math[latex]=mathEl?new XMLSerializer().serializeToString(mathEl):'';
 }
 const figures=[];for(const spec of input.figures||[]){
  const raw=spec.dataChart?dataChartSVG(spec.dataChart):renderFigure(spec);
  const box=raw.match(/viewBox="\s*(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s*"/);
  if(!box||Number(box[3])<=0||Number(box[4])<=0)throw Error('Kích thước hình chưa hợp lệ.');
  const svg=raw.replace('<svg ',`<svg width="${box[3]}" height="${box[4]}" `),url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  try{
   const image=new Image();image.src=url;await image.decode();
   if(!image.width||!image.height)throw Error('Kích thước hình chưa hợp lệ.');
   const scale=Math.min(960/image.width,1600/image.height);
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
   if(!canvas.width||!canvas.height||canvas.width>960||canvas.height>1600)throw Error('Kích thước hình chưa hợp lệ.');
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không khởi tạo được ngữ cảnh vẽ.');
   ctx.drawImage(image,0,0,canvas.width,canvas.height);figures.push({svg,png:canvas.toDataURL('image/png')});
  }finally{URL.revokeObjectURL(url);}
 }
 return {math,figures};
}

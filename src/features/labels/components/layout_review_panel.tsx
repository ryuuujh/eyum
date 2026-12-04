'use client';
import {useState} from 'react';
import type {MappedProduct} from '../adapters/product_api';
import type {OutputModel} from '../services/label_output';
import {review_layout,layout_rules} from '../services/layout_review';
export function LayoutReviewPanel({product,output}:{product:MappedProduct;output:OutputModel}) {
 const [pt,setPt]=useState(10);
 const [measured,setMeasured]=useState<ReturnType<typeof review_layout>|null>(null);
 const result=measured??review_layout(product,output,undefined,pt);
 const run=()=>{
  const ctx=document.createElement('canvas').getContext('2d');
  setMeasured(review_layout(product,output,ctx?(text,size)=>{
   ctx.font=`${size}pt Arial, sans-serif`;
   const m=ctx.measureText(text);
   return {width_mm:m.width*25.4/96,height_mm:(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)*25.4/96};
  }:undefined,pt));
 };
 return <section><h3>실제 부착 면적 및 가독성 검토</h3>
 <p>포장 치수(등록 참고값): {result.package_size?JSON.stringify(result.package_size)+' '+result.package_unit:'미확인'}</p>
 <p>최대 표면 면적: 미확인 · 부착 면적과 구분</p>
 <p>부착 면적: {result.dimensions?`${result.dimensions.width_mm} × ${result.dimensions.height_mm} mm`:'미확인'}</p>
 <p>일반 x-height 검토 기준: {result.target_x_mm} mm ({result.country==='fr'?'EU 일반 기준 · 소형 예외 미적용':'자체 목표 · 법정 최소치 아님'})</p>
 <p><a href={layout_rules[result.country].url} target="_blank" rel="noreferrer">{layout_rules[result.country].reference}</a></p>
 <label>검토 글자 크기(pt) <input type="number" min="1" max="72" step="0.5" value={pt} onChange={e=>{setPt(Number(e.target.value));setMeasured(null);}} /></label>
 <p>Arial/sans-serif 브라우저 측정 · 글꼴 내장 및 실제 인쇄 검증 아님 · 여백 2 mm · 줄 추가 간격 0.7 mm</p>
 <button type="button" onClick={run}>가독성 및 배치 검토</button>
 <p>측정 x-height: {result.x_mm===null?'미측정':`${result.x_mm.toFixed(3)} mm`} / 예상 사용 높이: {result.used_height_mm===null?'미측정':`${result.used_height_mm.toFixed(2)} mm`}</p>
 <p>배치: {result.fit==='overflow'?'공간 부족':result.fit==='fits_candidate'?'검토 후보 수용 가능 · 최종 미확정':'보류'}</p>
 <ul>{result.reasons.map(r=><li key={r}>{r}</li>)}</ul></section>;
}

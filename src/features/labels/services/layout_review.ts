import type { OutputModel } from './label_output';
import type { MappedProduct } from '../adapters/product_api';
// 법령 기준과 자체 검토 목표는 분리한다. 최종 인쇄 승인은 이 서비스의 범위가 아니다.
export const layout_rules = {
 fr: { reference:'EU 1169/2011 제13조 및 부속서 IV', url:'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02011R1169-20250401#art_13', general_x_mm:1.2, small_x_mm:0.9 },
 sg: { reference:'SFA 식품 표시 가이드 · 2026-01-30 개정', url:'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food', internal_x_mm:1.5 },
};
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function minimum_x(country:'fr'|'sg', confirmed_largest_surface_cm2:number|null) {
 return country==='fr' ? (positive(confirmed_largest_surface_cm2)&&confirmed_largest_surface_cm2<80?0.9:1.2):null;
}
export type Measure = (text:string,pt:number)=>{width_mm:number;height_mm:number};
export function review_layout(product:MappedProduct, output:OutputModel, measure?:Measure, pt=10) {
 if(output.draft.source_signature!==JSON.stringify(product.source))throw new Error('규격 검토 원자료 불일치');
 const country=output.draft.country, pack=output.draft.pack;
 const reasons:string[]=[];
 // 포장 형상·최대 표면 확인 계약이 없어 치수만으로 소형 예외를 확정하지 않는다.
 const package_size=pack==='unit'?product.packs.unit.size_mm:product.packs.outer.size_cm;
 const package_unit=pack==='unit'?'mm':'cm';
 const largest_surface_cm2=null;
 const legal_x_mm=minimum_x(country,largest_surface_cm2);
 const target_x_mm=legal_x_mm??layout_rules.sg.internal_x_mm;
 const dimensions=output.dimension_state==='confirmed'&&output.dimensions&&positive(output.dimensions.width_mm)&&positive(output.dimensions.height_mm)?output.dimensions:null;
 if(!dimensions)reasons.push('확인된 라벨 부착 너비·높이 필요');
 reasons.push('포장 형상·최대 표면 면적 및 부착 위치 확인 필요');
 if(country==='fr')reasons.push('순내용량 숫자 높이·동일 시야 및 소형 포장 예외 별도 검토 필요');
 else reasons.push('1.5 mm는 자체 x-height 목표이며 법정 최소치가 아님 · SFA 가이드: 2026-01-30부터 1.5 mm 최소 크기 삭제, 명확한 가독성 필요 · 개별 표시 조건 확인 필요');
 // 12/10: SFA 가이드(C.1 Date-marking): 기한 표시 대상 식품(표 3)의 날짜는 영구 표시하고 글자 높이 3 mm 이상. 이 식품이 표 3에 해당하는지는 자동 판정하지 않는다(확인 필요).
 if(country==='sg')reasons.push('SG 기한 표시 대상 식품(SFA 가이드 표 3)은 날짜 글자 높이 3 mm 이상 필요 · 해당 여부 확인 필요');
 const margin_mm=2, line_gap_mm=0.7;
 const width=dimensions?dimensions.width_mm-2*margin_mm:0;
 const height=dimensions?dimensions.height_mm-2*margin_mm:0;
 const valid_pt=positive(pt)&&pt<=72;
 if(!valid_pt)reasons.push('글자 크기 설정 오류');
 const lines:string[]=[];
 let x_mm:number|null=null, used_height_mm:number|null=null, fit:'unknown'|'fits_candidate'|'overflow'='unknown';
 if(!measure)reasons.push('브라우저 글꼴 측정 필요');
 if(measure&&valid_pt){
  try {
   const metric=(s:string)=>{const m=measure(s,pt);if(!Number.isFinite(m.width_mm)||m.width_mm<0||!Number.isFinite(m.height_mm)||m.height_mm<0)throw new Error('측정 실패');return m;};
   x_mm=metric('x').height_mm;if(!positive(x_mm))throw new Error('x-height 측정 실패');
   if(x_mm<target_x_mm)reasons.push('글자 높이가 검토 기준 미달 · 자동 축소 금지');
   if(dimensions){
    if(width<=0||height<=0){fit='overflow';}
    else {
     let too_wide=false;
     const placeholder=country==='fr'?'[À vérifier]':'[To verify]';
     const texts=output.draft.rows.flatMap(r=>r.key==='nutrition'?[r.title,...output.nutrition.rows.map(n=>`${n.name}: ${n.value??placeholder}`)]:[r.title, r.text||placeholder]);
     for(const text of texts)for(const paragraph of text.split(/\r?\n/)){
      let line='';for(const word of paragraph.split(/\s+/).filter(Boolean)){
       if(metric(word).width_mm>width)too_wide=true;
       const next=line?`${line} ${word}`:word;
       if(line&&metric(next).width_mm>width){lines.push(line);line=word;}else line=next;
      }lines.push(line);
     }
     used_height_mm=lines.reduce((sum,line)=>sum+Math.max(pt*25.4/72,metric(line).height_mm)+line_gap_mm,0);
     fit=too_wide||used_height_mm>height?'overflow':'fits_candidate';
    }
    if(fit==='overflow')reasons.push('배치 공간 부족 · 글자 자동 축소 및 문구 삭제 금지');
   }
  }catch{ x_mm=null;used_height_mm=null;fit='unknown';lines.length=0;reasons.push('글꼴 측정 실패 · 검토 보류'); }
 }
 reasons.push('최종 문구·글꼴 내장·실제 인쇄 및 PDF 검증 전 출력 보류');
 return {country,pack,package_size,package_unit,largest_surface_cm2,dimensions,legal_x_mm,target_x_mm,pt,margin_mm,line_gap_mm,x_mm,used_height_mm,fit,lines,reasons,print_ready:false as const,legal_approval:false as const};
}

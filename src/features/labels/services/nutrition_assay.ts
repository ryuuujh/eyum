import type { review_nutrition } from './nutrition_review';
import type { CountryCheck } from './nutrition_claims';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { reference_labels as labels, reference_unit } from './nutrition_reference.ts';

// 판매 상태가 같은 완제품의 반올림 전 분석 수치만 선택적으로 대조한다.
// 표시 허용오차 판정이 아니며, 시험 결과로 등록 원자료를 바꾸지 않는다.
type Key=keyof typeof labels;
export type Assay=Partial<Record<Key,string>>;
const keys=Object.keys(labels) as Key[];
export function nutrition_assay(country:LabelCountry,n:ReturnType<typeof review_nutrition>,assay?:Assay){
  const errors:string[]=[],checks:CountryCheck[]=[];
  const fields=keys.map(key=>{
    const value=assay?.[key];
    const text=typeof value==='string'?value:'';
    const unit=reference_unit(key);
    const label=labels[key], reference=n.unrounded?.[key];
    const computed=Number.isFinite(reference)&&reference!==null?reference:null;
    const amount=Number(text.trim());
    const entered=value!==undefined&&(typeof value!=='string'||text.trim()!=='');
    if(entered){
      const title='시험성적서 '+label;
      if(!/^(?:\d+|\d*\.\d+)$/.test(text.trim())||!Number.isFinite(amount))
        errors.push(title+' 값은 0 이상의 숫자로 입력하세요.');
      else if(n.basis==='mixed'||computed===null)
        errors.push(title+' 대조 불가 · 제품 관리에서 동일한 기준량의 수치를 확인하세요.');
      else if(Math.abs(amount-computed)>Number.EPSILON*16*Math.max(1,amount,computed))
        errors.push(title+' '+amount+' '+unit+'과 구성품 계산값 '+computed+' '+unit+'이 다릅니다. 제품 관리의 기준량과 원자료를 확인하세요.');
    }
    return {key,label,unit,text,computed,entered};
  });
  const filled=fields.filter(f=>f.entered);
  if(filled.length)checks.push({id:'assay_basis',row:'nutrition',title:'완제품 시험성적서 대조',
    label:'해당 생산분의 조제 상태·기준량·분석 단위가 같으며 입력한 '+filled.map(f=>f.label).join('·')+' 수치를 원본과 대조했습니다.',
    basis:country==='fr'?'EU 1169/2011 제31조':'HPB 영양표시 가이드',
    url:country==='fr'?eurlex_html(eu_doc.eu_1169_consolidated)+'#art_31':source_urls.hpb_nutrition_labelling});
  return {fields,errors,checks,signature:filled.map(f=>[f.key,f.text,f.computed])};
}

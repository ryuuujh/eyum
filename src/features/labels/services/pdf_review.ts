import type { OutputModel } from './label_output';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { row_meaning_plain, row_untranslated } from './meaning_display.ts';

export type PdfMode = 'review' | 'proof';
export type PdfLine = { text: string; x: number; y: number };
export type PdfPlan = { width: number; height: number; pt: number; pages: PdfLine[][] };
const positive=(n:number)=>Number.isFinite(n)&&n>0;
export function print_blockers(output:OutputModel):string[] {
 const reasons=['최종 법적 승인 및 실제 인쇄 검증 미완료'];
 if(output.dimension_state!=='confirmed'||!output.dimensions)reasons.push('확인된 라벨 부착 치수 필요');
 if(output.draft.rows.some(r=>!r.text.trim()||r.status==='pending'))reasons.push('미확인 표시 문구 존재');
 if(output.nutrition.rows.some(r=>r.value===null))reasons.push('미확인 영양성분 존재');
 return reasons;
}
export function review_text(output:OutputModel):string[] {
 const d=output.draft;
 return [
  `국가: ${d.country==='fr'?'프랑스':'싱가포르'} / 포장: ${d.pack==='unit'?'개별포장':'외박스'}`,
  `부착 치수: ${output.dimensions?`${output.dimensions.width_mm} × ${output.dimensions.height_mm} mm`:'미확인'}`,
  `근거 버전: ${output.evidence_revision}`,
  ...(output.production?[`생산분: ${output.production.input.batch_id} / 수출 건: ${output.production.input.export_id}`]:[]),
  '라벨 문구 및 검토 상태',
  ...d.rows.flatMap(r=>[`${r.label_ko} / ${r.title}`,r.text||'미입력 / 확인 필요',`한국어 뜻: ${row_meaning_plain(r)??'미확인'}`,`상태: ${r.status==='candidate'?'검토 후보':r.status==='edited'?'사용자 수정':'보류'}${row_untranslated(r)?' · 번역 필요(미번역 원문)':''} / ${r.reason}`,...(r.mock_translation?[`모의 번역 원문: ${r.mock_translation.source_text} / ${r.mock_translation.source_field}`]:[])]),
  `${output.nutrition.title} / ${output.nutrition.basis}`,
  ...output.nutrition.rows.map(r=>`${r.name} (${r.ko}): ${r.value??'미확인'}`),
  ...output.review.groups.flatMap(g=>[g.title,...g.reasons]),
  '국가별 법령 근거 (일부 보존 자료 · 최신성 미확정)',
  ...output.evidence.checks.flatMap(c=>[`${c.topic}: ${c.reason} (${c.reference})`,...c.sources.flatMap(s=>[`${s.institution} / ${s.law} / ${s.ref} / ${s.version}`,s.summary_ko,s.url])]),
  '실제 부착용 출력 보류 사유',...print_blockers(output)
 ];
}
export function proof_text(output:OutputModel):string[] {
 const d=output.draft, missing=d.country==='fr'?'[À vérifier]':'[To verify]';
 return d.rows.flatMap(r=>r.key==='nutrition'?[`${output.nutrition.title} / ${output.nutrition.basis}`,...output.nutrition.rows.map(n=>`${n.name}: ${n.value??missing}`)]:[r.title,r.text||missing]);
}
export function plan_pdf(output:OutputModel,mode:PdfMode,measure:(text:string,pt:number)=>number,pt=10):PdfPlan {
 if(!positive(pt)||pt>72)throw Error('글자 크기 오류');
 const dims=mode==='review'?{width_mm:210,height_mm:297}:output.dimension_state==='confirmed'?output.dimensions:null;
 if(!dims||!positive(dims.width_mm)||!positive(dims.height_mm)||dims.width_mm>5080||dims.height_mm>5080)throw Error('확인된 PDF 규격 필요');
 const width=dims.width_mm,height=dims.height_mm,margin=mode==='review'?12:2;
 const step=pt*25.4/72*1.5+0.7, available=width-2*margin;
 const header=mode==='review'?'검토용 PDF · 실제 부착 금지':output.draft.country==='fr'?'BROUILLON - NE PAS UTILISER':'DRAFT - NOT FOR USE';
 const metric=(s:string)=>{const n=measure(s,pt);if(!Number.isFinite(n)||n<0)throw Error('PDF 글꼴 측정 실패');return n;};
 if(available<=0||height<2*margin+2*step||metric(header)>available)throw Error('PDF 표시 공간 부족');
 const pages:PdfLine[][]=[];let page:PdfLine[]=[],y=0;
 const start=()=>{page=[];pages.push(page);y=margin+step;page.push({text:header,x:margin,y});y+=step;};start();
 const add=(text:string)=>{if(y>height-margin-step/3){if(mode==='proof')throw Error('실규격 검토본 공간 부족 · 자동 축소 금지');start();}page.push({text,x:margin,y});y+=step;};
 for(const text of mode==='review'?review_text(output):proof_text(output))for(const paragraph of text.split(/\r\n|\r|\n/)){
  // 긴 URL·단어도 누락하지 않고 문자 경계에서 줄바꿈한다.
  let line='';for(const ch of paragraph){if(metric(ch)>available)throw Error('문자 폭이 PDF 영역을 초과');if(line&&metric(line+ch)>available){add(line);line=ch;}else line+=ch;}if(line||!paragraph)add(line);
 }
 return {width,height,pt,pages};
}

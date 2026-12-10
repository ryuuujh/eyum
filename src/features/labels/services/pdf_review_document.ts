import type {OutputModel} from './label_output';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import {print_blockers} from './pdf_review.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { row_meaning_plain, row_untranslated } from './meaning_display.ts';

// 모든 원자료를 텍스트로 이스케이프하며 법령 링크는 HTTPS만 허용한다.
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const p=(value:unknown)=>`<p>${esc(value)}</p>`;
const list=(values:string[])=>`<ul>${values.map(v=>`<li>${esc(v)}</li>`).join('')}</ul>`;
const link=(url:string)=>{try{const u=new URL(url);if(u.protocol==='https:')return `<a href="${esc(u.href)}">${esc(url)}</a>`;}catch{/* 잘못된 주소는 텍스트로만 표시 */}return esc(url);};
export const review_print_css=`
@page {size:A4 portrait;margin:16mm 13mm 17mm;@top-center{content:"E:YUM | 검토용 · 실제 부착 금지";font:9pt Arial,sans-serif;color:#333}@bottom-center{content:"검토용 · 실제 부착 금지 | " counter(page) " / " counter(pages);font:9pt Arial,sans-serif;color:#333}}
*{box-sizing:border-box}body{font:10pt/1.45 Arial,'Malgun Gothic',sans-serif;color:#172b32;margin:0;overflow-wrap:anywhere}h1{font-size:19pt;margin:0 0 5mm}h2{font-size:13pt;border-bottom:1px solid #526d68;padding-bottom:2mm;margin:5mm 0 2mm;break-after:avoid}h3{font-size:10.5pt;margin:0 0 1mm;break-after:avoid}p{margin:0 0 1.4mm;white-space:pre-wrap}li{margin:0 0 1mm}ul{padding-left:5mm;margin:1mm 0 3mm}.meta,.entry,.source,.group{border:1px solid #a8b5b5;padding:2.5mm;margin:0 0 2mm;break-inside:avoid}.value{font-size:11pt;font-weight:bold}.detail{color:#35464d;font-size:9pt}.warning{font-weight:bold;color:#7c310b}.source a{color:#164b80;text-decoration:underline;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:0 0 3mm;break-inside:avoid}thead{display:table-header-group}th,td{border:1px solid #839795;padding:2mm;text-align:left;vertical-align:top}tr{break-inside:avoid}th{font-weight:bold}button{margin:0 0 3mm;padding:2mm 4mm}@media screen{body{max-width:184mm;margin:12mm auto;padding:0 3mm}}@media print{button{display:none}body{margin:0}}
`;
export function review_document_html(output:OutputModel):string {
 const d=output.draft;
 const sources=new Map<string,{id:number;source:OutputModel['evidence']['checks'][number]['sources'][number]}>();
 const checks=output.evidence.checks.map(c=>{
  const ids=c.sources.map(s=>{const key=JSON.stringify(s);let entry=sources.get(key);if(!entry){entry={id:sources.size+1,source:s};sources.set(key,entry);}return entry.id;});
  return `<article class="entry"><h3>${esc(c.topic)}</h3>${p(c.reason)}${p(c.reference)}${p(ids.length?`보존 근거: ${ids.map(id=>`[${id}]`).join(', ')}`:'해당 조항 보존 근거 미확보')}${p(c.note)}</article>`;
 });
 return `<h1>검토용 PDF · 실제 부착 금지</h1><section class="meta">${p(`국가: ${d.country==='fr'?'프랑스':'싱가포르'} / 포장: ${d.pack==='unit'?'개별포장':'외박스'}`)}${p(`부착 치수: ${output.dimension_state==='confirmed'&&output.dimensions?`${output.dimensions.width_mm} × ${output.dimensions.height_mm} mm`:'미확인'}`)}${p(`근거 버전: ${output.evidence_revision}`)}${output.production?p(`생산분: ${output.production.input.batch_id} / 수출 건: ${output.production.input.export_id}`):''}<p class="warning">최종 법적 적합성 및 실제 인쇄 미승인</p></section>
 <h2>1. 라벨 문구 및 검토 상태</h2>${d.rows.map(r=>`<article class="entry"><h3>${esc(r.label_ko)} / ${esc(r.title)}</h3><p class="value">${esc(r.text||'미입력 / 확인 필요')}</p><p class="detail">한국어 뜻: ${esc(row_meaning_plain(r)??'미확인')}</p><p class="detail">상태: ${esc((r.status==='candidate'?'검토 후보':r.status==='edited'?'사용자 수정':'보류')+(row_untranslated(r)?' · 번역 필요(미번역 원문)':''))} / ${esc(r.reason)}</p>${r.mock_translation?p(`모의 번역 원문: ${r.mock_translation.source_text} / ${r.mock_translation.source_field}`):''}</article>`).join('')}
 <h2>2. ${esc(output.nutrition.title)} / ${esc(output.nutrition.basis)}</h2><table><thead><tr><th>현지어 항목</th><th>한국어</th><th>값</th></tr></thead><tbody>${output.nutrition.rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.ko)}</td><td>${esc(r.value??'미확인')}</td></tr>`).join('')}</tbody></table>
 <h2>3. 검토 사항</h2>${output.review.groups.map(g=>`<article class="group"><h3>${esc(g.title)}</h3>${list(g.reasons)}</article>`).join('')}
 <h2>4. 국가별 법령 검토 조건</h2>${checks.join('')}<h2>5. 공식 법령 보존 근거 (최신성 미확정)</h2>${[...sources.values()].map(({id,source:s})=>`<article class="source"><h3>[${id}] ${esc(s.institution)} / ${esc(s.law)} / ${esc(s.ref)}</h3>${p(`보존 버전: ${s.version} · 최신성 미확정`)}${p(s.summary_ko)}<p>${link(s.url)}</p></article>`).join('')}
 <h2>6. 실제 부착용 출력 보류 사유</h2>${list(print_blockers(output))}`;
}

'use client';
import {useState} from 'react';
import type {OutputModel} from '../services/label_output';
import {review_document_html,review_print_css} from '../services/pdf_review_document';
import {plan_pdf,print_blockers,review_text,proof_text,type PdfMode} from '../services/pdf_review';

export function PdfReviewPanel({output}:{output:OutputModel}) {
 const [font,setFont]=useState<File|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 // 브라우저 검토 인쇄는 운영체제 글꼴을 활용한다. HTML 생성 서비스에서 원자료를 모두 이스케이프한다.
 const print_review=()=>{
  const win=window.open('','_blank');if(!win){setMessage('팝업 허용 후 다시 시도해 주세요.');return;}
  const doc=win.document;doc.title='EYUM A4 검토용 - 실제 부착 금지';
  const style=doc.createElement('style');style.textContent=review_print_css;doc.head.append(style);
  const button=doc.createElement('button');button.textContent='인쇄 / PDF로 저장';button.onclick=()=>win.print();doc.body.append(button);
  const content=doc.createElement('main');content.innerHTML=review_document_html(output);doc.body.append(content);
  win.opener=null;setMessage('검토용 새 창에서 PDF로 저장을 선택하고 브라우저 기본 머리글/바닥글을 해제하세요. 검토용 문서 자체의 경고와 페이지 번호는 유지됩니다.');
 };
 const download=async(mode:PdfMode)=>{
  if(busy)return;setBusy(true);setMessage('');
  try{
   if(!font)throw Error('직접 다운로드에는 사용 및 PDF 내장이 허용된 TTF 글꼴을 선택해야 합니다.');
   if(!/\.ttf$/i.test(font.name)||font.size>25*1024*1024)throw Error('25MB 이하 TTF 글꼴만 지원합니다.');
   const {jsPDF}=await import('jspdf');
   const bytes=new Uint8Array(await font.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   const dims=mode==='review'?{width_mm:210,height_mm:297}:output.dimension_state==='confirmed'?output.dimensions:null;
   if(!dims||![dims.width_mm,dims.height_mm].every(n=>Number.isFinite(n)&&n>0&&n<=5080))throw Error('확인된 PDF 규격 필요');
   const pdf=new jsPDF({unit:'mm',format:[dims.width_mm,dims.height_mm],orientation:dims.width_mm>dims.height_mm?'landscape':'portrait',putOnlyUsedFonts:true});
   pdf.addFileToVFS('label-review.ttf',btoa(binary));pdf.addFont('label-review.ttf','LabelReview','normal');pdf.setFont('LabelReview','normal');
   // jsPDF TTF 글리프 조회가 불가능하거나 누락된 경우 깨진 문자를 출력하지 않는다.
   const meta=(pdf.getFont() as unknown as {metadata?:{characterToGlyph?:(code:number)=>number}}).metadata;
   if(typeof meta?.characterToGlyph!=='function')throw Error('선택 글꼴의 문자 지원을 검증할 수 없습니다.');
   const text=(mode==='review'?['검토용 PDF · 실제 부착 금지',...review_text(output)]:[output.draft.country==='fr'?'BROUILLON - NE PAS UTILISER':'DRAFT - NOT FOR USE',...proof_text(output)]).join('\n');
   for(const ch of new Set(text)){if(/[\r\n\t]/.test(ch))continue;const cp=ch.codePointAt(0)!;if(cp>0xffff||!meta.characterToGlyph(cp))throw Error(`글꼴 미지원 문자: ${ch} · 다른 TTF를 선택하세요.`);}
   const plan=plan_pdf(output,mode,(s,pt)=>{pdf.setFontSize(pt);return pdf.getTextWidth(s);});
   pdf.setFontSize(plan.pt);
   for(let i=0;i<plan.pages.length;i++){
    if(i)pdf.addPage([plan.width,plan.height],plan.width>plan.height?'landscape':'portrait');
    if(Math.abs(pdf.internal.pageSize.getWidth()-plan.width)>0.01||Math.abs(pdf.internal.pageSize.getHeight()-plan.height)>0.01)throw Error('PDF 페이지 치수 불일치');
    for(const line of plan.pages[i])pdf.text(line.text,line.x,line.y);
   }
   pdf.save(`EYUM_${output.draft.country}_${output.draft.pack}_${mode==='review'?'A4_REVIEW':'SIZE_PROOF_NOT_FOR_USE'}.pdf`);
   setMessage('검토용 PDF 생성 요청 완료 · 다운로드 파일의 문자와 치수를 확인하세요.');
  }catch(error){setMessage(error instanceof Error?error.message:'PDF 생성 실패');}finally{setBusy(false);}
 };
 return <section><h3>PDF 검토본 생성</h3>
 <button type="button" onClick={print_review}>A4 검토용 인쇄 / PDF 저장</button>
 {/* 최종 정리(12/3): 직접 다운로드 기능은 유지하고, TTF 선택과 두 버튼을 한 접힘 영역으로 묶었다. */}
 <details><summary>PDF 직접 다운로드 (TTF 글꼴 파일 필요)</summary>
 <p><label>직접 다운로드용 TTF (사용 및 PDF 내장 권한 확인) <input type="file" accept=".ttf" disabled={busy} onChange={e=>{setFont(e.target.files?.[0]??null);setMessage('');}}/></label></p>
 <button type="button" disabled={busy||!font} onClick={()=>void download('review')}>A4 검토용 PDF 다운로드</button>{' '}
 <button type="button" disabled={busy||!font||output.dimension_state!=='confirmed'||!output.dimensions} onClick={()=>void download('proof')}>실규격 검토용 PDF 다운로드</button>
 </details>
 <p>실제 부착용 PDF: 출력 보류</p><ul>{print_blockers(output).map(r=><li key={r}>{r}</li>)}</ul>
 {message&&<p role="status">{message}</p>}</section>;
}

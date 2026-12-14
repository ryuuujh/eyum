import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
// 원본과 수정본은 별개 스냅샷. 메모리 전용으로 기업 데이터를 브라우저/공유 DB에 쓰지 않는다.
// 12/4(PR #26 의견 2): area_input = 저장 당시 부착 면적 입력칸 값(빈칸 포함). 선택 필드라 예전 저장본에는 없고, 없으면 임의로 복원하지 않고 출력 치수(dimensions)만 쓴다.
// 12/7: parts = 실규격 PDF의 A(제품 정보)·B(영양정보) 분리 출력 면적 입력칸 값(선택, 예전 저장본에는 없음).
export type AreaPartInput = { w:string; h:string };
export type AreaInput = { w:string; h:string; compact?:boolean; parts?:{ info:AreaPartInput; nutrition:AreaPartInput } };
export type SavedDraft = { schema_version:1; key:string; original:LabelDraft; current:OutputModel; saved_at:string; area_input?:AreaInput };
function assert_pair(original:LabelDraft, current:LabelDraft) {
 if(original.edited || original.rows.some(r=>r.status==='edited') || original.key!==current.key || original.country!==current.country || original.pack!==current.pack || original.source_signature!==current.source_signature || original.production_signature!==current.production_signature) throw new Error('원본·수정본 불일치');
 if(original.rows.length!==current.rows.length || new Set(original.rows.map(r=>r.key)).size!==original.rows.length) throw new Error('라벨 행 불일치');
 for(let i=0;i<original.rows.length;i++) {
  const a=original.rows[i],b=current.rows[i];
  if(a.key!==b.key || a.title!==b.title || a.label_ko!==b.label_ko || (a.text!==b.text && b.status!=='edited') || (b.status==='edited' && (!current.edited || b.meaning!==null))) throw new Error('수정 행 상태 불일치');
 }
}
export function make_saved_draft(original:LabelDraft,current:OutputModel,now:Date,area_input?:AreaInput):SavedDraft {
 assert_pair(original,current.draft);
 if(current.schema_version!==1 || current.legal_approval!==false || current.print_ready!==false) throw new Error('검토용 출력 상태 불일치');
 return structuredClone({schema_version:1,key:original.key,original,current,saved_at:now.toISOString(),...(area_input?{area_input:{w:String(area_input.w),h:String(area_input.h),...(area_input.compact===true?{compact:true}:{}),...(area_input.parts?{parts:{info:{w:String(area_input.parts.info.w),h:String(area_input.parts.info.h)},nutrition:{w:String(area_input.parts.nutrition.w),h:String(area_input.parts.nutrition.h)}}}:{})}}:{})});
}
export function restore_draft(saved:SavedDraft, expected_key:string, latest_source_signature:string, latest_evidence_revision:string, latest_production_signature?:string) {
 if(saved.schema_version!==1 || saved.key!==expected_key || saved.original.key!==expected_key || saved.current.draft.key!==expected_key) throw new Error('다른 제품·국가·포장 초안');
 assert_pair(saved.original,saved.current.draft);
 return {saved:structuredClone(saved),source_changed:saved.current.draft.source_signature!==latest_source_signature,evidence_changed:saved.current.evidence_revision!==latest_evidence_revision,production_changed:saved.current.draft.production_signature!==latest_production_signature,recheck_required:true as const};
}
export function create_memory_draft_store() {
 const entries=new Map<string,SavedDraft>();
 return {
  save(original:LabelDraft,current:OutputModel,now:Date,overwrite=false) {
   const saved=make_saved_draft(original,current,now);
   if(entries.has(saved.key)&&!overwrite) throw new Error('기존 임시저장 덮어쓰기 확인 필요');
   entries.set(saved.key,saved);return structuredClone(saved);
  },
  load(key:string) {const saved=entries.get(key);return saved?structuredClone(saved):null;},
  list(){return [...entries.values()].map(s=>({key:s.key,saved_at:s.saved_at}));},
 };
}

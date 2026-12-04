'use client';

import { useEffect, useRef, useState } from 'react';
import { load_options, load_product, type ProductOption, type MappedProduct } from '../adapters/product_api';
import { draft_key, source_signature, generate_draft, edit_draft, carry_edits, restored_entry, type LabelDraft } from '../services/label_generator';
import { review_ingredients } from '../services/ingredient_review';
import { review_regulations } from '../services/regulatory_review';
import { review_allergens } from '../services/allergen_review';
import { review_nutrition_label } from '../services/nutrition_label';
import { summarize_review, attach_review } from '../services/draft_review';
import { review_nutrition } from '../services/nutrition_review';
import { build_output, review_production, apply_production, product_label_area, type ProductionInput } from '../services/label_output';
import { regulatory_evidence } from '../services/regulatory_evidence';
import { create_work_store, type SavedWork, type WorkBackend } from '../services/label_storage';
import { restored_area, empty_production, ensure_ids, with_product_terms, with_auto_expiry, carry_production, required_missing, expiry_on_date_change } from '../services/workspace_state';
import { fill_from_product } from '../services/source_fill';
import { build_ai_request, ai_request_has_work, apply_ai_result, allergen_summary, ai_issues, saved_ai_issues, ai_result_for, ai_entry_key, ai_should_request, type AiResult, type AiEntry } from '../services/ai_translation';
import { download_label_xlsx, print_label, type ExportMeta } from '../services/label_export';
import { source_references } from '../services/source_reference';
import { label_review_result, product_value_keys, form_row_keys, production_input_errors } from '../services/review_display';
import { ProductionForm } from './production_form';
import { LabelHeader, ProductTabs } from './label_header';
import { LabelSheet } from './label_sheet';
import { ReviewResult } from './review_result';
import styles from '../../../app/labels/labels.module.css';

// 12/3 PM 결정(저장 위치 1번): 임시저장·저장은 이 브라우저(localStorage)에 남긴다(label_storage.ts). 공유 DB 쓰기는 하지 않는다.
function browser_backend(): WorkBackend | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}
const pack_names = { unit: '개별포장', outer: '외박스' } as const;
const saved_time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const status_labels = { confirmed: '확인됨', needs_check: '확인 필요', missing: '미확인', on_hold: '보류', not_applicable: '해당 없음' } as const;
// S2-B: 제품 원본 값 표시는 제품 관리 화면과 중복되어 제거했다. 라벨 탭에는 라벨 검토에 필요한 미확인 항목 요약과 국가별 검토 결과만 남긴다.
// 12/3 박진혁: 검토 사항·식품 규제 점검 결과·국가별 알레르기 상세는 맨 아래 "라벨 검토 결과"(review_result.tsx) 하나로 합쳤다.
export function LabelWorkspace({ country_code }: { country_code?: 'fr' | 'sg' }) {
  const [options, set_options] = useState<ProductOption[] | null>(null);
  const [list_error, set_list_error] = useState('');
  const [list_version, set_list_version] = useState(0);
  const [code, set_code] = useState('');
  const [pack, set_pack] = useState<'unit' | 'outer'>('unit');
  const [product, set_product] = useState<MappedProduct | null>(null);
  const [busy, set_busy] = useState(false);
  const [error, set_error] = useState('');
  // 12/3 PM 결정: 초안은 자동으로 만든다. drafts에는 사용자가 직접 고쳤거나 저장본에서 불러온 초안만 둔다(없으면 제품 관리 값으로 매번 새로 만든 초안).
  const [drafts, set_drafts] = useState<Record<string, LabelDraft>>({});
  const [originals,set_originals]=useState<Record<string,LabelDraft>>({});
  const [contexts,set_contexts]=useState<Record<string,ProductionInput>>({});
  const [work_store]=useState(()=>create_work_store(browser_backend()));
  const [works,set_works]=useState<SavedWork[]|null>(null); // null이면 [이전 작업] 목록 닫힘
  const [dirty,set_dirty]=useState<Record<string,boolean>>({}); // 저장 후 바뀐 내용이 있는 초안 키
  const [reviewer_open,set_reviewer_open]=useState(false);
  const [reviewer,set_reviewer]=useState('');
  const [exporting,set_exporting]=useState(false);
  const [messages,set_messages]=useState<Record<string,string>>({});
  // 12/4 박진혁: AI 번역 결과(제품·수출국별). asked = 이 화면이 요청할 때의 원문, got = 서버가 실제로 번역한 원문. 둘이 같을 때만 적용한다.
  const [ai_store,set_ai_store]=useState<Record<string,AiEntry>>({});
  const [ai_disabled,set_ai_disabled]=useState(false);
  const ai_inflight=useRef(new Set<string>());
  // 12/4: [이전 작업]으로 불러온 초안은 저장 당시 그대로 둔다(다른 포장 이어받기·늦게 온 AI 결과로 바꾸지 않음).
  const [pinned,set_pinned]=useState<Record<string,boolean>>({});
  // 12/3 PM 결정: 부착 면적은 라벨 탭에서 입력한다(제품·포장별, 현재 페이지 메모리). 처음 값은 제품 관리 확인값.
  const [areas,set_areas]=useState<Record<string,{w:string;h:string}>>({});
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void load_options(controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      set_options(rows);
      // 12/3 화면 정리(PM): 수출 대상 제품이 1개면 제품 이름·선택 없이 바로 조회한다.
      if (rows.length !== 1) return;
      const only = rows[0].code;
      request.current?.abort();
      const req = new AbortController();
      request.current = req;
      set_code(only); set_error(''); set_busy(true);
      void load_product(only, req.signal).then(result => { if (!req.signal.aborted) set_product(result); })
        .catch(cause => { if (!req.signal.aborted) set_error(cause instanceof Error ? cause.message : '제품 조회 실패'); })
        .finally(() => { if (!req.signal.aborted) set_busy(false); });
    }).catch(() => { if (!controller.signal.aborted) set_list_error('제품 목록을 불러오지 못했습니다. 다시 조회해 주세요.'); });
    return () => controller.abort();
  }, [list_version]);
  useEffect(() => () => request.current?.abort(), []);
  // 저장(임시저장 포함)하지 않은 변경이 있으면 새로고침·종료 때 알린다.
  const has_work=Object.values(dirty).some(Boolean);
  useEffect(()=>{
    if(!has_work)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[has_work]);
  // 12/3 화면 정리: "제품 정보 조회" 버튼을 없애고 제품을 고르면 바로 조회한다. 조회 로직은 그대로다.
  async function read_product(target = code) {
    if (!target || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    set_busy(true); set_error('');
    try {
      const result = await load_product(target, controller.signal);
      if (!controller.signal.aborted) set_product(result);
    } catch (cause) {
      if (!controller.signal.aborted) set_error(cause instanceof Error ? cause.message : '제품 조회 실패');
    } finally { if (!controller.signal.aborted) set_busy(false); }
  }
  const selected = country_code && options?.some(row => row.code === code) && product?.source.code === code ? product : null;
  const key = selected && country_code ? draft_key(selected, country_code, pack) : null;
  // 12/3 PM 결정: 같은 제품·수출국의 다른 포장(개별포장↔외박스) 자료를 이어받는다(바꾼 포장에 아직 입력이 없을 때만).
  const other_pack = pack === 'unit' ? 'outer' : 'unit';
  const other_key = selected && country_code ? draft_key(selected, country_code, other_pack) : null;
  const carried_context = key && !contexts[key] && !pinned[key] && other_key && contexts[other_key] ? carry_production(contexts[other_key], pack) : null;
  // 기한 종류와 제조원 이름은 매번 제품 관리 값으로 맞춘다. 식별자는 최초 입력 때 한 번만 발급한다.
  // 12/3 PM 결정: 기한은 제조일 + 제품 관리 기한(기간)으로 자동 계산한다(기간을 못 읽으면 직접 입력값 유지).
  // 12/4(PR #26 의견 2): 불러온 저장본(pinned)은 저장 당시 기한 값을 그대로 둔다(최신 제품 기간으로 다시 계산해 덮지 않음).
  const with_term=(v:ProductionInput,period:unknown)=>key&&pinned[key]?v:with_auto_expiry(v,period);
  const context=selected&&country_code&&key?with_term(with_product_terms(contexts[key]??carried_context??empty_production(selected,country_code,pack),selected),selected.date_period):null;
  const references=selected?source_references(selected,pack):{};
  const production=context&&selected&&country_code&&context.batch_id.trim()&&context.export_id.trim()?review_production(selected,country_code,pack,context):undefined;
  const incomplete_context=Boolean(key&&contexts[key]&&!production);
  const regulations=selected&&country_code?review_regulations(selected,country_code,pack):null;
  const nutrition=selected&&country_code?review_nutrition_label(review_nutrition(selected),country_code,pack):null;
  const evidence=regulations&&country_code?regulatory_evidence(country_code,regulations):null;
  const review = selected && country_code && regulations && nutrition ? summarize_review(selected,country_code,pack,{
    ingredients:review_ingredients(selected), allergens:review_allergens(selected,country_code), nutrition, regulations,
  }) : null;
  // 12/3 PM 결정: [라벨 초안 생성] 버튼 없이 제품·포장을 고르면 자동 초안을 만든다(제품 관리 확인값 원문을 미리 채움).
  // 사용자가 고치지 않은 동안은 제품 관리 값이 바뀌면 자동으로 새 값이 반영된다.
  // 12/4 박진혁: AI 번역·알레르기 후보. 서버가 같은 원문을 번역한 결과(asked===got)일 때만 쓴다. 제품·국가가 바뀌면 키가 달라져 이전 결과가 섞이지 않는다.
  const ai_key=selected&&country_code?`${selected.source.code}|${country_code}`:null;
  const ai_request=selected&&country_code?build_ai_request(selected,country_code):null;
  const ai_request_json=ai_request?JSON.stringify(ai_request):'';
  const ai_entry=ai_key?ai_store[ai_entry_key(ai_key,ai_request_json)]:undefined;
  const ai_result=ai_result_for(ai_entry,ai_request_json,country_code);
  const ai_has_work=Boolean(ai_request&&ai_request_has_work(ai_request));
  // 12/4 결정: 제품 선택 시 자동 초안 + AI 결과(있으면). AI는 원문(제품 관리 값)만 보고, 제조일·LOT·면적·사업자·직접 수정은 요청 키에 없어 재호출을 일으키지 않는다.
  const auto_draft=selected&&country_code&&key?(()=>{const filled=apply_ai_result(selected,fill_from_product(selected,generate_draft(selected,country_code,pack)),ai_result);return review?attach_review(filled,review):filled;})():undefined;
  // 다른 포장에서 직접 고친 공통 문구(제품명·원재료·알레르기 등)는 자동 초안에 이어받는다(불러온 초안 제외).
  const carried_draft=key&&!drafts[key]&&!pinned[key]&&other_key&&drafts[other_key]&&auto_draft?carry_edits(drafts[other_key],auto_draft):undefined;
  // 직접 고친 초안에도 AI 결과를 "고치지 않은 줄"에만 적용한다(사용자 수정 보호). 불러온 초안은 그대로.
  const with_ai=(d:LabelDraft|undefined)=>d&&selected&&key&&!pinned[key]?apply_ai_result(selected,d,ai_result):d;
  const draft = key ? with_ai(drafts[key]) ?? carried_draft ?? auto_draft : undefined;
  const original = key ? with_ai(originals[key]) ?? auto_draft : undefined;
  // 12/4 박진혁: AI 자동 요청. 번역할 원문이 있고, 같은 원문으로 요청한 적이 없을 때만 한 번(서버도 같은 원문 결과를 재사용).
  // 실패·꺼짐도 기록해 같은 원문으로 다시 부르지 않는다(새로고침 전까지). 응답은 제품·수출국 키에만 저장돼 다른 제품 화면에 섞이지 않는다.
  const product_code=selected?.source.code;
  useEffect(()=>{
    if(!ai_key||!product_code||!country_code)return;
    const entry_key=ai_entry_key(ai_key,ai_request_json);
    if(!ai_should_request({has_work:ai_has_work,disabled:ai_disabled,pinned:Boolean(key&&pinned[key]),entry:ai_store[entry_key],inflight:ai_inflight.current.has(entry_key)}))return;
    const flight=entry_key;
    ai_inflight.current.add(flight);
    const asked=ai_request_json;
    void fetch('/api/labels/translate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:product_code,country:country_code})})
      .then(r=>r.json())
      .then((body:{status?:string;message?:string;result?:AiResult;request?:unknown})=>{
        if(body.status==='disabled')set_ai_disabled(true);
        set_ai_store(old=>({...old,[flight]:{status:body.status??'failed',message:body.message,result:body.status==='ok'?body.result:undefined,asked,got:body.request?JSON.stringify(body.request):null}}));
      })
      .catch(()=>set_ai_store(old=>({...old,[flight]:{status:'failed',message:'AI 번역 요청에 실패했어요.',asked,got:null}})))
      .finally(()=>ai_inflight.current.delete(flight));
  },[ai_key,ai_request_json,ai_disabled,ai_has_work,ai_store,product_code,country_code,key,pinned]);
  const carried = Boolean(carried_context || (carried_draft && carried_draft !== auto_draft));
  // 직접 고친(또는 불러온) 초안이 만든 뒤 제품 관리 원자료가 바뀌면 미리보기를 멈추고 [새 값으로 다시 채우기]를 안내한다.
  const source_changed=Boolean(draft&&selected&&draft.source_signature!==source_signature(selected));
  const stale=incomplete_context||source_changed;
  const live_draft=draft&&!stale?apply_production(draft,production):undefined;
  const area_key=selected?JSON.stringify([selected.source.code,pack]):null;
  const product_area=selected?product_label_area(selected,pack):null;
  const area_input=area_key?areas[area_key]??{w:product_area?String(product_area.width_mm):'',h:product_area?String(product_area.height_mm):''}:null;
  const area_mm=(v:string)=>{const n=Number(v);return v.trim()&&Number.isFinite(n)&&n>0&&n<=5080?n:null;};
  const label_area=area_input&&area_mm(area_input.w)&&area_mm(area_input.h)?{width_mm:area_mm(area_input.w)!,height_mm:area_mm(area_input.h)!}:null;
  const output=selected&&draft&&review&&nutrition&&evidence&&live_draft?build_output(selected,live_draft,review,nutrition,evidence,production,label_area):null;
  // 부착 면적은 이 탭에서 입력하므로 제품 관리 미확인 목록에서 뺀다.
  const missing_fields=selected?selected.missing_fields.filter(field=>field.key!=='product.label_size'&&field.key!=='product.outer_label_size'):[];
  const active_review=output?.review??review;
  const active_evidence=output?.evidence??evidence;
  const message=key?messages[key]:'';
  const report=(text:string)=>{if(key)set_messages(old=>({...old,[key]:text}));};
  const blocked=busy||Boolean(error||list_error);
  const mark_dirty=(k:string|null=key)=>{if(k)set_dirty(old=>old[k]?old:{...old,[k]:true});};
  // 12/3 PM 결정: [저장]은 라벨 필수 사항의 빨간 칸이 없을 때만 누를 수 있다.
  const missing=context?required_missing(context,selected?.date_period,Boolean(label_area)):[];
  // 12/3 박진혁: [저장]은 빈 필수 칸(missing)뿐 아니라 명확한 입력 오류(날짜 순서·사업자 소재국 등)가 있어도 막는다. 임시저장은 그대로 허용.
  // 저장은 확인 담당자 기록일 뿐 법적 승인·실제 부착용 출력 허용이 아니다(출력 모델 legal_approval·print_ready는 계속 false).
  const exporter_entered=Boolean(context?.exporter&&(context.exporter.name.value.trim()||context.exporter.address.value.trim()||context.exporter.country.trim()));
  const input_errors=production_input_errors(missing,active_review?.groups.find(g=>g.id==='production')?.reasons??[],exporter_entered);
  const save_blocked=missing.length>0||input_errors.length>0;
  const product_name=options?.find(o=>o.code===code)?.name_ko??code;
  // 12/3 PM 결정: [임시저장]·[저장]·[이전 작업]. 저장 위치는 이 브라우저(localStorage, label_storage.ts).
  function save_work(state:'temp'|'final'){
    if(!key||!selected||!output||!original||blocked||stale)return;
    if(state==='final'&&(save_blocked||!reviewer.trim()))return;
    try{
      const info={product_code:selected.source.code,product_name};
      const base=apply_production(original,production),now=new Date();
      const result=state==='final'?work_store.save_final({...info,reviewer},base,output,now,area_input??undefined):work_store.save_temp(info,base,output,now,area_input??undefined);
      if(!result.ok){report('브라우저 저장 공간에 쓰지 못했습니다. 입력한 내용은 화면에 그대로 있습니다.');return;}
      set_dirty(old=>({...old,[key]:false}));set_reviewer_open(false);
      if(works)set_works(work_store.list());
      report(state==='final'?`저장 완료 · 확인 ${result.work.reviewer} · ${saved_time(result.work.saved.saved_at)}`:`임시저장 · ${saved_time(result.work.saved.saved_at)}`);
    }catch(cause){report(cause instanceof Error?cause.message:'저장 실패');}
  }
  // 12/3 PM: 내보내기. 지금 보이는 라벨 미리보기(출력 모델이 있으면 그 문구)를 그대로 내보낸다.
  const export_rows=(output?.draft??live_draft)?.rows;
  const export_meta=():ExportMeta|null=>country_code?{product_name,country:country_code,pack,area:label_area??output?.dimensions??null,now:new Date()}:null;
  async function export_excel(){
    const meta=export_meta();
    if(!export_rows||!meta||exporting)return;
    set_exporting(true);
    try{report(`엑셀 내려받음 · ${await download_label_xlsx(export_rows,nutrition,meta)}`);}
    catch{report('엑셀 파일을 만들지 못했습니다.');}
    finally{set_exporting(false);}
  }
  // PDF: CI/PL 탭처럼 브라우저 인쇄 창(대상 "PDF로 저장")을 쓴다. 라벨 시트만 인쇄한다(print_label).
  function export_pdf(){
    const meta=export_meta();
    const source=document.getElementById('label_print_source')?.querySelector('[data-label-sheet]');
    if(!meta||!source||!export_rows)return;
    print_label(source,meta);
    report('인쇄 창에서 대상을 "PDF로 저장"으로 고르세요.');
  }
  function toggle_works(){set_works(works?null:work_store.list());}
  // 이전 작업 불러오기: 같은 수출국의 저장본만 보여 준다. 다른 제품·포장 저장본이면 그 제품·포장으로 바꾼다.
  function open_work(id:string){
    if(!country_code||blocked)return;
    try{
      const work=work_store.open(id),saved_draft=work.saved.current.draft,k=work.saved.key;
      if(saved_draft.country!==country_code)return;
      if(dirty[k]&&!window.confirm('저장하지 않은 현재 작업을 이 저장본으로 바꿀까요?'))return;
      // 12/4: 불러온 초안은 고친 줄이 없어도 저장 당시 그대로 둔다(pinned) — 다른 포장 값 이어받기·최신 원자료·늦게 온 AI 결과로 바꾸지 않음.
      set_drafts(old=>({...old,[k]:saved_draft}));set_originals(old=>({...old,[k]:work.saved.original}));set_pinned(old=>({...old,[k]:true}));
      const input=work.saved.current.production?.input;
      set_contexts(old=>{const next={...old};if(input)next[k]=input;else delete next[k];return next;});
      const dim=work.saved.current.dimensions;
      // 부착 면적도 저장 당시 값 그대로: 저장 때 비어 있었으면 빈칸으로 복원(제품 관리 기본값·다른 값으로 채우지 않음).
      set_areas(old=>({...old,[JSON.stringify([work.product_code,saved_draft.pack])]:restored_area(dim,work.saved.area_input)}));
      set_dirty(old=>({...old,[k]:false}));
      set_messages(old=>({...old,[k]:`${work.state==='final'?`저장본(확인 ${work.reviewer})`:'임시저장'} 불러옴 · ${saved_time(work.saved.saved_at)}`}));
      set_pack(saved_draft.pack);set_works(null);set_reviewer_open(false);
      if(work.product_code!==code||!selected)select_product(work.product_code);
    }catch(cause){report(cause instanceof Error?cause.message:'불러오기 실패');}
  }
  function delete_work(id:string){
    if(!window.confirm('이 저장 기록을 브라우저에서 지울까요?'))return;
    if(!work_store.remove(id)){report('저장 기록을 지우지 못했습니다.');return;}
    set_works(work_store.list());
  }
  // 직접 고친 문구를 버리고 제품 관리 새 값으로 자동 초안을 다시 만든다.
  function refill(){
    if(!key||!window.confirm('직접 고친 문구를 버리고 제품 관리의 새 값으로 다시 채울까요?'))return;
    set_drafts(old=>{const next={...old};delete next[key];return next;});
    set_originals(old=>{const next={...old};delete next[key];return next;});
    mark_dirty();report('제품 관리 새 값으로 다시 채웠습니다.');
  }
  // 12/3 화면 개편: (제품이 여러 개면) 제품 탭 → 왼쪽(라벨 필수 사항·필수 문구·검토 사항) / 오른쪽(포장 + 미리보기 + 저장 버튼) → 식품 규제 점검 결과.
  function select_product(next:string){
    if(next===code&&selected)return;
    set_code(next);set_error('');void read_product(next);
  }
  function edit_row(row_key:string,value:string){
    if(!key||!draft||!original)return;
    const base=draft,first=original;
    set_drafts(previous=>({...previous,[key]:edit_draft(previous[key]??base,row_key,value)}));
    set_originals(previous=>previous[key]?previous:{...previous,[key]:first});
    mark_dirty();report('직접 수정됨 · 재검사 필요');
  }
  // 12/3 박진혁: 라벨 미리보기 직접 수정. 적용은 기존 edit_row(edit_draft)와 같은 처리, 자동 생성 문구와 같아지면 원본 줄로 되돌린다.
  function restore_row_text(row_key:string){
    if(!key||!draft||!original)return;
    const base=draft,first=original,carry_source=other_key?drafts[other_key]:undefined;
    set_drafts(previous=>{
      const next=restored_entry(previous[key]??base,first,row_key,{pinned:Boolean(pinned[key]),carry_edited:Boolean(carry_source?.edited)}),copy={...previous};
      // 고친 줄이 하나도 남지 않으면 자동 초안으로 돌아간다(다른 포장에서 이어받은 수정이 있으면, 불러온 저장본이면 이 초안 값으로 남김 — 다른 줄 번역 보존).
      if(next)copy[key]=next;else delete copy[key];
      return copy;
    });
    mark_dirty();report('자동 생성 문구로 복원');
  }
  function apply_preview_edit(row_key:string,text:string){
    const base=original?.rows.find(r=>r.key===row_key);
    if(base&&text===base.text){restore_row_text(row_key);return;}
    edit_row(row_key,text);
  }
  function reset_production(){
    if(!key||!selected||!country_code)return;
    if(!window.confirm('라벨 필수 사항 입력을 초기화할까요? 저장 기록은 그대로 남습니다.'))return;
    // 빈 입력을 이 포장 값으로 남겨, 초기화 뒤 다른 포장 값을 다시 이어받지 않게 한다.
    const cleared=ensure_ids(empty_production(selected,country_code,pack));
    set_contexts(old=>({...old,[key]:cleared}));mark_dirty();report('라벨 필수 사항 입력 초기화 완료');
  }
  // 수출 대상 제품이 1개면 제품 탭을 보여 주지 않는다(자동 조회).
  const single_product=options?.length===1&&!list_error;
  // 12/3 PM: 라벨 필수 사항·제품 관리에서 채우는 줄은 문구 수정 대상에서 뺀다(미리보기에는 그대로 나온다).
  const form_rows=new Set(form_row_keys);
  const phrase_rows=draft?draft.rows.filter(r=>!form_rows.has(r.key)):[];
  // 라벨 검토 결과 분류(화면 표시만). 필수 문구는 지금 미리보기와 같은 줄(라벨 필수 사항에서 채우는 줄은 빼고 "라벨 필수 사항 미입력"으로 묶음).
  const review_rows=(output?.draft??live_draft??draft)?.rows.filter(r=>!form_rows.has(r.key))??[];
  const precaution_row=(output?.draft??live_draft??draft)?.rows.find(r=>r.key==='precaution');
  const review_result=selected&&active_review?label_review_result({evidence:active_evidence,review:active_review,missing_inputs:missing,exporter_entered,
    missing_fields:missing_fields.map(f=>({key:f.key,label:f.label,component:f.component,status_label:status_labels[f.status]})),rows:review_rows,all_rows:(output?.draft??live_draft??draft)?.rows,held_reasons:selected.nutrition.held_reasons,
    allergen_issues:country_code?allergen_summary(selected,country_code,ai_result).issues:[],ai_issues:[...ai_issues(ai_result),...(key&&pinned[key]&&draft?saved_ai_issues(draft):[])],pack}):null;
  // 미리보기에서 고칠 수 있는 줄: 필수 문구 카드와 같은 줄 중 수치 줄(내용량·입수량·개별 내용량·총중량)은 뺀다.
  // 수치·단위는 제품 관리 검증값이라 미리보기에서 바꾸지 않는다. 생산분·사업자·원산지·제조원·영양 줄도 라벨 필수 사항·제품 관리 경로만 쓴다.
  // 12/4: AI 상태 안내(기존 상태 줄 한 곳). 키·모델 값은 보여 주지 않는다.
  const ai_note=!selected||!ai_has_work?'':ai_result?(ai_result.problems.length?`AI 번역 일부 확인 필요 ${ai_result.problems.length}건 · 법령 적합성 미확인`:'AI 번역 적용 · 법령 적합성 미확인'):ai_disabled?'':ai_entry&&ai_entry.asked===ai_request_json?(ai_entry.status==='ok'?'AI 번역 결과가 현재 원문과 달라 적용하지 않음':ai_entry.status==='disabled'||ai_entry.status==='empty'?'':`AI 번역 미적용 · ${ai_entry.message??'실패'}`):key&&pinned[key]?'':'AI 번역 중…';
  // 12/4: 제조원은 제품 관리 원본(읽기 전용)을 건드리지 않고 라벨용 외국어 명칭만 미리보기에서 직접 입력·수정·복원할 수 있게 한다(AI는 제조원을 만들지 않음).
  const preview_edit_keys=new Set([...phrase_rows.map(r=>r.key).filter(k=>!product_value_keys.includes(k)),'manufacturer']);
  return <div className={styles.workspace}>
    {!single_product&&<ProductTabs options={options} list_error={list_error} code={code} loaded_code={selected?selected.source.code:null} missing_count={selected?.missing_fields.length??0} busy={busy}
      on_select={select_product} on_retry={()=>{set_options(null);set_list_error('');set_list_version(v=>v+1);}}/>}
    {!country_code&&<p className={styles.notice}>상단에서 수출국을 선택해 주세요.</p>}
    {error&&<p role="alert" className={styles.warn}>{error} · 기존 조회 결과는 보존됩니다. <button type="button" className={styles.btn_small} disabled={busy||!code} onClick={()=>void read_product()}>다시 조회</button></p>}
    {busy&&<p role="status" className={styles.muted}>제품 데이터를 확인하고 있습니다.</p>}
    <div className={styles.split}>
      <div className={styles.left}>
        {context&&key&&<section className={styles.card} aria-labelledby="label_production_title">
          {/* 12/3 화면 정리(PM): 요약 줄·입력 접힘·생산분 전환·생산분 입력 검토(검토 사항의 "생산분·책임사업자"와 중복)를 없애고 입력칸을 바로 보여 준다. */}
          <div className={styles.section_head}>
            <h2 id="label_production_title" className={styles.section_title}>라벨 필수 사항</h2>
            <button type="button" className={styles.btn_small} disabled={!contexts[key]} onClick={reset_production}>입력 초기화</button>
          </div>
          {incomplete_context&&<p className={styles.warn}>생산분 입력 상태를 확인할 수 없습니다. 입력을 초기화한 뒤 다시 입력하세요.</p>}
          {carried&&<p className={styles.muted}>{pack_names[other_pack]} 입력값을 이어받았습니다. 이 포장에서 고치면 따로 저장됩니다.</p>}
          <ProductionForm value={context} date_period={selected?.date_period} extra={area_input&&area_key&&<div className={`${styles.field} ${styles.area_field}`}>
            {/* 12/3 PM: 포장 이름은 위 포장 버튼으로 알 수 있어 빼고, 제조일·로트 번호와 한 줄에 들어가게 칸을 줄였다. */}
            <span>라벨 부착 면적 (mm)</span>
            <span className={styles.area_inputs}>
              <input className={`${styles.area_input} ${area_input.w.trim()?'':styles.missing_input}`} inputMode="decimal" aria-label="부착 면적 가로 mm" placeholder="가로" value={area_input.w} onChange={e=>{const w=e.target.value;set_areas(old=>({...old,[area_key]:{...area_input,w}}));mark_dirty();}}/>
              ×
              <input className={`${styles.area_input} ${area_input.h.trim()?'':styles.missing_input}`} inputMode="decimal" aria-label="부착 면적 세로 mm" placeholder="세로" value={area_input.h} onChange={e=>{const h=e.target.value;set_areas(old=>({...old,[area_key]:{...area_input,h}}));mark_dirty();}}/>
            </span>
            {(area_input.w||area_input.h)&&!label_area&&<span className={styles.warn}>0보다 큰 숫자(mm)</span>}
          </div>}
          onChange={value=>{try{const changed=expiry_on_date_change(context,ensure_ids(value),selected?.date_period,Boolean(pinned[key])),next=changed.input;set_contexts(old=>({...old,[key]:next}));mark_dirty();if(changed.note)report(changed.note);}catch(cause){report(cause instanceof Error?cause.message:'생산분 입력 실패');}}}/>
          {/* 12/3 박진혁(최유진 PM 2차 의견): 주의 문구 선택 입력. 미리보기 주의 문구 줄과 같은 초안 값(apply_preview_edit)이라 양쪽이 함께 바뀐다.
              국가·품목별 표시 의무가 확인되지 않아 필수(빨간 칸)로 두지 않는다. 출력 보류 조건은 그대로. */}
          {precaution_row&&<label className={`${styles.field} ${styles.precaution_field}`}>주의 문구 (선택)
            <textarea className={styles.phrase_input} lang={country_code==='fr'?'fr':'en'} value={precaution_row.text} disabled={blocked||stale}
              placeholder={country_code==='fr'?'Précautions (facultatif)':'Precautions (optional)'} onChange={e=>apply_preview_edit('precaution',e.target.value)}/>
          </label>}
        </section>}
        {/* 12/3 박진혁: "필수 문구" 카드 제거. 문구 수정은 라벨 미리보기 직접 수정(편집 팝업)으로, 수치·단위는 제품 관리에서 고친다.
            카드의 상태 배지·i 설명(검토 사유·자동 생성 원본·한국어 뜻·비교 근거·모의 번역 원문)은 편집 팝업·툴팁·라벨 검토 결과로 옮겼다. */}
      </div>
      <div className={styles.right}>
        <LabelHeader pack={pack} on_pack={next=>{set_pack(next);set_reviewer_open(false);}} can_export={Boolean(export_rows)&&!stale&&!blocked} exporting={exporting} on_excel={()=>void export_excel()} on_pdf={export_pdf}/>
        {/* 12/3 화면 정리(PM): 라벨은 흰 카드 없이 바로 배치. 라벨 아래 오른쪽에 [이전 작업]·[임시저장]·[저장]. */}
        <h2 className={styles.visually_hidden}>라벨 미리보기 ({pack==='unit'?'개별포장':'외박스'})</h2>
        {!draft?<div className={styles.empty_sheet}>{country_code?'제품을 선택해 주세요.':'상단에서 수출국을 선택해 주세요.'}</div>
          :stale?<p role="alert" className={styles.warn}>{source_changed?<>제품 관리 값이 바뀌었습니다. 직접 고친 문구가 있어 자동으로 바꾸지 않았습니다. <button type="button" className={styles.btn_small} onClick={refill}>새 값으로 다시 채우기</button></>:'라벨 필수 사항 입력 상태를 확인할 수 없습니다. 입력을 초기화한 뒤 다시 입력하세요.'}</p>
          :<div id="label_print_source"><LabelSheet key={key??''} rows={(output?.draft??live_draft??draft).rows} country_code={country_code} nutrition={nutrition}
            edit={blocked?undefined:{editable:preview_edit_keys,originals:original?Object.fromEntries(original.rows.map(r=>[r.key,r])):undefined,references,on_apply:apply_preview_edit,on_restore:restore_row_text}}/></div>}
        {country_code&&<div className={styles.sheet_actions}>
          <span role="status" className={styles.muted}>{[message,ai_note,selected&&missing.length?`빨간 칸 ${missing.length}개를 채우면 저장할 수 있습니다`:selected&&input_errors.length?`라벨 필수 사항 입력 오류 ${input_errors.length}건을 고치면 저장할 수 있습니다`:''].filter(Boolean).join(' · ')}</span>
          <button type="button" className={styles.btn_small} aria-expanded={Boolean(works)} aria-controls="label_works" onClick={toggle_works}>이전 작업</button>
          <button type="button" className={styles.btn_outline} disabled={!output||blocked||stale} onClick={()=>save_work('temp')}>임시저장</button>
          <button type="button" className={styles.btn_fill} disabled={!output||blocked||stale||save_blocked} title={missing.length?`필수 입력: ${missing.join(', ')}`:input_errors.length?`입력 오류: ${input_errors.join(', ')}`:undefined} onClick={()=>set_reviewer_open(true)}>저장</button>
        </div>}
        {reviewer_open&&output&&!stale&&!save_blocked&&<form className={styles.reviewer_form} onSubmit={e=>{e.preventDefault();save_work('final');}}>
          <label>확인 담당자<input className={styles.reviewer_input} autoFocus value={reviewer} placeholder="이름" onChange={e=>set_reviewer(e.target.value)}/></label>
          <button type="submit" className={styles.btn_fill} disabled={!reviewer.trim()}>저장</button>
          <button type="button" className={styles.btn_small} onClick={()=>set_reviewer_open(false)}>취소</button>
        </form>}
        {works&&country_code&&<div id="label_works" className={styles.works_panel}>
          {(()=>{const list=works.filter(w=>w.saved.current.draft.country===country_code);
            return list.length?<ul className={styles.works_list}>{list.map(w=><li key={w.id}>
              <button type="button" className={styles.works_open} disabled={blocked} onClick={()=>open_work(w.id)}>
                <strong>{w.product_name}</strong> · {pack_names[w.saved.current.draft.pack]} · <span className={`${styles.badge} ${w.state==='final'?styles.badge_auto:styles.badge_pending}`}>{w.state==='final'?`저장 · 확인 ${w.reviewer}`:'임시저장'}</span> · {saved_time(w.saved.saved_at)}
              </button>
              <button type="button" className={styles.btn_small} aria-label={`${w.product_name} ${saved_time(w.saved.saved_at)} 기록 지우기`} onClick={()=>delete_work(w.id)}>지우기</button>
            </li>)}</ul>:<p className={styles.muted}>이 수출국으로 저장한 작업이 없습니다.</p>;})()}
        </div>}
        {/* 12/3 PM: 영양표·출력 영역과 "자동 생성 원본 및 수정 내용 비교" 카드 삭제. 원본은 필수 문구 i 설명에 표시. 출력 모델·PDF 서비스 코드는 그대로. */}
      </div>
    </div>
    {/* 12/3 박진혁: 검토 사항 + 식품 규제 점검 결과 → 라벨 검토 결과 하나(조치 필요 → 검토 필요 → 자료 확인됨 접힘). 최유진 PM의 아래 노란 상자 자리·모양 유지. */}
    {selected&&country_code&&review_result&&<ReviewResult result={review_result} product={selected} country={country_code} allergen={allergen_summary(selected,country_code,ai_result)}/>}
  </div>;
}

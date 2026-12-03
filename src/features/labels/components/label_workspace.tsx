'use client';

import { useEffect, useRef, useState } from 'react';
import { load_options, load_product, type ProductOption, type MappedProduct } from '../adapters/product_api';
import { draft_key, source_signature, generate_draft, edit_draft, carry_edits, type LabelDraft } from '../services/label_generator';
import { review_ingredients } from '../services/ingredient_review';
import { review_regulations } from '../services/regulatory_review';
import { review_allergens } from '../services/allergen_review';
import { review_nutrition_label } from '../services/nutrition_label';
import { summarize_review, attach_review } from '../services/draft_review';
import { review_nutrition } from '../services/nutrition_review';
import { build_output, review_production, apply_production, product_label_area, type ProductionInput } from '../services/label_output';
import { regulatory_evidence } from '../services/regulatory_evidence';
import { create_work_store, type SavedWork, type WorkBackend } from '../services/label_storage';
import { empty_production, ensure_ids, with_product_terms, with_auto_expiry, carry_production, required_missing } from '../services/workspace_state';
import { fill_from_product } from '../services/source_fill';
import { download_label_xlsx, print_label, type ExportMeta } from '../services/label_export';
import { source_references } from '../services/source_reference';
import { summarize_checks, check_status_labels, display_review_groups } from '../services/review_display';
import { ProductionForm } from './production_form';
import { LabelHeader, ProductTabs } from './label_header';
import { PhraseList } from './phrase_list';
import { LabelSheet } from './label_sheet';
import styles from '../../../app/labels/labels.module.css';

// 12/3 PM 결정(저장 위치 1번): 임시저장·저장은 이 브라우저(localStorage)에 남긴다(label_storage.ts). 공유 DB 쓰기는 하지 않는다.
function browser_backend(): WorkBackend | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}
const pack_names = { unit: '개별포장', outer: '외박스' } as const;
const saved_time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const status_labels = { confirmed: '확인됨', needs_check: '확인 필요', missing: '미확인', on_hold: '보류', not_applicable: '해당 없음' } as const;
// S2-B: 제품 원본 값 표시(전체 필드 표, 원재료 원본 목록, 영양 원본 합계, 포장 정보)는 제품 관리 화면과 중복되어 제거했다.
// 라벨 탭에는 라벨 검토에 필요한 미확인 항목 요약과 국가별 검토 결과만 남긴다.
// 최종 정리(12/3): 원재료 줄별 재표시와 영양 재계산값·국가별 영양표 중복 표시는 화면에서 제거했다.
// 계산 로직(review_ingredients·review_nutrition·review_nutrition_label)과 검토 결과(검토 사항), 최종 영양표(영양표·출력)는 유지한다.
function AllergenReview({ product, country }: { product: MappedProduct; country: 'fr' | 'sg' }) {
  const result = review_allergens(product, country);
  const category = {listed_candidate:'지정 성분 검토 후보',outside_list:'기존 지정 목록 외 · 별도 검토',unknown:'분류 미확인'};
  const cross_state = {reported:'등록 후보 확인됨 · 위험 평가 필요',reported_empty:'등록 목록 비어 있음 · 안전 확정 아님',not_applicable:'등록상 해당 없음 · 근거 확인 필요',pending_review:'교차접촉 확인 필요'};
  return <div className={styles.detail}>
    <strong>국가별 알레르기 추가 검토 ({country === 'fr' ? '프랑스' : '싱가포르'})</strong>
    <p>직접 함유 등록 후보 {result.direct_count}건 · 직접 함유 지정 후보 {result.listed_count}건 · 교차접촉 후보 {result.cross_count}건 (지정 후보 {result.cross_listed_count}건)</p>
    {result.components.map((component,index) => <div className={styles.detail} key={index}><strong>{component.name}</strong>
      <p>직접 함유: {component.direct.length ? '등록 후보 있음' : '등록 후보 없음 · 완전성 미확정'}</p>
      {component.direct.map((a,i) => <p key={i}>{a.path} {a.ingredient} · {a.raw} · {category[a.category]}</p>)}
      {!component.ingredients_confirmed && <p className={styles.warn}>원재료 등록값 확인 필요</p>}
      <p>교차접촉: {Object.hasOwn(cross_state, component.cross_state) ? cross_state[component.cross_state as keyof typeof cross_state] : "확인 필요"}</p>
      {component.source_text && <p>등록 원문: {component.source_text}</p>}
      {component.cross.map((a,i) => <p key={i}>{a.raw} · {category[a.category]}</p>)}
    </div>)}
    <p className={styles.warn}>완전성 미확정 · 예외·농도·교차접촉 위험 및 현지 표시 조건 확인 필요 · 최종 문구 자동 출력 보류</p>
  </div>;
}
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
  const carried_context = key && !contexts[key] && other_key && contexts[other_key] ? carry_production(contexts[other_key], pack) : null;
  // 기한 종류와 제조원 이름은 매번 제품 관리 값으로 맞춘다. 식별자는 최초 입력 때 한 번만 발급한다.
  // 12/3 PM 결정: 기한은 제조일 + 제품 관리 기한(기간)으로 자동 계산한다(기간을 못 읽으면 직접 입력값 유지).
  const context=selected&&country_code&&key?with_auto_expiry(with_product_terms(contexts[key]??carried_context??empty_production(selected,country_code,pack),selected),selected.date_period):null;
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
  const auto_draft=selected&&country_code&&key?(()=>{const filled=fill_from_product(selected,generate_draft(selected,country_code,pack));return review?attach_review(filled,review):filled;})():undefined;
  // 다른 포장에서 직접 고친 공통 문구(제품명·원재료·알레르기 등)는 자동 초안에 이어받는다.
  const carried_draft=key&&!drafts[key]&&other_key&&drafts[other_key]&&auto_draft?carry_edits(drafts[other_key],auto_draft):undefined;
  const draft = key ? drafts[key] ?? carried_draft ?? auto_draft : undefined;
  const original = key ? originals[key] ?? auto_draft : undefined;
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
  const check_summary=active_evidence?summarize_checks(active_evidence):null;
  const review_view=active_review?display_review_groups(active_review,active_evidence):null;
  const message=key?messages[key]:'';
  const report=(text:string)=>{if(key)set_messages(old=>({...old,[key]:text}));};
  const blocked=busy||Boolean(error||list_error);
  const mark_dirty=(k:string|null=key)=>{if(k)set_dirty(old=>old[k]?old:{...old,[k]:true});};
  // 12/3 PM 결정: [저장]은 라벨 필수 사항의 빨간 칸이 없을 때만 누를 수 있다.
  const missing=context?required_missing(context,selected?.date_period,Boolean(label_area)):[];
  const product_name=options?.find(o=>o.code===code)?.name_ko??code;
  // 12/3 PM 결정: [임시저장]·[저장]·[이전 작업]. 저장 위치는 이 브라우저(localStorage, label_storage.ts).
  function save_work(state:'temp'|'final'){
    if(!key||!selected||!output||!original||blocked||stale)return;
    if(state==='final'&&(missing.length||!reviewer.trim()))return;
    try{
      const info={product_code:selected.source.code,product_name};
      const base=apply_production(original,production),now=new Date();
      const result=state==='final'?work_store.save_final({...info,reviewer},base,output,now):work_store.save_temp(info,base,output,now);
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
    const source=document.getElementById('label_print_source')?.firstElementChild;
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
      // 고친 줄이 없는 저장본은 자동 초안을 쓰게 두어, 제품 관리 값이 바뀌면 자동으로 다시 채워지게 한다.
      if(saved_draft.edited){set_drafts(old=>({...old,[k]:saved_draft}));set_originals(old=>({...old,[k]:work.saved.original}));}
      else{set_drafts(old=>{const next={...old};delete next[k];return next;});set_originals(old=>{const next={...old};delete next[k];return next;});}
      const input=work.saved.current.production?.input;
      set_contexts(old=>{const next={...old};if(input)next[k]=input;else delete next[k];return next;});
      const dim=work.saved.current.dimensions;
      if(dim)set_areas(old=>({...old,[JSON.stringify([work.product_code,saved_draft.pack])]:{w:String(dim.width_mm),h:String(dim.height_mm)}}));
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
  function reset_production(){
    if(!key||!selected||!country_code)return;
    if(!window.confirm('라벨 필수 사항 입력을 초기화할까요? 저장 기록은 그대로 남습니다.'))return;
    // 빈 입력을 이 포장 값으로 남겨, 초기화 뒤 다른 포장 값을 다시 이어받지 않게 한다.
    const cleared=ensure_ids(empty_production(selected,country_code,pack));
    set_contexts(old=>({...old,[key]:cleared}));mark_dirty();report('라벨 필수 사항 입력 초기화 완료');
  }
  // 수출 대상 제품이 1개면 제품 탭을 보여 주지 않는다(자동 조회).
  const single_product=options?.length===1&&!list_error;
  const input_needed=check_summary?.sorted.filter(check=>check.status==='input_needed')??[];
  // 12/3 PM: 라벨 필수 사항·제품 관리에서 채우는 줄은 필수 문구 목록에서 뺀다(미리보기에는 그대로 나온다).
  const form_row_keys=new Set(['production_date','expiry_date','lot','origin','manufacturer','exporter','importer','operator','nutrition']);
  const phrase_rows=draft?draft.rows.filter(r=>!form_row_keys.has(r.key)):[];
  const draft_counts=draft?{candidate:phrase_rows.filter(r=>r.status==='candidate').length,mock:phrase_rows.filter(r=>r.mock_translation).length,pending:phrase_rows.filter(r=>r.status==='pending').length,edited:phrase_rows.filter(r=>r.status==='edited').length}:null;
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
          onChange={value=>{try{const next=ensure_ids(value);set_contexts(old=>({...old,[key]:next}));mark_dirty();}catch(cause){report(cause instanceof Error?cause.message:'생산분 입력 실패');}}}/>
        </section>}
        {/* 12/3 PM: 필수 문구는 접힘(토글)으로 둔다. 기본 닫힘, 제목 줄에 건수 요약. */}
        <section className={styles.card} aria-labelledby="label_phrase_title">
          <details className={styles.section_toggle}>
          <summary className={styles.section_head}>
            <h2 id="label_phrase_title" className={styles.section_title}>필수 문구</h2>
            {draft_counts&&<span className={styles.muted}>후보 {draft_counts.candidate} (모의 번역 {draft_counts.mock}) · 보류 {draft_counts.pending} · 수정 {draft_counts.edited}</span>}
          </summary>
          {!draft?<p className={styles.muted}>제품을 선택해 주세요.</p>
            :stale?<p role="alert" className={styles.warn}>{source_changed?<>제품 관리 값이 바뀌었습니다. 직접 고친 문구가 있어 자동으로 바꾸지 않았습니다. <button type="button" className={styles.btn_small} onClick={refill}>새 값으로 다시 채우기</button></>:'라벨 필수 사항 입력 상태를 확인할 수 없습니다. 입력을 초기화한 뒤 다시 입력하세요.'}</p>
            :<PhraseList rows={phrase_rows} originals={key&&originals[key]?Object.fromEntries(originals[key].rows.map(r=>[r.key,r.text])):undefined} references={references} on_edit={edit_row}/>}
          </details>
        </section>
        <section className={styles.card} aria-labelledby="label_review_title">
          <h2 id="label_review_title" className={styles.section_title}>검토 사항</h2>
          {selected&&missing_fields.length>0&&<div className={styles.missing_box}>
            <strong>제품 관리 미확인 항목 {missing_fields.length}개</strong>
            <ul className={styles.ingredients}>{missing_fields.map(field=><li key={field.key}>{field.component?`${field.component} · `:''}{field.label} · <span className={styles.warn}>{status_labels[field.status]}</span></li>)}</ul>
            <a href={`/products/${encodeURIComponent(selected.source.code)}`}>제품 관리에서 수정</a>
          </div>}
          {/* R2: 위 규제 점검과 같은 문장인 "국가별 표시 조건" 그룹은 화면에서만 생략한다. 출력·PDF 데이터는 유지한다. */}
          {active_review ? <>{review_view&&review_view.moved>0&&<p className={styles.muted}>국가별 표시 조건 {active_evidence?.checks.length ?? 0}건은 아래 &quot;식품 규제 점검 결과&quot;에서 확인하세요.</p>}{(review_view?.groups ?? active_review.groups).map(group=><details key={group.id}><summary>{group.title} · {group.reasons.length}건</summary><ul className={styles.ingredients}>{group.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></details>)}</> : <p className={styles.muted}>제품 조회 후 확인할 수 있습니다.</p>}
          {selected && country_code && <details><summary>국가별 알레르기 상세</summary><AllergenReview product={selected} country={country_code} /></details>}
          {selected && selected.nutrition.held_reasons.length > 0 && <details><summary>제품 관리 영양 계산 보류 사유 · {selected.nutrition.held_reasons.length}건</summary>{selected.nutrition.held_reasons.map(reason => <p key={reason} className={styles.warn}>{reason}</p>)}</details>}
        </section>
      </div>
      <div className={styles.right}>
        <LabelHeader pack={pack} on_pack={next=>{set_pack(next);set_reviewer_open(false);}} can_export={Boolean(export_rows)&&!stale&&!blocked} exporting={exporting} on_excel={()=>void export_excel()} on_pdf={export_pdf}/>
        {/* 12/3 화면 정리(PM): 라벨은 흰 카드 없이 바로 배치. 라벨 아래 오른쪽에 [이전 작업]·[임시저장]·[저장]. */}
        <h2 className={styles.visually_hidden}>라벨 미리보기 ({pack==='unit'?'개별포장':'외박스'})</h2>
        {!draft?<div className={styles.empty_sheet}>{country_code?'제품을 선택해 주세요.':'상단에서 수출국을 선택해 주세요.'}</div>
          :stale?<p role="alert" className={styles.warn}>{source_changed?<>제품 관리 값이 바뀌었습니다. 직접 고친 문구가 있어 자동으로 바꾸지 않았습니다. <button type="button" className={styles.btn_small} onClick={refill}>새 값으로 다시 채우기</button></>:'라벨 필수 사항 입력 상태를 확인할 수 없습니다. 입력을 초기화한 뒤 다시 입력하세요.'}</p>
          :<div id="label_print_source"><LabelSheet rows={(output?.draft??live_draft??draft).rows} country_code={country_code} nutrition={nutrition}/></div>}
        {country_code&&<div className={styles.sheet_actions}>
          <span role="status" className={styles.muted}>{[message,selected&&missing.length?`빨간 칸 ${missing.length}개를 채우면 저장할 수 있습니다`:''].filter(Boolean).join(' · ')}</span>
          <button type="button" className={styles.btn_small} aria-expanded={Boolean(works)} aria-controls="label_works" onClick={toggle_works}>이전 작업</button>
          <button type="button" className={styles.btn_outline} disabled={!output||blocked||stale} onClick={()=>save_work('temp')}>임시저장</button>
          <button type="button" className={styles.btn_fill} disabled={!output||blocked||stale||missing.length>0} title={missing.length?`필수 입력: ${missing.join(', ')}`:undefined} onClick={()=>set_reviewer_open(true)}>저장</button>
        </div>}
        {reviewer_open&&output&&!stale&&!missing.length&&<form className={styles.reviewer_form} onSubmit={e=>{e.preventDefault();save_work('final');}}>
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
    {selected&&country_code&&check_summary&&<section className={styles.reg_box} aria-labelledby="label_reg_title">
      <h2 id="label_reg_title" className={styles.reg_title}>식품 규제 점검 결과</h2>
      {input_needed.length?<ul className={styles.reg_list}>{input_needed.map(check=><li key={check.id}><strong>{check.topic}</strong> — {check.reason}</li>)}</ul>:<p>입력 확인이 필요한 항목 없음</p>}
      <p className={styles.reg_meta}>검토 항목 {check_summary.total}개 · {(['input_needed','review','input_present'] as const).map(s=>`${check_status_labels[s]} ${check_summary.counts[s]}`).join(' · ')} · <a href={`/regulations?country=${country_code}`}>식품 규제 탭에서 수입 규제·필수 서류 확인</a></p>
      <details><summary>국가·포장별 검토 항목 {check_summary.total}개 전체 보기</summary>
        {check_summary.sorted.map(check => <details key={check.id} className={styles.evidence_card}><summary><strong>{check.topic} · {check_status_labels[check.status as keyof typeof check_status_labels] ?? '조건 검토 필요'}</strong></summary><p>{check.reason}</p><p className={styles.muted}>{check.reference}</p><h4>규제 근거 요약</h4>{check.sources.length?check.sources.map(source=><div key={source.ref} className={styles.evidence_source}><p>{source.summary_ko}</p><p>{source.law} · {source.ref}</p><a href={source.url} target="_blank" rel="noreferrer">{source.institution} — 공식 원문</a><p className={styles.muted}>보유 판본: {source.version} · 최신성 확인: {source.checked_at??'미확인'}</p></div>):<p className={styles.warn}>해당 조항의 요약 자료 미확보 · 추가 확인 필요</p>}<p className={styles.warn}>{check.note}</p></details>)}
        {regulations&&<p><a href={regulations.source} target="_blank" rel="noreferrer">공식 일반 표시 근거 확인</a></p>}
      </details>
    </section>}
  </div>;
}

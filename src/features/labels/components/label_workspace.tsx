'use client';

import { useEffect, useRef, useState } from 'react';
import { Panel } from '../../../components/panel';
import { cx, ui } from '../../../components/ui';
import { load_options, load_product, type ProductOption, type MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import { draft_key, source_signature, generate_draft, edit_draft, replace_draft, type LabelDraft } from '../services/label_generator';
import { review_ingredients, type ReviewNode } from '../services/ingredient_review';
import { review_regulations } from '../services/regulatory_review';
import { review_allergens } from '../services/allergen_review';
import { review_nutrition_label } from '../services/nutrition_label';
import { summarize_review, attach_review } from '../services/draft_review';
import { review_nutrition } from '../services/nutrition_review';
import { build_output, review_production, attach_production, type ProductionInput } from '../services/label_output';
import { regulatory_evidence } from '../services/regulatory_evidence';
import { create_memory_draft_store, restore_draft } from '../services/draft_storage';
import { empty_production, draft_stale, edit_review } from '../services/workspace_state';
import { translate_mock_draft } from '../services/mock_translation';
import { PdfReviewPanel } from './pdf_review_panel';
import { LayoutReviewPanel } from './layout_review_panel';
import { ProductionForm } from './production_form';
import styles from '../../../app/labels/labels.module.css';

// 현재 페이지 수명 내 저장만 지원한다. 영구 저장·공유 DB 쓰기는 하지 않는다.
const status_labels = { confirmed: '확인됨', needs_check: '확인 필요', missing: '미확인', on_hold: '보류', not_applicable: '해당 없음' } as const;
function show_value(value: unknown): string {
  if (value == null) return '미확인';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
function IngredientList({ items }: { items: Ingredient[] }) {
  if (!items.length) return <p className={styles.muted}>등록 원재료 없음</p>;
  return <ul className={styles.ingredients}>{items.map((item, index) => <li key={index}>
    {item.name}{item.name_en ? ` / ${item.name_en}` : ''}{item.origin ? ` · ${item.origin}` : ''}
    {item.allergens.length > 0 && <span className={styles.warn}> · 알레르기 후보: {item.allergens.join(', ')}</span>}
    {item.children.length > 0 && <IngredientList items={item.children} />}
  </li>)}</ul>;
}
function IngredientReviewNodes({ items }: { items: ReviewNode[] }) {
  return <ul className={styles.ingredients}>{items.map(item => <li key={item.path}>
    {item.path} {item.name}{item.name_en ? ` / ${item.name_en}` : ''}
    {item.percentage !== null && <p>등록 함량: {item.percentage}% · {item.percentage_basis || '기준 미확인'}</p>}
    {item.additive && <p>첨가물 후보 · 등록 INS: {item.additive.ins || '미확인'} · 등록 기능: {item.additive.function || '미확인'} · E 번호 미확정</p>}
    {item.warnings.map(warning => <p key={warning} className={styles.warn}>{warning}</p>)}
    {item.children.length > 0 && <IngredientReviewNodes items={item.children} />}
  </li>)}</ul>;
}
function IngredientReview({ product }: { product: MappedProduct }) {
  const result = review_ingredients(product);
  return <div className={styles.detail}>
    <strong>원재료·첨가물 검토 (등록 순서 기준)</strong>
    <p>등록 원재료 {result.ingredient_count}건 · 첨가물 후보 {result.additive_count}건</p>
    <p className={styles.warn}>실제 제조 투입 순서 및 국가별 표시 조건 확인 필요 · 후보 없음은 무첨가 확정이 아닙니다.</p>
    {result.components.map(component => <div key={component.path} className={styles.detail}><strong>{component.name} · {component.confirmed ? '등록 정보 확인됨' : '등록 정보 확인 필요'}</strong>{component.items.length ? <IngredientReviewNodes items={component.items} /> : <p>등록 원재료 없음</p>}</div>)}
    <p className={styles.warn}>최종 원재료 문구 자동 출력 보류 · 현지어 및 규제 검토 필요</p>
  </div>;
}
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
function NutritionReview({ product, country, pack }: { product: MappedProduct; country: 'fr' | 'sg'; pack: 'unit' | 'outer' }) {
  const result = review_nutrition(product);
  const label = review_nutrition_label(result, country, pack);
  return <div className={styles.detail}>
    <strong>원자료 독립 재계산 (검토용)</strong>
    {result.reasons.length ? <ul className={styles.ingredients}>{result.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul> : <>
      <p className={styles.muted}>100g당 참고값 · 국가별 표시 기준 및 반올림 미적용</p>
      <dl className={styles.values}>{product.source.nutrition_items.filter(item => Object.hasOwn(result.per100g, String(item.key))).map(item => { const value = result.per100g[String(item.key) as keyof typeof result.per100g]; return <div key={String(item.key)}><dt>{String(item.label_ko)}</dt><dd>{value === null ? '미확인' : `${Number(value.toFixed(4))} ${String(item.unit)}`}</dd></div>; })}</dl>
      <p>열량 kJ 환산 추정: {result.energy_kj_estimate === null ? '미확인' : Number(result.energy_kj_estimate.toFixed(4))}</p>
      <p>소금 환산 참고값(g): {result.salt_g_reference === null ? '미확인' : Number(result.salt_g_reference.toFixed(4))}</p>
      {result.differences.length > 0 && <p className={styles.warn}>제품 API 전달값과 불일치 또는 누락 {result.differences.length}건 · 원자료 검토 필요</p>}
    </>}
    <details><summary>국가별 영양표 검토</summary><strong>{label.title} · {label.basis}</strong>
      <p className={styles.muted}>검토용 참고 양식 · 미확인 수치는 임의 생성하지 않음</p>
      <dl className={styles.values}>{label.rows.map(row => <div key={row.key}><dt>{row.name} ({row.ko})</dt><dd>{row.value ?? '미확인'}</dd></div>)}</dl>
      {label.reasons.map(reason => <p key={reason} className={styles.warn}>{reason}</p>)}
    </details>
    <p className={styles.warn}>최종 영양표 출력 보류 · 표시 기준 및 적용 조건 확인 필요</p>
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
  const [drafts, set_drafts] = useState<Record<string, LabelDraft>>({});
  const [originals,set_originals]=useState<Record<string,LabelDraft>>({});
  const [contexts,set_contexts]=useState<Record<string,ProductionInput>>({});
  const [store]=useState(create_memory_draft_store);
  const [saved_times,set_saved_times]=useState<Record<string,string>>({});
  const [messages,set_messages]=useState<Record<string,string>>({});
  const [rechecked,set_rechecked]=useState<Record<string,string>>({});
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void load_options(controller.signal).then(rows => {
      if (!controller.signal.aborted) set_options(rows);
    }).catch(() => { if (!controller.signal.aborted) set_list_error('제품 목록을 불러오지 못했습니다. 다시 조회해 주세요.'); });
    return () => controller.abort();
  }, [list_version]);
  useEffect(() => () => request.current?.abort(), []);
  // 메모리 저장본도 새로고침이나 종료 시 사라질 수 있음을 알린다.
  const has_work=Object.keys(drafts).length>0||Object.keys(contexts).length>0;
  useEffect(()=>{
    if(!has_work)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[has_work]);
  async function read_product() {
    if (!code || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    set_busy(true); set_error('');
    try {
      const result = await load_product(code, controller.signal);
      if (!controller.signal.aborted) set_product(result);
    } catch (cause) {
      if (!controller.signal.aborted) set_error(cause instanceof Error ? cause.message : '제품 조회 실패');
    } finally { if (!controller.signal.aborted) set_busy(false); }
  }
  const selected = country_code && options?.some(row => row.code === code) && product?.source.code === code ? product : null;
  const pack_data = selected?.packs[pack];
  const key = selected && country_code ? draft_key(selected, country_code, pack) : null;
  const draft = key ? drafts[key] : undefined;
  const context=selected&&country_code&&key?(contexts[key]??empty_production(selected,country_code,pack)):null;
  const production=context&&selected&&country_code&&context.batch_id.trim()&&context.export_id.trim()?review_production(selected,country_code,pack,context):undefined;
  const incomplete_context=Boolean(key&&contexts[key]&&!production);
  const stale=Boolean(draft&&selected&&(incomplete_context||draft_stale(draft,source_signature(selected),production?.signature)));
  const regulations=selected&&country_code?review_regulations(selected,country_code,pack):null;
  const nutrition=selected&&country_code?review_nutrition_label(review_nutrition(selected),country_code,pack):null;
  const evidence=regulations&&country_code?regulatory_evidence(country_code,regulations):null;
  const review = selected && country_code && regulations && nutrition ? summarize_review(selected,country_code,pack,{
    ingredients:review_ingredients(selected), allergens:review_allergens(selected,country_code), nutrition, regulations,
  }) : null;
  const output=selected&&draft&&review&&nutrition&&evidence&&!stale?build_output(selected,draft,review,nutrition,evidence,production):null;
  const active_review=output?.review??review;
  const active_evidence=output?.evidence??evidence;
  const check_signature=output?JSON.stringify(output):'';
  const message=key?messages[key]:'';
  const report=(text:string)=>{if(key)set_messages(old=>({...old,[key]:text}));};
  function create_draft(use_mock=false) {
    if (!selected || !country_code || !key || busy || error || list_error) return;
    if(incomplete_context){report('생산분과 수출 건 식별자를 모두 입력하세요.');return;}
    const approved = !draft || window.confirm(use_mock?'기존 초안과 편집 내용이 모의 번역을 포함한 새 초안으로 대체됩니다. 재생성할까요?':'기존 초안과 편집 내용이 새 초안으로 대체됩니다. 재생성할까요?');
    if (!approved) return;
    let generated = generate_draft(selected, country_code, pack);
    let mock_message='';
    if(use_mock){
      try{
        const result=translate_mock_draft(selected,generated);
        if(!result.translated){report('모의 번역 적용 대상 없음 · 기존 초안 보존 · 확인된 가상 문구만 지원');return;}
        generated=result.draft;
        mock_message=`모의 AI 번역 후보 ${result.translated}개 · 미적용 ${result.held}개 · 실제 AI 호출 없음 · 모두 검토용`;
      }catch{report('모의 번역 실패 · 기존 초안과 임시저장 보존');return;}
    }
    const attached=production?attach_production(generated,production):generated;
    const next = review ? attach_review(attached, review) : attached;
    set_originals(previous=>({...previous,[key]:next}));
    set_drafts(previous => ({ ...previous, [key]: replace_draft(previous[key], next, approved) }));
    set_rechecked(previous=>({...previous,[key]:''}));report(mock_message||'검토용 초안을 생성했습니다.');
  }
  function save_draft(){
    if(!key||!output||!originals[key]||busy||error||list_error)return;
    const overwrite=Boolean(store.load(key));if(overwrite&&!window.confirm('기존 임시저장을 덮어쓸까요?'))return;
    try{const saved=store.save(originals[key],output,new Date(),overwrite);set_saved_times(old=>({...old,[key]:saved.saved_at}));report('현재 페이지 메모리에 임시저장했습니다.');}catch(cause){report(cause instanceof Error?cause.message:'임시저장 실패');}
  }
  function load_draft(){
    if(!key||!selected||!evidence||busy||error||list_error)return;
    const saved=store.load(key);if(!saved)return;
    if(draft&&!window.confirm('현재 초안을 저장된 수정본으로 바꿀까요?'))return;
    try{const result=restore_draft(saved,key,source_signature(selected),evidence.revision,production?.signature);
      set_originals(old=>({...old,[key]:result.saved.original}));set_drafts(old=>({...old,[key]:result.saved.current.draft}));
      const saved_context=result.saved.current.production?.input;
      if(saved_context)set_contexts(old=>({...old,[key]:saved_context}));else set_contexts(old=>{const next={...old};delete next[key];return next;});
      set_rechecked(old=>({...old,[key]:''}));report(`임시저장 복구 완료 · 재검사 필요${result.source_changed?' · 제품 원자료 변경됨':''}${result.evidence_changed?' · 근거 버전 변경됨':''}${result.production_changed?' · 기존 생산분 입력을 복구함':''}`);
    }catch(cause){report(cause instanceof Error?cause.message:'불러오기 실패');}
  }
  function recheck(){if(!key||!output)return;const result=edit_review(output.draft);set_rechecked(old=>({...old,[key]:check_signature}));report(`기초 재검사: 빈 문구 ${result.empty.length}개 · 직접 수정 ${result.edited.length}개. 수정 문구의 법적 적합성은 확인하지 않습니다.`);}
  return <div className={styles.workspace}>
    <Panel title="라벨 제작 설정" description="제품 관리에서 수출 대상으로 선택한 제품의 등록 정보를 조회합니다.">
      {!country_code && <p className={styles.notice}>상단에서 수출국을 선택해 주세요.</p>}
      <div className={styles.controls}>
        <label className={styles.field}>등록 제품<select className={cx(ui.input)} value={code} disabled={busy || !options?.length} onChange={event => { set_code(event.target.value); set_error(''); }}>
          <option value="">{options === null ? (list_error ? '목록 조회 실패' : '제품 목록 조회 중') : options.length ? '제품 선택' : '선택된 제품 없음'}</option>
          {options?.map(row => <option key={row.code} value={row.code}>{row.name_ko}</option>)}
        </select></label>
        <label className={styles.field}>포장 구분<select className={cx(ui.input)} value={pack} onChange={event => set_pack(event.target.value === 'outer' ? 'outer' : 'unit')}><option value="unit">개별포장</option><option value="outer">외박스</option></select></label>
        <button type="button" className={`${cx(ui.btnPrimary)} ${styles.primary}`} disabled={!country_code || !code || busy || !options?.some(row => row.code === code)} onClick={() => void read_product()}>{busy ? '조회 중…' : '제품 정보 조회'}</button>
        <button type="button" className={`${cx(ui.btnSecondary)} ${styles.secondary}`} disabled={busy} onClick={() => { set_options(null); set_list_error(''); set_list_version(v => v + 1); }}>목록 새로고침</button>
      </div>
      {list_error && <p role="alert" className={styles.warn}>{list_error}</p>}
      {options?.length === 0 && <p className={styles.muted}>제품 관리에서 수출 대상으로 선택한 제품이 없습니다.</p>}
      {error && <p role="alert" className={styles.warn}>{error} · 기존 조회 결과는 보존됩니다.</p>}
      {busy && <p role="status">제품 데이터를 확인하고 있습니다.</p>}
    </Panel>
    {context&&key&&<Panel title="생산분 및 책임사업자 정보" description="제품 등록 정보와 분리하여 관리합니다. 시연용 가상 정보만 입력해 주세요."><ProductionForm value={context} onChange={value=>{set_contexts(old=>({...old,[key]:value}));set_rechecked(old=>({...old,[key]:''}));}}/>{incomplete_context&&<p className={styles.warn}>생산분·수출 건 식별자를 모두 입력하거나 입력을 초기화하세요.</p>}<button type="button" className={cx(ui.btnSecondary)} disabled={!contexts[key]} onClick={()=>{if(!window.confirm('생산분 입력을 초기화할까요? 기존 초안과 임시저장은 보존됩니다.'))return;set_contexts(old=>{const next={...old};delete next[key];return next;});set_rechecked(old=>({...old,[key]:''}));report('생산분 입력 초기화 완료 · 초안 재검토 필요');}}>생산분 입력 초기화</button>{production&&<details><summary>생산분 입력 검토 · {production.reasons.length}건</summary>{production.reasons.map(reason=><p key={reason} className={styles.warn}>{reason}</p>)}</details>}</Panel>}
    <div className={styles.columns}>
      <Panel title="제품 정보 및 입력 검사" description="등록 정보와 확인 상태를 분리하여 표시합니다.">
        {!selected ? <p className={styles.muted}>제품을 선택하고 조회해 주세요.</p> : <>
          <p className={styles.notice}>{error ? "이전 조회 결과 · " : ""}{selected.source.name_ko} · 전체 {selected.fields.length}개 · 확인 필요 및 미확인 {selected.missing_fields.length}개</p>
          <p className={styles.warn}>{selected.review_reasons.length}개 원자료 검토 사항 · 아래 상세 확인</p>
          <details><summary>제품 원자료 및 확인 상태</summary><div className={styles.table_wrap}><table className={styles.table}><thead><tr><th>항목</th><th>등록값</th><th>상태</th></tr></thead><tbody>{selected.fields.map(field => <tr key={field.key}><td>{field.component ? `${field.component} · ` : ''}{field.label}</td><td>{field.value ?? '미확인'}</td><td className={field.usable ? styles.muted : styles.warn}>{status_labels[field.status]}</td></tr>)}</tbody></table></div></details>
          <details><summary>구성품 및 원재료</summary>{selected.components.map(component => <div className={styles.detail} key={component.name}><strong>{component.name} · {component.total_amount} {component.unit}</strong><IngredientList items={component.ingredients} /></div>)}<details><summary>원재료·첨가물 추가 검토</summary><IngredientReview product={selected} /></details></details>
          <details><summary>영양성분 참고값</summary><p className={styles.warn}>확정 표시값 아님</p><dl className={styles.values}>{selected.source.nutrition_items.map(item => { const key = String(item.key); const total = selected.nutrition.reference.total as Record<string, unknown>; return <div key={key}><dt>{String(item.label_ko)}</dt><dd>{show_value(total[key])}{total[key] == null ? '' : ` ${String(item.unit)}`}</dd></div>; })}</dl>{selected.nutrition.held_reasons.map(reason => <p key={reason} className={styles.warn}>{reason}</p>)}<NutritionReview product={selected} country={country_code === 'fr' ? 'fr' : 'sg'} pack={pack} /></details>
          <details><summary>알레르기 및 교차접촉</summary><p>등록 후보: {selected.allergen_candidates.join(', ') || '등록 후보 없음'} · 완전성 미확정</p>{selected.components.map(c => <p key={c.name}>{c.name}: {c.cross_contact?.value ?? '미확인'} ({c.cross_contact ? status_labels[c.cross_contact.status] : '미확인'})</p>)}{country_code && <AllergenReview product={selected} country={country_code} />}</details>
          <details><summary>포장 정보</summary><p className={styles.muted}>등록 참고값 · 확인 상태 별도 검토 필요</p><dl className={styles.values}>{Object.entries(pack_data ?? {}).map(([key, value]) => <div key={key}><dt>{({net_content:'내용량',net_unit:'내용량 단위',gross_g:'총중량(g)',size_mm:'포장 크기(mm)',label_area_mm:'라벨 부착 면적(mm)',units_per_ctn:'입수',net_kg:'순중량(kg)',gross_kg:'총중량(kg)',size_cm:'외박스 크기(cm)'} as Record<string,string>)[key] ?? key}</dt><dd>{show_value(value)}</dd></div>)}</dl></details>
        </>}
      </Panel>
      <Panel title="라벨 미리보기" description="검토용 초안입니다. 모의 AI 번역은 확인된 고정 가상 문구만 지원합니다. 실제 AI 호출 및 법적 적합성 판정은 하지 않습니다.">
        <div className={styles.preview}><strong>{country_code === 'fr' ? '프랑스' : country_code === 'sg' ? '싱가포르' : '국가 미선택'} · {pack === 'unit' ? '개별포장' : '외박스'}</strong><p className={styles.muted}>{draft ? '검토용 초안 · 확정 라벨 아님' : '아직 생성된 라벨 초안이 없습니다.'}</p></div>
        <div className={styles.draft_actions}><button type="button" className={`${cx(ui.btnPrimary)} ${styles.primary}`} disabled={!selected || busy || Boolean(error || list_error)} onClick={()=>create_draft()}>{draft ? '초안 재생성' : '라벨 초안 생성'}</button><button type="button" className={cx(ui.btnSecondary)} disabled={!selected||busy||Boolean(error||list_error)} onClick={()=>create_draft(true)}>모의 AI 번역 초안 생성</button><button type="button" className={cx(ui.btnSecondary)} disabled={!output||busy||Boolean(error||list_error)} onClick={save_draft}>임시저장</button><button type="button" className={cx(ui.btnSecondary)} disabled={!key||!saved_times[key]||busy||Boolean(error||list_error)} onClick={load_draft}>불러오기</button><button type="button" className={cx(ui.btnSecondary)} disabled={!output||busy||Boolean(error||list_error)} onClick={recheck}>재검사</button></div>
        {key&&saved_times[key]&&<p className={styles.muted}>마지막 임시저장: {new Date(saved_times[key]).toLocaleString('ko-KR')}</p>}
        {message&&<p role="status" className={styles.notice}>{message}</p>}
        {draft && <>
          {stale && <p role="alert" className={styles.warn}>제품 원자료 또는 생산분 변경됨 · 기존 초안 보존 · 현재 생산분 미리보기 및 편집 중지 · 초안 재생성 필요</p>}
          <p className={styles.muted}>문구 후보 {draft.rows.filter(r=>r.status==='candidate').length}개 (모의 번역 {draft.rows.filter(r=>r.mock_translation).length}개) · 보류 {draft.rows.filter(r=>r.status==='pending').length}개 · 사용자 수정 {draft.rows.filter(r=>r.status==='edited').length}개 · 모두 검토용</p>
          <p className={styles.warn}>임시저장은 현재 페이지 메모리에서만 유지됩니다. 새로고침·페이지 이동·종료 시 사라질 수 있습니다. 기업 실제 데이터는 입력하지 마세요.</p>
          {key&&<p className={styles.muted}>{rechecked[key]===check_signature&&output?"기초 재검사 완료 · 법적 승인 아님":"재검사 필요"}</p>}
          {!stale && <div className={styles.label_sheet} lang={country_code === 'fr' ? 'fr' : 'en'}>
            {(output?.draft??draft).rows.map(row => <div className={styles.label_line} key={row.key}><strong>{row.title}</strong><p>{row.text || (country_code === 'fr' ? '[À vérifier]' : '[Confirmation required]')}</p></div>)}
          </div>}
          {!stale && <details><summary>초안 직접 편집 {draft.edited ? '· 수정됨' : ''}</summary>{draft.rows.map(row => <label key={row.key} className={styles.edit_field}>{row.label_ko} · {row.title}<textarea className={cx(ui.input)} value={row.text} onChange={event => { const value = event.target.value; if (key) {set_drafts(previous => ({ ...previous, [key]: edit_draft(previous[key], row.key, value) }));set_rechecked(old=>({...old,[key]:''}));report('직접 수정됨 · 재검사 필요');} }} /><span className={styles.muted}>{row.reason}</span></label>)}</details>}
          {key&&originals[key]&&<details><summary>{stale?"이전 초안 기록 (현재 생산분 아님)":"자동 생성 원본 및 수정 내용 비교"}</summary>{originals[key].rows.map(row=>{const current=draft.rows.find(r=>r.key===row.key);return <div key={row.key} className={styles.detail}><strong>{row.label_ko}</strong><p>자동 생성 원본: {row.text||'미입력'}</p>{current?.text!==row.text&&<p className={styles.warn}>수정본: {current?.text||'미입력'}</p>}</div>;})}</details>}
          {!stale && <details><summary>외국어 문구별 한국어 뜻</summary>{draft.rows.map(row => <div key={row.key} className={styles.detail}><strong>{row.label_ko}</strong><p>{row.text || '미입력'}</p><p className={styles.muted}>{row.meaning ?? (row.text ? '한국어 뜻 확인 필요' : '미입력 / 확인 필요')}</p>{row.mock_translation&&<p className={styles.warn}>모의 번역 · 등록 원문: {row.mock_translation.source_text} · {row.mock_translation.source_field}</p>}</div>)}</details>}
        </>}
{output&&<details><summary>공통 출력 모델 · 영양표 및 규격</summary><p>{output.dimensions?`${output.dimensions.width_mm} × ${output.dimensions.height_mm} mm`:'부착 면적 미확정 · 실제 규격 출력 보류'}</p><p>{output.nutrition.title} · {output.nutrition.basis}</p><dl className={styles.values}>{output.nutrition.rows.map(row=><div key={row.key}><dt>{row.name} ({row.ko})</dt><dd>{row.value??'미확인'}</dd></div>)}</dl><PdfReviewPanel key={'pdf-' + JSON.stringify(output)} output={output}/>{selected&&<LayoutReviewPanel key={'layout-' + JSON.stringify(output)} product={selected} output={output}/>}</details>}
        {selected && <details><summary>기존 등록 라벨 원문</summary>{selected.label_texts.filter(item => item.pack_level === pack).length === 0 ? <p className={styles.muted}>해당 포장의 등록 원문 없음</p> : selected.label_texts.filter(item => item.pack_level === pack).map((item, index) => <div key={index} className={styles.detail}><strong>{String(item.item_label)} · {String(item.language)}</strong><p>{String(item.text)}</p></div>)}</details>}
      </Panel>
    </div>
    {selected && country_code && <Panel title="국가별 규제 검토" description="일반 표시 검토 목록입니다. 법적 적합성 판정 및 품목별 예외 검증은 아닙니다.">
      <details open><summary>국가·포장별 검토 항목 14개</summary>
        {active_evidence?.checks.map(check => <div className={styles.evidence_card} key={check.id}><strong>{check.topic} · {check.status === 'input_present' ? '등록 자료 있음' : check.status === 'input_needed' ? '입력 확인 필요' : '조건 검토 필요'}</strong><p>{check.reason}</p><p className={styles.muted}>{check.reference}</p><h4>규제 근거 요약</h4>{check.sources.length?check.sources.map(source=><div key={source.ref} className={styles.evidence_source}><p>{source.summary_ko}</p><p>{source.law} · {source.ref}</p><a href={source.url} target="_blank" rel="noreferrer">{source.institution} — 공식 원문</a><p className={styles.muted}>보유 판본: {source.version} · 최신성 확인: {source.checked_at??'미확인'}</p></div>):<p className={styles.warn}>해당 조항의 요약 자료 미확보 · 추가 확인 필요</p>}<p className={styles.warn}>{check.note}</p></div>)}
        {regulations&&<p><a href={regulations.source} target="_blank" rel="noreferrer">공식 일반 표시 근거 확인</a></p>}
      </details>
    </Panel>}
    <Panel title="검토 사항" description="원자료 확인이 필요한 사항입니다. 법적 승인 여부와 별개인 검토 목록입니다.">
      {active_review ? <><p className={styles.warn}>관련 검토 사항을 주제별로 묶었습니다. 법적 적합성 미확정.</p>{active_review.groups.map(group=><details key={group.id}><summary>{group.title} · {group.reasons.length}건</summary><ul className={styles.ingredients}>{group.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></details>)}</> : <p className={styles.muted}>제품 조회 후 확인할 수 있습니다.</p>}
    </Panel>
  </div>;
}

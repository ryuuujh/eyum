'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { load_options, load_product, type ProductOption, type MappedProduct } from '../adapters/product_api';
import { draft_key, source_signature, generate_draft, edit_draft, carry_edits, restored_entry, type LabelDraft } from '../services/label_generator';
import { review_ingredients } from '../services/ingredient_review';
import { review_regulations } from '../services/regulatory_review';
import { review_allergens } from '../services/allergen_review';
import { review_nutrition_label } from '../services/nutrition_label';
import { summarize_review, attach_review } from '../services/draft_review';
import { review_nutrition, parse_alcohol_pct } from '../services/nutrition_review';
import { sg_required_nutrients, sg_nip_duty_yes_only } from '../services/sg_nutrients';
import { country_review } from '../services/country_review';
import { organic_wording } from '../services/output_checks';
import { CountryReviewPanel } from './country_review_panel';
import { print_mark } from '../services/print_mark';
import { build_output, review_production, lot_omission_problem, apply_production, product_label_area, type ProductionInput } from '../services/label_output';
import { regulatory_evidence } from '../services/regulatory_evidence';
import type { SavedWork } from '../services/label_storage';
import { failure_messages, AccountChangedError, summary_of, type WorkSummary, type WorkLink } from '../services/work_repository';
import { is_work_key, home_work_saved, home_work_removed } from '../home_work_items';
import { row_untranslated } from '../services/meaning_display';
import { untranslated_row_keys, make_guard, apply_selective_translation, sync_original_rows, should_auto_request, auto_fingerprint, type AutoState } from '../services/saved_translation';
import { build_meaning_request, meaning_request_has_work, apply_meaning_results, merge_back, type MeaningResult } from '../services/meaning_request';
import { reconcile_source, accept_source_row } from '../services/source_reconcile';
import { refresh_source } from '../services/source_refresh';
import { payload_fp } from '../services/save_session';
import { final_save_blockers, sg_nutrition_required_basis, final_blocker_message, allergen_omission_lines, allergen_line_conflicts, cross_contact_omission_lines, fr_ingredient_emphasis_lines, sg_ingredient_allergen_lines, final_reasons_for } from '../services/final_save_gate';
import { output_checks, output_check_problems, gluten_free_claim, has_organic, storage_is_conditional, min_x_height_mm, omitted_conditional_keys, split_output_checks, pick_output_check, pack_specific_checks, sg_nip_duty_none_only, sg_nip_omit, sg_nip_required_reasons, type OutputCheckId } from '../services/output_checks';
import { actual_print_gate, actual_print_preview, placeholder_rows, print_content_key, actual_checks_for, actual_checks_reset, empty_actual_checks, type ActualPrintInput } from '../services/actual_print_gate';
import { with_failure, without_failure, failure_view, part_failure_text, type ExactFailures } from '../services/exact_pdf_errors';
import { run_save, run_delete, run_open, run_open_temp, run_list_refresh, links_after_delete, link_of, shared_link_of, bump_edit_version, edit_version_of, drifted_since_save, type EditVersions, type OpenSelection, type SavePayload, type SavedFingerprints } from '../services/save_session';
import { store_view, store_gate, store_notice, classify_store_error, work_store_objects, type StoreKind } from '../services/store_readiness';
import { useLabelAccount, account_notice, type LabelAccount } from './use_label_account';
import { restored_area, initial_production, ensure_ids, with_product_terms, with_entry_flags, with_auto_expiry, carry_production, snapshot_on_switch, area_key_of, required_missing, expiry_on_date_change, exporter_entered as is_exporter_entered, refill_expiry, reset_lot_omission } from '../services/workspace_state';
import { fill_from_product } from '../services/source_fill';
import { business_day, expiry_review, printed_expiry } from '../services/production_safety';
import { bind_check, current_checks, invalidate_edit, restored_check_context } from '../services/check_context';
import { with_edited_emphasis, build_ai_request, ai_request_has_work, apply_ai_result, allergen_summary, allergen_ko, ai_issues, saved_ai_issues, ai_result_for, ai_entry_key, ai_should_request, build_note_request, type AiResult, type AiEntry } from '../services/ai_translation';
import { note_needs_translation, note_source_text, note_entry_key, note_issue_text, note_can_retry, apply_note_to_drafts, edit_note_final, edit_note_typed, reclassify_saved_note, type NoteEntry } from '../services/precaution_note';
import { export_file_name, export_identity, type ExportMeta, type LabelPart } from '../services/label_export';
import { LayoutPreview } from './layout_preview';
import type { AreaInput } from '../services/draft_storage';
import { print_label_exact, validate_exact_area, type ActualRequest } from '../services/label_exact_pdf';
import { source_references } from '../services/source_reference';
import { label_review_result, product_value_keys, form_row_keys, production_input_errors, conditional_row_keys } from '../services/review_display';
import { ProductionForm } from './production_form';
import { LabelHeader, ProductTabs, ProductSelect } from './label_header';
import { ReviewerDialog } from './reviewer_dialog';
import { LabelSheet } from './label_sheet';
import { LawNoticePanel } from './law_notice_panel';
import styles from '../../../app/labels/labels.module.css';

const pack_names = { unit: '개별포장', outer: '외박스' } as const;
const now_ms=()=>Date.now(); // 번역 재시도 시간 비교용(이벤트 처리에서만 호출)
const empty_works_filter = { q: '', product: '', pack: '' as '' | 'unit' | 'outer', sort: 'new' as 'new' | 'old' | 'name' };
const saved_time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const status_labels = { confirmed: '확인됨', needs_check: '확인 필요', missing: '미확인', on_hold: '보류', not_applicable: '해당 없음' } as const;
// S2-B: 제품 원본 값 표시는 제품 관리 화면과 중복되어 제거했다. 라벨 탭에는 라벨 검토에 필요한 미확인 항목 요약과 국가별 검토 결과만 남긴다.
// 12/3 박진혁: 검토 사항·식품 규제 점검 결과·국가별 알레르기 상세는 맨 아래 "라벨 검토 결과"(review_result.tsx) 하나로 합쳤다.
// 12/8: 저장 모드(모의 localStorage · 로그인 계정 DB · 저장 안 함)를 정하고, 계정 범위(scope)가 바뀌면 작업 데이터를 모두 새로 만든다(key) — 이전 계정의 목록·초안·입력이 다음 계정에 남지 않는다.
// 2026-12-13(담당자 결정): 제조원 줄은 배포 설정(LABEL_MANUFACTURER) 대신 [제조원 (선택)] 입력으로 채운다(label_output.review_production).
// alcohol_pct = 서버 환경변수 LABEL_ALCOHOL_PCT(주정 원재료의 구성품 기준 함량 %, 배합비라 저장소·팀 DB에 두지 않음, 2026-12-13). 없으면 FR 열량은 계속 보류.
export function LabelWorkspace({ country_code, work_key, alcohol_pct }: { country_code?: 'fr' | 'sg'; work_key?: string; alcohol_pct?: string }) {
  const account = useLabelAccount();
  return <LabelWorkspaceBody key={account.scope} country_code={country_code} work_key={work_key} account={account} alcohol_pct={alcohol_pct} />;
}
function LabelWorkspaceBody({ country_code, work_key, account, alcohol_pct }: { country_code?: 'fr' | 'sg'; work_key?: string; account: LabelAccount; alcohol_pct?: string }) {
  // 12/8(발견 사항 34): DB 객체 준비 상태 — 확인 결과(account.stores)와 실제 시도에서 확인된 오류(runtime)를 합쳐 계정 작업 저장을 판단한다.
  // 막는 것은 계정 저장·이전 작업(작업 표 미적용)뿐이고 제품 조회·작성·편집·미리보기·검토용 PDF·사업자 직접 입력은 그대로다. DB 오류를 브라우저 저장으로 바꾸지 않는다. mock(Supabase 미설정)은 영향 없음.
  // 2026-12-10(최유진, 담당자 결정): 현지 사업자 재사용 목록(기업 공용 label_local_parties)은 없앴다 — 수입자 정보는 따로 저장하지 않고 라벨마다 직접 입력한다.
  const [runtime_works, set_runtime_works] = useState<StoreKind | null>(null);
  const works_view = account.mode === 'db' ? store_view('works', account.stores.works, runtime_works) : null;
  const work_repo = account.works && (works_view?.list ?? true) ? account.works : null;
  const can_save = Boolean(work_repo) && (works_view?.save ?? true);
  const store_notices = works_view?.notice ?? '';
  const [options, set_options] = useState<ProductOption[] | null>(null);
  const [list_error, set_list_error] = useState('');
  const [list_version, set_list_version] = useState(0);
  const [code, set_code] = useState('');
  const reset_dialog = useRef<HTMLDialogElement>(null);
  const works_dialog = useRef<HTMLDialogElement>(null);
  const [works_filter, set_works_filter] = useState(empty_works_filter);
  const [pack, set_pack] = useState<'unit' | 'outer'>('unit');
  const [product, set_product] = useState<MappedProduct | null>(null);
  const [busy, set_busy] = useState(false);
  const [error, set_error] = useState('');
  // 12/3 PM 결정: 초안은 자동으로 만든다. drafts에는 사용자가 직접 고쳤거나 저장본에서 불러온 초안만 둔다(없으면 제품 관리 값으로 매번 새로 만든 초안).
  const [drafts, set_drafts] = useState<Record<string, LabelDraft>>({});
  const [originals,set_originals]=useState<Record<string,LabelDraft>>({});
  const [contexts,set_contexts]=useState<Record<string,ProductionInput>>({});
  // 12/8: 현지 사업자 재사용 목록. 운영(db) = 기업 공용 DB 목록, 모의(mock) = 이 브라우저. 수출국별로 불러와 사업자명 칸 목록에 보여 주고, [저장]한 라벨의 사업자를 중복 없이 남긴다.
  // 저장소가 없으면(로그아웃·확인 중·오류) 사업자 재사용 목록을 쓰지 않는다.
  // 같은 계정의 여러 PC·탭이 서로의 최신 임시저장을 덮지 않게, 이 화면이 마지막으로 불러오거나 저장한 작업 순번(revision)을 키별로 기억한다(DB 모드).
  // 12/8(발견 사항 39): 작업 키마다 "지금 연결된 임시저장의 고유 ID + revision"을 기억한다(저장할 때 둘 다 보내 DB가 둘 다 같을 때만 덮어쓴다). 모의 저장소는 항상 null.
  const [links,set_links]=useState<Record<string,WorkLink|null>>({});
  // 12/10(유정현 확정): 화면이 불러왔거나 방금 저장한 "결과 저장본"의 ID·revision(작업 키별). 다음 결과 저장은 새 행이 아니라 이 행을 갱신한다(임시저장 연결 links와 별개).
  const [shared_links,set_shared_links]=useState<Record<string,WorkLink|null>>({});
  // 작업 재개(HOME 링크) 결과 안내와 한 번만 처리하기 위한 표시.
  const [resume_notice,set_resume_notice]=useState('');
  const resumed=useRef(false);
  // 최초 이어받기(포장 처음 전환)로 입력을 복사해 온 포장 키. 이후 포장별로 따로 관리된다는 안내에 쓴다.
  const [works,set_works]=useState<WorkSummary[]|null>(null); // null이면 [이전 작업] 목록 닫힘
  // 2026-12-13(18차): [이전 작업] 단추를 화면 제목 줄 자리(#top_bar_tools)에 둔다. 자리가 없으면 원래 자리(미리보기 아래)에 남는다.
  const [tool_slot,set_tool_slot]=useState<HTMLElement|null>(null);
  useEffect(()=>{queueMicrotask(()=>set_tool_slot(document.getElementById('top_bar_tools')));},[]);
  const [dirty,set_dirty]=useState<Record<string,boolean>>({}); // 저장 후 바뀐 내용이 있는 초안 키
  // 12/8 추가 보완(40): 작업 키별로 마지막에 저장된 내용의 지문. 저장과 무관한 때 번역 결과 등으로 화면의 저장 대상이 달라졌는지 비교한다(저장본을 불러온 직후엔 기록 없음).
  const [saved_fp,set_saved_fp]=useState<SavedFingerprints>({});
  const drift_seen=useRef<Record<string,boolean>>({});
  const [reviewer_open,set_reviewer_open]=useState(false);
  const [reviewer,set_reviewer]=useState('');
  // 2026-12-10 최유진(3단계): 실제 부착용 PDF 출력 확인 칸(출력 대상 키에 묶어, 제품·수출국·포장이 바뀌면 보이지 않는다).
  const [actual_open,set_actual_open]=useState<{part:LabelPart;key:string}|null>(null);
  const [today,set_today]=useState(()=>business_day());
  useEffect(()=>{
    let timer:number;
    const refresh=()=>{
      window.clearTimeout(timer);
      const day=business_day();
      set_today(day);
      const next=Date.parse(day+'T00:00:00+09:00')+86400000;
      timer=window.setTimeout(refresh,Math.max(100,next-Date.now()));
    };
    refresh();
    window.addEventListener('focus',refresh);
    return ()=>{window.clearTimeout(timer);window.removeEventListener('focus',refresh);};
  },[]);
  const [actual_by,set_actual_by]=useState('');
  const [actual_checks,set_actual_checks]=useState(empty_actual_checks());
  // 2026-12-13(PR #59 리뷰 ①): 출력 확인을 체크한 순간의 라벨 내용 지문. 지금 내용과 다르면 체크를 쓰지 않는다(actual_print_gate.actual_checks_for).
  const [actual_checked_key,set_actual_checked_key]=useState<string|null>(null);
  const [actual_problem,set_actual_problem]=useState<string[]>([]);
  // 2026-12-11(최유진, 담당자 요청): 법령 확인 기록의 불러오기·기록·화면·출력 조건을 뺐다. 기록 서비스(law_confirm.ts·supabase_law_confirm_repository.ts)와 DB 이관 파일은 다시 켤 때를 위해 남긴다.
  const [messages,set_messages]=useState<Record<string,string>>({});
  // 12/4 박진혁: AI 번역 결과(제품·수출국별). asked = 이 화면이 요청할 때의 원문, got = 서버가 실제로 번역한 원문. 둘이 같을 때만 적용한다.
  const [ai_store,set_ai_store]=useState<Record<string,AiEntry>>({});
  const [ai_disabled,set_ai_disabled]=useState(false);
  const ai_inflight=useRef(new Set<string>());
  // 12/8(발견 사항 31): 작업 키별 수정 번호(저장 응답 때 "저장하는 동안 더 고쳤는지" 비교)와 저장 진행 중인 작업 키(같은 작업의 중복 저장 차단).
  const edit_versions=useRef<EditVersions>({});
  const saves_in_flight=useRef(new Set<string>());
  // 12/8(번역 2차): 저장본 자동 번역·한국어 뜻 생성(AI) 진행 상태와 "응답이 올 때의 지금 화면"을 읽는 참조(렌더 뒤 갱신).
  const [ai_busy,set_ai_busy]=useState<''|'translate'|'meaning'>('');
  const ai_busy_ref=useRef(false);
  // 12/8(자동 번역): 번역·한국어 뜻은 사용자가 버튼을 누르지 않아도 자동 처리한다. 같은 요청 반복 방지 기록, 자동 처리 상태 문구, 자동으로 받은 한국어 뜻(초안·미저장 상태와 분리 보관), 주의 문구 입력 중 여부.
  const auto_tried=useRef(new Map<string,AutoState>());
  const [auto_note,set_auto_note]=useState<Record<string,string>>({});
  const [meaning_store,set_meaning_store]=useState<Record<string,Record<string,NonNullable<LabelDraft['rows'][number]['back']>>>>({});
  const [note_focus,set_note_focus]=useState(false);
  const checking_source=useRef<AbortController|null>(null);
  const [checking,set_checking]=useState(false);
  const nav_seq=useRef(0);   // 제품·수출국·포장 이동 횟수(이동했다가 되돌아와도 달라짐) — 불러오기 응답 보호용
  const list_seq=useRef(0);   // [이전 작업] 목록 새로고침 요청 번호(가장 나중 요청만 반영)
  // 12/8(08·09): 실규격 PDF 출력 실패 안내(제품·수출국·포장·A+B/A/B별). 부착 면적 입력 옆에 보이고 면적을 바꾸면 이전 면적 기준 오류로 낮춰 보인다.
  const [exact_failures,set_exact_failures]=useState<ExactFailures>({});
  const open_seq=useRef(0);   // 이전 작업 불러오기 요청 번호(가장 나중 요청만 적용)
  const load_epochs=useRef<EditVersions>({});   // 작업 키별 "저장본 불러오기·연결 변경" 번호: 저장하는 동안 번호가 바뀌었으면 늦은 저장 응답이 화면 상태를 바꾸지 않는다
  // 12/7: 직접 입력한 주의 문구 번역 상태(제품·수출국·원문별). 입력창을 벗어날 때 한 번 요청하고, 같은 원문은 다시 요청하지 않는다(실패·미승인도 기억).
  const [note_store,set_note_store]=useState<Record<string,NoteEntry>>({});
  const note_inflight=useRef(new Set<string>());
  // 12/4: [이전 작업]으로 불러온 초안은 저장 당시 그대로 둔다(다른 포장 이어받기·늦게 온 AI 결과로 바꾸지 않음).
  const [pinned,set_pinned]=useState<Record<string,boolean>>({});
  // 12/3 PM 결정: 부착 면적은 라벨 탭에서 입력한다(제품·포장별, 현재 페이지 메모리). 처음 값은 제품 관리 확인값.
  const [areas,set_areas]=useState<Record<string,AreaInput>>({});
  // 2026-12-11(최유진, 담당자 요청): 포장별 분리 출력 켜짐 여부. 값이 없으면 A·B 면적이 하나라도 있을 때 켜진 것으로 본다.
  const [split_open,set_split_open]=useState<Record<string,boolean>>({});
  // 2026-12-14(채주현, 반응형): 좁은 화면에서 라벨 필수 사항을 다 채웠으면 카드를 접어 미리보기가 바로 보이게 한다. 고칠 때 [펼치기].
  // 처음 연 작업(key)이 이미 다 채워져 있으면 접힌 채로 시작, 입력하다 다 채운 경우엔 [접기]를 눌러 접는다(입력 중 갑자기 접히지 않게). 넓은 화면은 접지 않음(CSS).
  const [prod_fold,set_prod_fold]=useState<Record<string,boolean>>({});
  const [fold_seen,set_fold_seen]=useState<string|null>(null);
  // 2026-12-12(담당자 요청): 주의 문구 [체크]를 켰는지(라벨·포장 구분별). 값이 없으면 문구가 있을 때 켜진 것으로 본다.
  const [note_open,set_note_open]=useState<Record<string,boolean>>({});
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
    }).catch(() => { if (!controller.signal.aborted) set_list_error('제품 목록 조회 실패 · 다시 조회 필요'); });
    return () => controller.abort();
  }, [list_version]);
  useEffect(() => () => {request.current?.abort();checking_source.current?.abort();}, []);
  // 12/3 화면 정리: "제품 정보 조회" 버튼을 없애고 제품을 고르면 바로 조회한다. 조회 로직은 그대로다.
  async function read_product(target = code) {
    if (!target) return;
    checking_source.current?.abort();
    set_actual_open(null);set_actual_checked_key(null);set_reviewer_open(false);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    set_busy(true); set_error('');
    try {
      const result = await load_product(target, AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]));
      if(product?.source.code===target&&product.source.item_id!==result.source.item_id)
        throw new Error('같은 코드의 제품 식별자가 달라졌습니다. 기존 작업과 대상 제품을 확인하세요.');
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
  const initial_context=selected&&country_code&&key?with_term(with_entry_flags(with_product_terms(contexts[key]??carried_context??initial_production(selected,country_code,pack),selected)),selected.date_period):null;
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
  const fresh_pure=selected&&country_code&&key?fill_from_product(selected,generate_draft(selected,country_code,pack)):undefined;   // 12/9(52): 번역 결과를 붙이기 전, 지금 원자료만으로 채운 초안(원자료 변경 줄 비교용)
  const filled_draft=selected&&fresh_pure?apply_ai_result(selected,fresh_pure,ai_result):undefined;
  // 다른 포장에서 직접 고친 공통 문구(제품명·원재료·알레르기 등)는 자동 초안에 이어받는다(불러온 초안 제외).
  const carried_draft=key&&!drafts[key]&&!pinned[key]&&other_key&&drafts[other_key]&&filled_draft?carry_edits(drafts[other_key],filled_draft):undefined;
  // 직접 고친 초안에도 AI 결과를 "고치지 않은 줄"에만 적용한다(사용자 수정 보호). 불러온 초안은 그대로.
  const with_ai=(d:LabelDraft|undefined)=>d&&selected&&key&&!pinned[key]?apply_ai_result(selected,d,ai_result):d;
  const draft_base = key ? with_ai(drafts[key]) ?? carried_draft ?? filled_draft : undefined;
  const draft_stored = draft_base&&key?merge_back(draft_base,meaning_store[key]):draft_base;   // 12/8: 자동으로 받은 한국어 뜻을 현재 문구가 같은 줄에만 붙인다(초안·미저장 상태는 바뀌지 않음)
  // 12/9(발견 사항 52): 원자료가 바뀐 저장본은 미리보기를 통째로 멈추지 않고 줄 단위로 비교한다(source_reconcile.ts). 원문이 그대로인 줄은 저장본 그대로(직접 수정 포함),
  // 바뀐 줄 중 고치지 않은 줄은 새 값을 따르고, 직접 고친 줄은 덮어쓰지 않고 "다시 확인할 줄"로 남겨 저장·내보내기를 막는다. 저장본·저장소는 바꾸지 않는다(화면 계산). 비교할 수 없으면 null → 기존처럼 멈춤.
  const original_stored = key ? with_ai(originals[key]) ?? filled_draft : undefined;
  const source_review = key&&selected&&drafts[key]&&originals[key]&&draft_stored&&draft_stored.source_signature!==source_signature(selected)?reconcile_source(originals[key],draft_stored,fresh_pure,filled_draft,undefined):null;
  const reconciled = source_review?.draft ?? draft_stored;
  const checked_draft = reconciled&&selected&&reconciled.source_signature===source_signature(selected)
    ?with_edited_emphasis(selected,reconciled):reconciled;
  // 미리보기 문구를 먼저 확정해야 이전 확인으로 SG 영양표 등의 표시 여부를 결정하지 않는다.
  const context=initial_context&&checked_draft?current_checks(initial_context,checked_draft.rows):initial_context;
  const references=selected?source_references(selected,pack):{};
  const production=context&&selected&&country_code&&context.batch_id.trim()&&context.export_id.trim()?review_production(selected,country_code,pack,context):undefined;
  const incomplete_context=Boolean(key&&contexts[key]&&!production);
  const regulations=selected&&country_code?review_regulations(selected,country_code,pack):null;
  const nutrients=selected&&country_code?review_nutrition(selected,parse_alcohol_pct(alcohol_pct),context?.organic_acid_g,context?.country_answers?.nutrition_evidence):null;
  const nutrition=nutrients&&country_code?review_nutrition_label(nutrients,country_code,pack,sg_required_nutrients(context?.output_checks)):null;
  const evidence=regulations&&country_code?regulatory_evidence(country_code,regulations):null;
  const review = selected && country_code && regulations && nutrition ? summarize_review(selected,country_code,pack,{
    ingredients:review_ingredients(selected), allergens:review_allergens(selected,country_code), nutrition, regulations,
  }) : null;
  const auto_draft=filled_draft&&review?attach_review(filled_draft,review):filled_draft;
  const draft=checked_draft&&review&&key&&!drafts[key]?attach_review(checked_draft,review):checked_draft;
  const original = source_review?.original ?? (original_stored===filled_draft?auto_draft:original_stored);
  const source_conflicts = source_review?.conflicts.map(c=>c.label_ko) ?? [];   // 사용자가 직접 고친 줄 중 바뀐 원자료와 맞는지 다시 확인해야 하는 줄(해소 전까지 저장·내보내기 차단)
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
      .catch(()=>set_ai_store(old=>({...old,[flight]:{status:'failed',message:'AI 번역 요청 실패',asked,got:null}})))
      .finally(()=>ai_inflight.current.delete(flight));
  },[ai_key,ai_request_json,ai_disabled,ai_has_work,ai_store,product_code,country_code,key,pinned]);
  // 직접 고친(또는 불러온) 초안이 만든 뒤 제품 관리 원자료가 바뀌면 미리보기를 멈추고 [새 값으로 다시 채우기]를 안내한다.
  const source_changed=Boolean(draft&&selected&&draft.source_signature!==source_signature(selected));
  const stale=incomplete_context||source_changed;
  const live_draft=draft&&!stale?apply_production(draft,production):undefined;
  const area_key=selected&&country_code?area_key_of(selected.source.code,country_code,pack):null;
  const product_area=selected?product_label_area(selected,pack):null;
  const area_input:AreaInput|null=area_key?areas[area_key]??{w:product_area?String(product_area.width_mm):'',h:product_area?String(product_area.height_mm):''}:null;
  const area_mm=(v:string)=>{const n=Number(v);return v.trim()&&Number.isFinite(n)&&n>0&&n<=5080?n:null;};
  const label_area=area_input&&area_mm(area_input.w)&&area_mm(area_input.h)?{width_mm:area_mm(area_input.w)!,height_mm:area_mm(area_input.h)!}:null;
  const output=selected&&draft&&review&&nutrition&&evidence&&live_draft?build_output(selected,live_draft,review,nutrition,evidence,production,label_area):null;
  // 12/8(발견 사항 40·45): 비동기 응답이 도착했을 때 "지금 화면"을 읽기 위한 최신 값(렌더마다 갱신하는 읽기용 참조). 저장 대상 스냅샷 비교와 불러오기 응답의 적용 여부 판단에 쓴다.
  const latest=useRef<{selection:OpenSelection;dirty:Record<string,boolean>;payload:(k:string)=>SavePayload|null;screen:string|null;final_reasons:string[];final_key:string|null}>({selection:{},dirty:{},payload:()=>null,screen:null,final_reasons:[],final_key:null});
  const payload_of=(k:string):SavePayload|null=>key===k&&output&&original?{base:apply_production(original,production),output,area_input:area_input??undefined}:null;
  // 저장한 뒤 번역 결과 등으로 저장 대상 내용이 달라졌으면(사용자 입력이 아니어도) 미저장으로 본다. 자동 재저장은 하지 않고, 저장된 과거 이력도 바꾸지 않는다.
  const drift=drifted_since_save(saved_fp,key,key&&saved_fp[key]!==undefined?payload_of(key):null);
  const dirty_now=drift&&key&&!dirty[key]?{...dirty,[key]:true}:dirty;
  const selection_json=JSON.stringify({country:country_code,code,pack});
  const last_selection=useRef(selection_json);
  useEffect(()=>{
    latest.current={selection:{country:country_code,code,pack},dirty:dirty_now,payload:payload_of,screen:key,final_reasons:latest.current.final_reasons,final_key:latest.current.final_key};
    if(last_selection.current!==selection_json){last_selection.current=selection_json;nav_seq.current+=1;}   // 어떤 경로로든 제품·국가·포장이 바뀌면 불러오기 응답 보호용 이동 횟수를 올린다(핸들러에서 먼저 올리는 경우는 중복이어도 무해)
    if(key){if(drift){if(!drift_seen.current[key]){drift_seen.current[key]=true;bump_edit_version(edit_versions.current,key);}}else drift_seen.current[key]=false;}   // 번역 결과 반영도 사용자 수정과 같은 수정 번호를 올려, 그 작업을 불러오는 중이던 응답이 덮지 않게 한다
  });
  // 저장(임시저장 포함)하지 않은 변경이 있으면 새로고침·종료 때 알린다.
  const has_work=Object.values(dirty_now).some(Boolean);
  useEffect(()=>{
    if(!has_work)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[has_work]);
  const current_ref=useRef<{key:string|null;drafts:Record<string,LabelDraft>;originals:Record<string,LabelDraft>;shown:LabelDraft|undefined;shown_orig:LabelDraft|undefined}>({key:null,drafts:{},originals:{},shown:undefined,shown_orig:undefined});
  useEffect(()=>{current_ref.current={key,drafts,originals,shown:draft,shown_orig:original};});
  // 부착 면적은 이 탭에서 입력하므로 제품 관리 미확인 목록에서 뺀다.
  const missing_fields=selected?selected.missing_fields.filter(field=>field.key!=='product.label_size'&&field.key!=='product.outer_label_size'):[];
  const active_review=output?.review??review;
  const active_evidence=output?.evidence??evidence;
  const message=key?messages[key]:'';
  const report=(text:string)=>{if(key)set_messages(old=>({...old,[key]:text}));};
  const blocked=busy||Boolean(error||list_error);
  // 저장·출력 요청이 기다리는 동안 다른 화면, 수정본, 승인자 또는 확인 상태로 바뀌었는지 검사한다.
  const validation_screen=useRef<()=>string>(()=>'');
  useLayoutEffect(()=>{
    validation_screen.current=()=>{
      const payload=key?payload_of(key):null;
      return JSON.stringify([key,payload&&payload_fp(payload),reviewer_open,reviewer,actual_open,actual_by,actual_checks,
        actual_checked_key,blocked,today,account.mode,source_conflicts,links[key??''],shared_links[key??'']]);
    };
  });
  async function verify_latest(manual=false){
    if(!selected||!key||blocked||checking_source.current)return false;
    const controller=new AbortController();
    const nav=nav_seq.current,version=edit_version_of(edit_versions.current,key),snapshot=validation_screen.current();
    checking_source.current=controller;
    set_checking(true);
    const valid=()=>!controller.signal.aborted&&nav_seq.current===nav&&edit_version_of(edit_versions.current,key)===version
      &&snapshot===validation_screen.current();
    const result=await refresh_source(selected,()=>load_product(selected.source.code,
      AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])),valid);
    if(checking_source.current!==controller)return false;
    checking_source.current=null;
    set_checking(false);
    if(controller.signal.aborted||nav_seq.current!==nav)return false;
    if(result.kind==='stale'||!valid()){
      report('조회 중 작업이 바뀌었습니다. 현재 입력을 확인하고 다시 시도하세요.');
      return false;
    }
    if(result.kind==='same'){
      if(manual)report('제품 관리의 최신 자료와 일치합니다.');
      return true;
    }
    set_reviewer_open(false);set_actual_open(null);set_actual_checked_key(null);set_actual_checks(empty_actual_checks());
    if(result.kind==='changed'){
      set_product(result.product);
      set_options(old=>old?.map(o=>o.code===code?{...o,name_ko:result.product.source.name_ko}:o)??null);
      mark_dirty();
      report('제품 관리 정보가 변경되었습니다. 수정 문구와 이전 입력을 대조하고 저장·출력을 다시 진행하세요.');
    }else report(result.kind==='different_product'?'같은 코드의 제품 식별자가 바뀌었습니다. 대상 제품을 확인하세요.':
      '최신 제품 정보를 확인하지 못했습니다. 입력은 유지됩니다. 다시 조회한 후 저장·출력하세요.');
    return false;
  }
  const mark_dirty=(k:string|null=key)=>{if(k){bump_edit_version(edit_versions.current,k);set_dirty(old=>old[k]?old:{...old,[k]:true});}};
  // 12/3 PM 결정: [저장]은 라벨 필수 사항의 빨간 칸이 없을 때만 누를 수 있다.
  const missing=context?required_missing(context,selected?.date_period,Boolean(label_area)):[];
  if(key&&context&&fold_seen!==key){set_fold_seen(key);set_prod_fold(old=>key in old?old:{...old,[key]:missing.length===0});}
  const prod_done=Boolean(context)&&missing.length===0;
  const prod_folded=Boolean(key&&prod_done&&prod_fold[key]);
  // 12/3 박진혁: [저장]은 빈 필수 칸(missing)뿐 아니라 명확한 입력 오류(날짜 순서·사업자 소재국 등)가 있어도 막는다. 임시저장은 그대로 허용.
  // 저장은 확인 담당자 기록일 뿐 법적 승인·실제 부착용 출력 허용이 아니다(출력 모델 legal_approval·print_ready는 계속 false).
  // 12/6(E12): 소재국 기본값 KR만 남은 수출자는 입력한 것으로 보지 않는다(workspace_state의 exporter_entered).
  const exporter_entered=is_exporter_entered(context?.exporter??null);
  // 12/9(59 보완): LOT 생략 조건은 생산분 식별자가 없는 기본 상태에서도 보여야 하므로 입력값으로 따로 계산해 합친다(같은 문장은 한 번만).
  const lot_problem=selected&&country_code&&context?lot_omission_problem(selected,country_code,context):null;
  // 2026-12-10(최유진, 2단계): 출력 전 사람이 확인해야 하는 항목(복합 원재료·SG 영양정보 패널 의무 여부·SG 기한 글자 크기 등). 체크 전에는 라벨 필수 사항 확인 필요(최종 저장 차단).
  // 2026-12-10(최유진, 4단계 후속): 비어 있는 조건부 항목(조리 방법, 외박스 보관 방법)은 "해당 없음" 확인을 보이고, 체크하면 라벨에서 줄을 뺀다(hidden_rows).
  const draft_rows=(output?.draft??live_draft??draft)?.rows;
  // 2026-12-13: 개별포장 보관 방법의 조건부 여부(FR DLC·냉동·냉장, SG 냉장이면 필수) — output_checks.storage_is_conditional.
  const storage_conditional=country_code?storage_is_conditional(country_code,pack,context?.output_checks,selected?.fields.find(f=>f.key==='product.storage_condition'&&f.status==='confirmed'&&f.usable)?.raw):pack==='outer';
  const empty_conditional=conditional_row_keys(pack,storage_conditional).filter(k=>draft_rows?.some(r=>r.key===k&&!r.text.trim()));
  const conditional_omitted=country_code?omitted_conditional_keys(country_code,pack,draft_rows,context?.output_checks,storage_conditional):[];
  // 국가별 추가 확인도 출력하는 줄로만 판단한다.
  // 12/7(E06 등): 제조일·로트 번호를 입력하지 않기로 했으면 미리보기·PDF에서 그 줄을 뺀다.
  // 2026-12-10(최유진, 2단계): SG 영양정보 패널은 영양·건강 강조 등이 있을 때만 의무(식품규정 8A·184C). 수치를 낼 수 없고 담당자가 의무 대상 아님을 확인했으면 라벨에서 뺀다.
  const sg_nip_omitted=country_code==='sg'&&sg_nip_omit(context?.output_checks);   /* 2026-12-12(PR #59 리뷰 ①): "표시 의무 없음"만 골랐을 때 + [빼기] — 있음·없음 동시 선택이면 패널 유지 */
  // 2026-12-12(담당자 결정): SG 제조원은 선택 표시(비어 있으면 줄 뺌, label_output), 알레르기 별도 줄은 [확인]에서 빼기를 체크하면 뺀다(원재료 줄에 구체 이름 표시가 전제).
  // 2026-12-12(담당자 결정): 알레르기 별도 줄은 항상 남긴다(빼기 선택 없음).
  // 2026-12-12: 제조일은 기한 자동 계산용 — 입력해도 라벨(미리보기·출력)에 넣지 않는다.
  // 2026-12-12: 제조원은 두 나라 모두 선택 표시·입력 칸 없음 → 라벨에서 항상 뺀다(제품 관리에서 미리 채운 이름 포함).
  // 2026-12-13(담당자 결정): SG는 로트 번호를 비워도 LOT 줄을 라벨에 남겨 두고(자리표시 + [확인]), LOT 줄 [확인]으로 생략 조건을 채웠을 때만 뺀다. FR은 그대로.
  const hidden_rows=new Set<string>(['production_date',...(context?.lot_enabled===false&&(country_code!=='sg'||!lot_problem)?['lot']:[]),...(sg_nip_omitted?['nutrition']:[]),...conditional_omitted]);
  const without_date=<T extends {key:string}>(rows:T[]|undefined)=>hidden_rows.size?rows?.filter(r=>!hidden_rows.has(r.key)):rows;
  const allergens=selected&&country_code?allergen_summary(selected,country_code,ai_result):null;
  const country_result=selected&&country_code&&context&&nutrients&&draft_rows&&!stale
    ?country_review({country:country_code,pack,product:selected,rows:without_date(draft_rows)!,nutrients,input:context,allergens:allergens??undefined}):null;
  const printed_claims=country_result?.packaging.visible??'';
  const out_checks=country_code&&context?output_checks(country_code,pack,{
    sg_lot_empty:country_code==='sg'&&!context.lot.value.trim(),
    sg_nutrition_held:Boolean(nutrition?.label_held_reasons.length),
    sg_nip_duty_none:sg_nip_duty_none_only(context?.output_checks),
    sg_nip_duty_yes:sg_nip_duty_yes_only(context.output_checks),
    empty_conditional,storage_conditional,frozen:selected?.fields.some(f=>f.key==='product.storage_condition'&&f.raw==='냉동'),
    gluten_free_claim:gluten_free_claim([selected?.product_name.en,selected?.product_name.ko,draft_rows?.find(r=>r.key==='product_name')?.text])||gluten_free_claim([printed_claims]),
    organic:organic_wording(printed_claims)||Boolean(selected&&has_organic(selected.components))||Boolean(draft_rows?.some(r=>['product_name','ingredients','precaution'].includes(r.key)&&organic_wording(r.text)))}):[];
  const check_problems=output_check_problems(out_checks,context?.output_checks);
  if(context?.source_recheck)check_problems.push('제품 변경 전 입력한 포장 문구와 대조 근거를 다시 확인하세요.');
  const expiry=printed_expiry(context);
  const date_notice=country_code?expiry_review(country_code,expiry,today):null;
  if(date_notice?.hold)check_problems.push(date_notice.message);
  check_problems.push(...(country_result?.problems??[]));
  const extra_errors=[...(lot_problem?[lot_problem]:[]),...check_problems];
  const input_errors=[...new Set([...production_input_errors(missing,active_review?.groups.find(g=>g.id==='production')?.reasons??[],exporter_entered),...extra_errors])];
  const save_blocked=missing.length>0||input_errors.length>0;
  const product_name=options?.find(o=>o.code===code)?.name_ko??code;
  // 12/3 PM 결정: [임시저장]·[저장]·[이전 작업]. 12/8: 저장 위치는 모드에 따라 다르다 — 모의(mock) = 이 브라우저(개발용), 운영(db) = 로그인 계정의 DB. 저장소가 없으면 저장하지 않는다.
  const mode_note=account.mode==='db'?'계정에 저장':'이 브라우저(개발용 모의 저장소)';
  // 2026-12-14(PR #72 검토 ①②): PDF를 내보내면 완료 기록을 자동으로 남기던 31차 방식을 뺐다(인쇄 취소·포장 전환 때 잘못 저장됨). 최종 저장은 [저장] 단추로만.
  async function save_work(state:'temp'|'final'){
    if(!can_save||!work_repo||!key||!selected||!output||!original||blocked||stale||source_conflicts.length)return;
    if(!await verify_latest())return;
    const at_save=expiry_review(output.draft.country,expiry);
    if(state==='final'&&at_save?.hold){set_today(business_day());report(at_save.message);return;}
    if(state==='final'&&final_gate.length){report(final_blocker_message(final_gate));return;}   // 12/8(35): 버튼 비활성화와 별개로 실제 저장 함수에서도 다시 확인
    if(state==='final'&&(save_blocked||!reviewer.trim()))return;
    const k=key;
    try{
      const info={product_code:selected.source.code,product_name};
      const base=apply_production(original,production),now=new Date();
      // 12/8(발견 사항 29~31): 저장·충돌·진행 중 중복·저장 중 추가 수정 판단은 save_session.run_save가 맡는다(저장소 오류를 그대로 전달, 자동 재시도 없음).
      const updates_shared=state==='final'&&Boolean(shared_links[k]);   // 12/10: 불러온 결과 저장본을 고치는 저장이면 본인 임시저장은 DB에 그대로 남는다(연결도 그대로 둔다)
      const run=await run_save({repo:work_repo,in_flight:saves_in_flight.current,versions:edit_versions.current,loads:load_epochs.current,key:k,state,info:state==='final'?{...info,reviewer}:info,base,output,now,area_input:area_input??undefined,base_link:links[k]??null,shared_link:shared_links[k]??null,current_payload:kk=>latest.current.payload(kk),final_blockers:kk=>final_reasons_for({key:latest.current.final_key,reasons:latest.current.final_reasons},kk,final_gate.map(b=>b.title))});
      if(run.kind==='blocked'){report(`최종 저장 전 해결 필요(임시저장 가능) · ${run.reasons.slice(0,4).join(' / ')}`);return;}   // 확인 창이 열린 뒤 상태가 바뀐 경우 등: 저장소를 부르지 않았고 입력·미저장 상태는 그대로
      if(run.kind==='busy'){report('저장 중 · 완료 후 다시 시도');return;}
      if(run.kind==='failed'&&run.reason==='not_deployed')set_runtime_works('rpc_missing');   // 저장 함수를 찾지 못함 → 저장만 '준비 중'으로 막고 이전 작업 조회는 유지
      if(run.kind==='failed'){report(failure_messages[run.reason]);return;}   // 실패를 성공으로 표시하지 않는다(DB 저장 실패를 브라우저 저장으로 대신하지도 않고 입력·미저장 상태도 그대로)
      const result={work:run.work};
      // 12/8: DB 저장이 성공한 뒤에만 HOME 이어서 하기 목록(같은 계정의 메모리 목록)을 갱신한다. 목록 갱신이 실패해도 저장 결과·안내는 바뀌지 않는다.
      // 12/10(PR #40 검토 7): 결과 저장본을 수정한 저장은 내 임시저장을 지우지 않으므로 HOME 임시저장 목록에서 빼지 않는다(예전에는 DB에 임시저장이 남는데 목록만 1→0이 됐다). 새 결과 저장은 임시저장이 정리되므로 기존대로 뺀다.
      if(account.mode==='db'&&!updates_shared){try{home_work_saved(account.user_id,summary_of(result.work));}catch{/* 목록 갱신 실패는 저장 성공과 별개 */}}
      if(works)void refresh_works();
      // 12/8(발견 사항 39): 저장하는 동안 같은 작업 키에 다른 저장본을 불러왔거나 연결이 바뀌었으면 이 응답으로 화면의 임시저장 연결(ID·revision)·미저장 상태·메시지를 바꾸지 않는다(서버에는 저장된 사실만 남음).
      if(run.load_changed)return;
      set_saved_fp(old=>({...old,[k]:run.fp}));   // 12/8(40): 저장된 내용의 지문을 기록(저장을 시작한 시점 내용). 이후 번역 결과 등으로 화면의 저장 대상이 달라지면 미저장으로 표시
      if(!updates_shared)set_links(old=>({...old,[k]:run.link}));   // 서버가 돌려준 ID·revision을 응답이 속한 작업 키에만 반영(새 최종 저장이면 임시저장이 정리되므로 연결 해제, 결과 저장본 수정이면 임시저장 연결 유지)
      if(state==='final')set_shared_links(old=>({...old,[k]:shared_link_of(result.work)}));   // 12/10: 저장한 결과 저장본을 다음 저장의 수정 기준으로 기억(같은 결과를 계속 고치면 새 행이 아니라 이 행을 갱신)
      // 저장하는 동안 더 고친 내용이 있으면 미저장(dirty) 상태를 지우지 않고 최신 입력은 그대로 둔다(저장된 것은 저장을 시작한 시점의 내용).
      if(!run.edited_since)set_dirty(old=>({...old,[k]:false}));
      if(run.edited_since)set_dirty(old=>old[k]?old:{...old,[k]:true});   // 12/8(40): 사용자 수정뿐 아니라 번역 결과 반영 등으로 저장 대상이 달라졌어도 미저장 상태를 유지(이미 저장됐던 화면이면 다시 미저장으로 표시)
      set_reviewer_open(false);
      const text_base=state==='final'?`저장 완료 · 확인 ${result.work.reviewer} · ${saved_time(result.work.saved.saved_at)} · ${mode_note}`:`임시저장 · ${saved_time(result.work.saved.saved_at)} · ${mode_note}`;
      const text=run.edited_since?`${text_base} · 저장 중 수정한 내용 미저장(다시 저장 필요)`:text_base;
      set_messages(old=>({...old,[k]:text}));
    }catch(cause){if(cause instanceof AccountChangedError)return;report(cause instanceof Error?cause.message:'저장 실패');}
  }
  // 12/3 PM: 내보내기. 지금 보이는 라벨 미리보기(출력 모델이 있으면 그 문구)를 그대로 내보낸다.
  const export_rows=without_date((output?.draft??live_draft)?.rows);
  const identity=export_identity(context,export_rows,sg_nip_omitted?null:nutrition,area_input);
  // 2026-12-11(최유진): 출력 전 확인을 미리보기 줄([확인] 표시)과 왼쪽 목록으로 나눈다. 미리보기가 저장 당시 화면(stale)이거나 조작이 막혔으면 모두 왼쪽에 둔다.
  const sheet_rows=draft&&!stale?without_date((output?.draft??live_draft??draft).rows):undefined;
  const split_checks=split_output_checks(out_checks,sheet_rows&&context&&!blocked?sheet_rows.map(r=>r.key):null);
  // 입력칸·미리보기에 빨갛게 보이는 사유와 보이는 곳 → 라벨 검토 결과에는 "어디에 몇 건"만(차단 사유 extra_errors는 그대로).
  const inline_errors=[...(lot_problem?[{text:lot_problem,place:'로트 번호'}]:[]),...check_problems.map(text=>({text,place:'미리보기 [확인]'}))];
  const export_meta=():ExportMeta|null=>country_code?{product_name,country:country_code,pack,identity,area:label_area??output?.dimensions??null,now:new Date()}:null;
  // 12/7: 엑셀(.xlsx) 내보내기는 기업 의견으로 출력 기능에서 뺐다(내보내기 메뉴는 PDF만). label_export.ts의 엑셀 서비스 코드는 지우지 않고 화면에서만 연결을 끊었다.
  // PDF: CI/PL 탭처럼 브라우저 인쇄 창(대상 "PDF로 저장")을 쓴다. 라벨 시트만 인쇄한다(print_label).
  // 12/7(기업 답변): A(제품 정보)·B(영양정보)·A+B 선택. 지금 미리보기 내용을 영양정보 기준으로 나눌 뿐 문구는 바꾸지 않는다.
  // 12/7(채주현 피드백 7·8): 포장을 처음 바꿀 때만 지금 포장의 입력을 새 포장으로 복사한다(최초 이어받기). 이후에는 포장별로 따로 관리하며, 새 포장에 이미 입력·저장본이 있으면 덮어쓰지 않는다.
  function switch_pack(next:'unit'|'outer'){
    if(next===pack)return;
    nav_seq.current+=1;
    if(selected&&country_code&&key){
      const to_key=draft_key(selected,country_code,next);
      const copied=snapshot_on_switch(contexts,pinned,key,to_key,next);
      if(copied!==contexts)set_contexts(copied);
    }
    set_pack(next);set_reviewer_open(false);
  }
  // 12/7 실규격 PDF 통합(STEP 2): 입력한 부착 면적과 같은 크기의 한 페이지 검토본. A(제품 정보)·B(영양정보)는 각각의 면적, A+B는 합본 면적을 쓴다.
  // 면적은 입력칸 값만 쓰고(비어 있거나 잘못되면 제품 기본값으로 대신하지 않고 차단), 안 들어가면 자동 축소·잘림·추가 페이지·A4 전환 없이 기존 상태 메시지로 사유를 알린다.
  // 2026-12-13(담당자 결정): 화면 이름에서 A·B를 없애고 제품 정보·영양 정보·전체로 쓴다.
  const part_titles:Record<LabelPart,string>={all:'전체',info:'제품 정보',nutrition:'영양 정보'};
  // 08·09: 실규격 PDF 실패 안내를 부착 면적 입력 옆에 보인다. 지금 면적이 실패 때와 같으면 오류, 바뀌었으면 "이전 면적 기준" 안내(성공 아님)로 낮추고 면적과 무관한 오류는 그대로 둔다.
  const exact_notice=(size:{w:string;h:string},part:LabelPart)=>{
    if(!area_key)return null;
    const cur={...size,compact:area_input?.compact};
    const v=failure_view(exact_failures,area_key,part,cur);
    return <>{v.errors.length>0&&<span role="alert" className={`${styles.warn} ${styles.area_error}`}>{part_failure_text(part_titles[part],v.errors)}</span>}{v.stale&&<span role="status" className={`${styles.muted} ${styles.area_error}`}>{part_titles[part]}: {v.stale}</span>}</>;
  };
  // 2026-12-10(3단계): actual이 있으면 실제 부착용(워터마크 없음)이다. 같은 복사본의 실측값으로 actual_print_gate를 다시 판정하고, 막히면 인쇄 창을 열지 않는다.
  async function export_pdf_exact(part:LabelPart,actual?:{request:ActualRequest;by:string}){
    const meta=export_meta();
    const source=document.getElementById('label_print_source')?.querySelector('[data-label-sheet]');
    if(!meta||!source||!export_rows||!area_input||source_conflicts.length)return;
    const input=part==='all'?area_input:{...(area_input.parts?.[part]??{w:'',h:''}),compact:area_input.compact};
    const ak=area_key;   // 이 출력 대상(제품·수출국·포장)의 키 — 응답이 늦게 와도 다른 대상의 안내를 바꾸지 않는다
    const checked=validate_exact_area(input.w,input.h);
    if(!checked.ok){set_exact_failures(old=>with_failure(old,ak!,part,input,[checked.reason]));if(actual)set_actual_problem([checked.reason]);report('');return;}
    try{
      const result=await print_label_exact(source,{...checked.area,compact:area_input.compact},export_file_name({...meta,part,actual:Boolean(actual)},'pdf'),part,actual?.request,country_code?min_x_height_mm(country_code):undefined);
      if(actual){   // 실제 부착용: 막힌 사유는 출력 확인 칸에 보인다. 실규격(면적·글자 크기) 사유는 부착 면적 옆에도 남긴다
        if(result.ok){set_exact_failures(old=>without_failure(old,ak!,part));set_actual_problem([]);set_actual_open(null);const done=`PDF ${part_titles[part]} 준비 · ${checked.area.width_mm}×${checked.area.height_mm}mm · 확인 담당자 ${actual.by} · 저장 시 배율 100%·여백 없음 확인 · 인쇄본 실측 후 부착`;report(done);}
        else{const reasons=result.reasons??[result.reason];set_actual_problem(reasons);if(!result.reason.startsWith('PDF 출력 차단'))set_exact_failures(old=>with_failure(old,ak!,part,input,reasons));report('');}
        return;
      }
      if(result.ok)set_exact_failures(old=>without_failure(old,ak!,part));   // 성공한 출력 대상의 기록만 지운다(다른 대상·다른 종류 오류는 그대로). 성공은 "준비"일 뿐 실제 측정·부착 검증이 아니다
      else set_exact_failures(old=>with_failure(old,ak!,part,input,result.reasons??[result.reason.replace('실규격 PDF 출력 차단 ·','').trim()]));
      report(result.ok?`PDF ${part_titles[part]} 준비 · ${checked.area.width_mm}×${checked.area.height_mm}mm · 저장 시 배율 100%·여백 없음 확인 · 검토본(실제 부착 불가)`:'');   // 12/10: 정상 상태 안내를 필요한 조치만 남기고 간소화   // 실패 안내는 부착 면적 입력 옆(exact_failures)에 보인다
    }catch{set_exact_failures(old=>with_failure(old,ak!,part,input,['출력 준비 중 오류 발생']));if(actual)set_actual_problem(['출력 준비 중 오류 발생']);report('');}
  }
  // 12/8(34): 작업 저장소 오류를 종류별로 안내한다(미적용·권한·로그인·연결). 막는 종류(표 없음·권한 거절)만 기억하고, 그 밖은 입력 보존·다시 시도 안내.
  function works_failure(e:unknown,fallback:string){
    if(e instanceof AccountChangedError)return;
    const kind=classify_store_error(e,work_store_objects);
    if(!store_gate(kind).list)set_runtime_works(kind);
    report(kind==='error'?fallback:(store_notice.works[kind]??fallback));
  }
  // 12/8(자동 번역 · 사용자 요구사항 정정): 번역·한국어 뜻은 사용자가 버튼을 누르지 않아도 자동 처리한다(아래 useEffect). 사용자 화면에 [저장본 미번역 번역]·[한국어 뜻 확인] 버튼은 없다.
  // 1) 불러온(고정) 저장본의 미번역 문구만 자동 번역: 고정 보호는 해제하지 않는다. 요청 시점에 미번역이던 번역 대상 줄(제품명·원재료·알레르기·보관·조리)만 바꾸고 직접 수정한 줄·생산분(제조일·기한·LOT·사업자)·면적·수치·이미 번역된 줄은 그대로다.
  //    늦은 응답(문구·원자료·국가·연결 번호가 바뀜)은 적용하지 않고, 번역이 적용된 줄만 원본 기준선도 맞춘다(48번, assert_pair 유지). 자동 저장하지 않는다(적용 후 미저장 상태).
  //    요청은 새 초안과 같은 기존 /api/labels/translate(같은 요청 해시·승인 검사·호출 한도)라 자동 처리여도 외부 전송 승인 정책은 그대로다 — 미승인이면 서버가 막고 원문·검토 필요 상태를 유지한다.
  // 2) 이미 목표 언어인 문구(SG 영어·FR 프랑스어, 직접 입력 포함)의 한국어 뜻만 자동 생성: 번역문은 바꾸지 않고, 받은 뜻은 문구가 같은 줄에만 붙는다(for_text). 정확한 요청 내용이 승인된 경우에만 서버가 보낸다.
  // 같은 요청은 한 번만(should_auto_request), 진행 중·완료·미승인·꺼짐은 다시 보내지 않고, 일시 실패만 2분 뒤 한 번 재시도한다. 입력 중에는(주의 문구 입력창 포커스·1.2초 안의 연속 변경) 보내지 않는다.
  const note_auto=(k:string,text:string)=>set_auto_note(old=>({...old,[k]:text}));
  async function translate_saved(){
    if(!key||!selected||!country_code||!draft||!pinned[key]||source_changed||stale||ai_busy_ref.current)return;
    const k=key,cc=country_code,product=selected,keys=untranslated_row_keys(draft);
    if(!keys.length)return;
    // 12/9(52 보완): 원자료가 바뀐 저장본은 화면이 줄 단위로 정리한 초안(draft)을 보여 준다. 직접 고친 줄이 새 원자료와 맞는지 다시 확인할 줄이 남아 있으면 정리 결과를 저장 상태로 확정하지 않으므로(확인 표시가 사라지지 않게) 번역은 그 확인 뒤에 한다.
    if(source_conflicts.length)return;
    const guard=make_guard(product,draft,keys),expected=JSON.stringify(build_ai_request(product,cc));
    const epoch=edit_version_of(load_epochs.current,k);   // 요청 뒤 같은 작업본을 다시 불러오면(연결 번호가 바뀜) 이전 요청의 결과를 적용하지 않는다
    const fp=auto_fingerprint('translate',k,epoch,`${JSON.stringify(guard.texts)}|${expected}`);
    if(!should_auto_request(auto_tried.current,fp,now_ms()))return;
    auto_tried.current.set(fp,{status:'pending',at:now_ms()});
    ai_busy_ref.current=true;set_ai_busy('translate');note_auto(k,'');
    const done=(status:string)=>auto_tried.current.set(fp,{status,at:now_ms()});
    try{
      const res=await fetch('/api/labels/translate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:product.source.code,country:cc})});
      const body=await res.json() as {status?:string;message?:string;result?:AiResult;request?:unknown};
      if(body.status==='disabled')set_ai_disabled(true);
      if(body.status!=='ok'||!body.result){done(body.status??'failed');note_auto(k,body.status==='not_approved'?'자동 번역 미승인 — 외부 전송 승인 없음 · 원문 유지(검토 필요)':(body.message??'자동 번역 수신 실패 · 저장본 유지(검토 필요)'));return;}
      if(JSON.stringify(body.request)!==expected){done('invalid');note_auto(k,'번역 요청과 현재 원자료 불일치 · 미적용 · 저장본 유지');return;}
      const stored=current_ref.current.drafts[k],stored_orig=current_ref.current.originals[k];
      // 정리된 초안(새 원자료 서명)이 있으면 그 초안에 번역을 적용한다. 저장된 옛 서명 초안에 적용하면 서명 불일치로 모든 번역이 거절된다.
      const cur=source_review?current_ref.current.shown:stored,cur_orig=source_review?current_ref.current.shown_orig:stored_orig;
      if(!stored||!stored_orig||!cur||!cur_orig||edit_version_of(load_epochs.current,k)!==epoch){done('invalid');note_auto(k,'요청 후 저장본 변경(다시 불러옴 등) · 번역 결과 미적용 · 저장본 유지');return;}
      const out=apply_selective_translation(product,cur,body.result,guard);
      if(!out.applied.length){done('done');note_auto(k,'');return;}
      // 저장이 assert_pair(원본 초안 ↔ 현재 초안)를 통과하도록 번역이 실제로 적용된 줄만 원본 초안의 같은 줄도 맞춘다. 맞출 수 없으면 현재 초안도 바꾸지 않고 적용을 취소한다.
      const next_orig=sync_original_rows(cur_orig,out.draft,out.applied);
      if(!next_orig){done('invalid');note_auto(k,'저장본 원본 기준 불일치 · 번역 결과 미적용 · 저장본 유지');return;}
      set_drafts(old=>old[k]===stored?{...old,[k]:out.draft}:old);   // 그사이 초안이 또 바뀌었으면 덮어쓰지 않는다
      set_originals(old=>old[k]===stored_orig?{...old,[k]:next_orig}:old);
      mark_dirty(k);done('done');
      note_auto(k,'');
    }catch{done('failed');note_auto(k,'자동 번역 요청 실패 · 저장본 유지(검토 필요)');}
    finally{ai_busy_ref.current=false;set_ai_busy('');}
  }
  async function confirm_meaning(){
    if(!key||!selected||!country_code||!draft||stale||ai_busy_ref.current)return;
    const k=key,cc=country_code,product=selected,req=build_meaning_request(draft);
    if(!meaning_request_has_work(req))return;
    const fp=auto_fingerprint('meaning',k,edit_version_of(load_epochs.current,k),JSON.stringify(req));
    if(!should_auto_request(auto_tried.current,fp,now_ms()))return;
    auto_tried.current.set(fp,{status:'pending',at:now_ms()});
    ai_busy_ref.current=true;set_ai_busy('meaning');note_auto(k,'');
    const done=(status:string)=>auto_tried.current.set(fp,{status,at:now_ms()});
    try{
      const res=await fetch('/api/labels/meaning',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:product.source.code,country:cc,items:req.items})});
      const body=await res.json() as {status?:string;message?:string;results?:MeaningResult[];model?:string;request?:unknown};
      if(body.status==='disabled')set_ai_disabled(true);
      if(body.status!=='ok'||!body.results){done(body.status??'failed');note_auto(k,body.status==='not_approved'?'한국어 뜻 자동 생성 미승인 — 외부 전송 승인이 없어 한국어 뜻은 검토 필요로 남겨요':(body.message??'한국어 뜻 수신 실패(검토 필요)'));return;}
      if(JSON.stringify(body.request)!==JSON.stringify(req)){done('invalid');note_auto(k,'요청 내용 불일치 · 한국어 뜻 미적용(검토 필요)');return;}
      const cur=current_ref.current.key===k?current_ref.current.shown:undefined;
      if(!cur){done('invalid');note_auto(k,'화면 변경 · 한국어 뜻 미적용');return;}
      const out=apply_meaning_results(cur,req,body.results,body.model??'');   // 문구가 요청 때와 같은 줄에만(for_text)
      if(!out.applied.length){done('done');note_auto(k,'');return;}
      const entries=Object.fromEntries(out.applied.map(id=>[id,out.draft.rows.find(r=>r.key===id)!.back!]));
      set_meaning_store(old=>({...old,[k]:{...old[k],...entries}}));   // 초안·원본·미저장 상태는 바꾸지 않는다(저장하면 줄에 붙은 뜻도 함께 저장)
      done('done');
      note_auto(k,'');   // 2026-12-11: 진행·성공 안내는 라벨 밑에 두지 않는다(실패만)
    }catch{done('failed');note_auto(k,'한국어 뜻 생성 요청 실패(검토 필요)');}
    finally{ai_busy_ref.current=false;set_ai_busy('');}
  }
  // 자동 실행: ① 불러온 저장본의 미번역 문구(문구가 바뀌면 새 지문) ② 한국어 뜻이 필요한 현지어 문구 — 입력창 포커스·연속 변경 중에는 1.2초 조용해질 때까지 기다린다.
  // 다른 줄을 재확인하는 동안 번역을 예약하지 않는다. 마지막 충돌을 풀면 원문이 같아도 예약을 시작한다.
  const saved_sig=key&&pinned[key]&&draft&&!source_changed&&!stale&&!source_conflicts.length
    ?untranslated_row_keys(draft).map(kk=>`${kk}:${draft.rows.find(r=>r.key===kk)?.text}`).join('|'):'';
  const meaning_req=draft&&!stale?build_meaning_request(draft):null;
  const meaning_sig=meaning_req&&meaning_request_has_work(meaning_req)?JSON.stringify(meaning_req):'';
  useEffect(()=>{
    if(!saved_sig||ai_busy||ai_disabled)return;
    const timer=setTimeout(()=>{void translate_saved();},300);   // 불러오기 직후 화면이 자리 잡은 뒤 한 번(작업본을 바로 바꾸면 취소)
    return ()=>clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[saved_sig,key,ai_busy,ai_disabled]);
  useEffect(()=>{
    if(!meaning_sig||ai_busy||ai_disabled||note_focus)return;
    const timer=setTimeout(()=>{void confirm_meaning();},1200);
    return ()=>clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[meaning_sig,key,ai_busy,ai_disabled,note_focus,stale]);
  useEffect(()=>{const d=works_dialog.current;if(!d)return;if(works&&!d.open)d.showModal();else if(!works&&d.open)d.close();},[works]);
  function toggle_works(){
    if(works){set_works(null);return;}
    if(!work_repo)return;
    const n=++list_seq.current;
    work_repo.list().then(list=>{if(list_seq.current===n)set_works(list);}).catch(e=>works_failure(e,'보관함 목록 조회 실패(저장소 연결 오류) · 잠시 후 재시도'));
  }
  // 저장본(원본·수정본)을 화면 상태로 옮긴다. 이전 작업 불러오기와 HOME 작업 재개가 같은 코드를 쓴다. 다른 수출국 저장본이면 아무것도 바꾸지 않고 false.
  function apply_saved_work(work:SavedWork):boolean{
    // 12/8(번역 1차 개선 · 05번): 저장본을 열 때 SG 직접 입력 영어 주의 문구의 번역 필요 분류를 메모리에서만 다시 판단한다(저장본·저장소는 바꾸지 않음, 사용자가 저장해야 반영).
    const saved_draft=reclassify_saved_note(work.saved.current.draft),k=work.saved.key;
    if(!country_code||saved_draft.country!==country_code)return false;
    // 12/4: 불러온 초안은 고친 줄이 없어도 저장 당시 그대로 둔다(pinned) — 다른 포장 값 이어받기·최신 원자료·늦게 온 AI 결과로 바꾸지 않음.
    set_drafts(old=>({...old,[k]:saved_draft}));set_originals(old=>({...old,[k]:work.saved.original}));set_pinned(old=>({...old,[k]:true}));
    const saved_production=work.saved.current.production;
    const input=saved_production?{
      ...saved_production.input,
      ...(saved_production.input.output_checks?{check_context:restored_check_context(saved_production.input.output_checks,saved_production.source_signature,saved_draft.rows)}:{}),
      ...(saved_production.input.organic_acid_g!==undefined?{organic_acid_source:saved_production.source_signature}:{}),
      ...(saved_production.input.expiry_override?{expiry_override_source:saved_production.source_signature}:{}),
      ...(saved_production.input.country_answers?{country_answers_source:saved_production.source_signature}:{}),
    }:undefined;
    set_contexts(old=>{const next={...old};if(input)next[k]=input;else delete next[k];return next;});
    const dim=work.saved.current.dimensions;
    // 부착 면적도 저장 당시 값 그대로(제품·수출국·포장별): 저장 때 비어 있었으면 빈칸으로 복원(제품 관리 기본값·다른 값으로 채우지 않음). A·B 분리 면적도 함께 복원.
    set_areas(old=>({...old,[area_key_of(work.product_code,saved_draft.country,saved_draft.pack)]:restored_area(dim,work.saved.area_input)}));
    bump_edit_version(load_epochs.current,k);   // 이 작업 키의 화면 연결이 바뀜(저장본 불러오기): 진행 중이던 이전 저장 응답이 이 상태를 바꾸지 않게 한다
    set_shared_links(old=>({...old,[k]:shared_link_of(work)}));   // 12/10: 결과 저장본을 열면 그 행을 수정 기준으로 기억(임시저장을 열면 비움). 같은 팀원이면 누가 저장한 것이든 고칠 수 있다.
    set_links(old=>({...old,[k]:work.state==='temp'?link_of(work):old[k]??null}));   // 임시저장을 열면 그 ID·revision을 함께 기억(최종 저장 이력의 ID를 임시저장으로 취급하지 않음)
    set_dirty(old=>({...old,[k]:false}));
    set_saved_fp(old=>{if(old[k]===undefined)return old;const next={...old};delete next[k];return next;});   // 불러온 저장본은 저장 당시 그대로(고정)라 기준 지문을 비운다 — 이전 저장의 지문과 비교해 오탐하지 않게
    drift_seen.current[k]=false;nav_seq.current+=1;
    set_messages(old=>({...old,[k]:`${work.state==='final'?`저장본(확인 ${work.reviewer})`:'임시저장'} 불러옴 · ${saved_time(work.saved.saved_at)}`}));
    set_pack(saved_draft.pack);set_works(null);set_reviewer_open(false);
    if(work.product_code!==code||!selected)select_product(work.product_code);
    else void read_product(work.product_code);
    return true;
  }
  // 이전 작업 불러오기: 같은 수출국의 저장본만 보여 준다. 다른 제품·포장 저장본이면 그 제품·포장으로 바꾼다.
  function open_work(id:string){
    if(!country_code||blocked||!work_repo)return;
    // 12/8(발견 사항 45): 불러오는 동안 현재 작업을 고치거나 제품·국가·포장을 바꾸거나 더 새로운 불러오기가 있으면 늦게 온 응답을 적용하지 않는다(입력 부분 병합 없음, 현재 입력 보존).
    run_open({repo:work_repo,id,seq:open_seq,edits:edit_versions.current,loads:load_epochs.current,selection:()=>latest.current.selection,screen_key:()=>latest.current.screen,nav:()=>nav_seq.current}).then(outcome=>{
      if(outcome.kind==='ignored'){
        if(outcome.reason!=='superseded')report(outcome.reason==='edited'?'불러오는 중 현재 작업 수정 · 저장본 미적용 · 현재 입력 유지 · 필요 시 [보관함]에서 다시 불러오기':outcome.reason==='selection_changed'?'불러오는 중 제품·수출국·포장 변경 · 저장본 미적용 · 현재 작업 유지':'불러오는 중 저장 연결 변경 · 저장본 미적용 · 현재 작업 유지');
        return;
      }
      if(outcome.kind!=='apply')return;
      const work=outcome.work;
      if(work.saved.current.draft.country!==country_code)return;
      if(latest.current.dirty[work.saved.key]&&!window.confirm('저장하지 않은 현재 작업을 이 저장본으로 바꿀까요?'))return;
      apply_saved_work(work);
    }).catch(cause=>works_failure(cause,cause instanceof Error?cause.message:'불러오기 실패'));
  }
  // 12/8 추가 보완(44): 목록 새로고침은 가장 나중 요청의 결과만 반영하고, 그사이 목록을 닫았으면 다시 열지 않는다. 실제로 새로 불러왔을 때만 true(실패·무시된 응답은 false라 "새로 불러왔다"고 안내하지 않는다).
  function refresh_works():Promise<boolean>{
    if(!work_repo)return Promise.resolve(false);
    return run_list_refresh(()=>work_repo.list(),list_seq).then(r=>{if(r.kind!=='fresh')return false;set_works(old=>old===null?old:r.list);return true;});
  }
  function delete_work(id:string){
    const target=works?.find(w=>w.id===id);
    // 12/10(유정현 확정): 결과 저장본은 같은 팀원 모두의 목록에서 사라지므로 그 사실을 확인받는다. 임시저장(작성자 본인 것)은 기존 확인 문구 그대로.
    const confirm_text=work_repo?.mode==='db'?(target?.state==='final'?'삭제하면 모든 팀원의 목록에서 사라집니다. 삭제하시겠습니까?':'이 저장 기록을 계정에서 지울까요?'):'이 저장 기록을 브라우저에서 지울까요?';
    if(!work_repo||!window.confirm(confirm_text))return;
    // 12/8(발견 사항 30): 삭제가 확인된 임시저장이면 그 작업 키의 revision 연결만 비운다(화면 입력·초안은 그대로, 실패·다른 작업·최종 저장 이력 삭제는 영향 없음).
    run_delete(work_repo,id,target,saves_in_flight.current).then(async({ok,busy,reset,conflict})=>{
      if(busy){report('같은 작업 저장 중 · 삭제 불가 · 저장 완료 후 재시도');return;}
      // 12/8(발견 사항 44): 오래된 목록에서 지우려던 초안을 다른 창이 갱신했거나 이미 없어졌다 → 지우지 않았고(성공 아님) 최신 목록을 다시 보여 준다. 현재 입력·연결은 그대로.
      const refreshed=ok?false:await refresh_works();
      if(conflict){report(`다른 창에서 초안 갱신 · 삭제 안 함. ${refreshed?'목록 새로 조회 완료 · 최신 상태 확인 후 재시도':'목록 조회 실패 · [보관함]을 다시 열어 최신 상태 확인'} 현재 입력 유지`);return;}
      if(!ok){report('저장 기록 삭제 실패');return;}
      if(target?.state==='final')set_shared_links(old=>old[target.key]?.id===target.id?{...old,[target.key]:null}:old);   // 12/10: 지운 결과 저장본이 이 화면의 수정 기준이었으면 비운다(다음 결과 저장은 새 결과 저장)
      if(reset){bump_edit_version(load_epochs.current,reset.key);set_links(old=>links_after_delete(old,reset));}   // 지금 연결된 바로 그 임시저장(ID 일치)일 때만 연결을 비운다
      if(account.mode==='db'&&target){try{home_work_removed(account.user_id,target);}catch{/* 목록 갱신 실패는 삭제 성공과 별개 */}}
      return run_list_refresh(()=>work_repo.list(),list_seq).then(r=>{if(r.kind==='fresh')set_works(old=>old===null?old:r.list);});
    }).catch(e=>works_failure(e,'저장 기록 삭제 실패'));
  }
  // 직접 고친 문구를 버리고 제품 관리 새 값으로 자동 초안을 다시 만든다.
  async function refill(){
    if(!key||!window.confirm('직접 고친 문구를 버리고 제품 관리의 새 값으로 다시 채울까요?'))return;
    if(!await verify_latest())return;
    set_drafts(old=>{const next={...old};delete next[key];return next;});
    set_originals(old=>{const next={...old};delete next[key];return next;});
    // 12/6(Q): 다시 채우기를 명시적으로 눌렀으므로 불러온 저장본 고정(pinned)을 풀고 기한을 제품 관리의 최신 기간으로 다시 계산한다.
    // 이전에는 pinned가 남아 저장 당시 기한(예: 12개월 기준 12/31)이 그대로였다. 기간을 못 읽으면 기한을 만들지 않고 안내만 한다. 제조일·로트·사업자 등 다른 입력은 그대로 둔다.
    set_pinned(old=>{if(!old[key])return old;const next={...old};delete next[key];return next;});
    const refreshed=context?refill_expiry(context,selected?.date_period):null;
    if(refreshed&&context){const input=refreshed.input;if(input!==context)set_contexts(old=>({...old,[key]:input}));}
    mark_dirty();report(refreshed?.note?`제품 관리 새 값으로 다시 채움. ${refreshed.note}`:'제품 관리 새 값으로 다시 채움');
  }
  // 12/3 화면 개편: (제품이 여러 개면) 제품 탭 → 왼쪽(라벨 필수 사항·필수 문구·검토 사항) / 오른쪽(포장 + 미리보기 + 저장 버튼) → 식품 규제 점검 결과.
  function select_product(next:string){
    if(next===code&&selected){void verify_latest(true);return;}
    nav_seq.current+=1;
    set_code(next);set_error('');void read_product(next);
  }
  // 12/8 HOME [이어서] 링크(/labels?country=SG&work=<키>): 이 키의 임시저장본을 한 번 불러온다. 키 모양이 틀렸거나 국가가 다르거나 없는·손상된 작업이면 아무것도 바꾸지 않고 안내만 한다.
  useEffect(()=>{
    if(resumed.current||!work_key||!country_code||!work_repo||!options)return;
    resumed.current=true;
    const fail=(text:string)=>set_resume_notice(text);
    let parsed:unknown;try{parsed=JSON.parse(work_key);}catch{fail('작업 링크 오류 · 불러오기 안 함');return;}
    if(!is_work_key(work_key)||!Array.isArray(parsed)||String(parsed[2]).toLowerCase()!==country_code){fail('다른 수출국 작업 링크 · 불러오기 안 함');return;}
    if(!options.some(o=>o.code===parsed[1])){fail('수출 대상 목록에 없는 제품 · 불러오기 안 함');return;}
    // 12/8 추가 보완(45): HOME 자동 불러오기도 이전 작업 불러오기와 같은 보호(요청 번호 공유·선택·수정·연결 비교)를 거친다. 불러오는 동안 같은 작업이나 지금 화면을 고쳤으면 적용하지 않고 안내만 한다.
    run_open_temp({repo:work_repo,work_key,seq:open_seq,edits:edit_versions.current,loads:load_epochs.current,selection:()=>latest.current.selection,screen_key:()=>latest.current.screen,nav:()=>nav_seq.current}).then(outcome=>{
      if(outcome.kind==='ignored'){if(outcome.reason!=='superseded')fail('불러오는 중 화면 변경 또는 수정 · 작업 미적용 · 현재 입력 유지 · [보관함]에서 다시 불러오기');return;}
      if(outcome.kind==='missing'){fail('임시저장 작업 없음(최종 저장 또는 삭제됨) · [보관함]에서 확인');return;}
      const work=outcome.work;
      if(work.saved.key!==work_key||work.saved.current.draft.country!==country_code||work.product_code!==parsed[1]){fail('저장된 작업과 링크 불일치 · 불러오기 안 함');return;}
      if(!apply_saved_work(work))fail('작업 불러오기 실패');
    }).catch(e=>{if(!(e instanceof AccountChangedError))fail('작업 불러오기 실패(저장본 손상 또는 저장소 연결 오류) · 다른 작업 변경 없음');});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[work_key,country_code,work_repo,options]);
  function forget_row_checks(k:string,row_key:string){
    set_contexts(old=>old[k]?{...old,[k]:invalidate_edit(old[k],row_key)}:old);
  }
  function edit_row(row_key:string,value:string,final=false){
    if(!key||!draft||!original)return;
    const changed=draft.rows.find(r=>r.key===row_key)?.text!==value;
    if(changed)forget_row_checks(key,row_key);
    const base=draft,first=original;
    // final: 미리보기 팝업에서 주의 문구를 현지어로 직접 확정한 경우(번역 대상이 아님).
    set_drafts(previous=>({...previous,[key]:final&&row_key==='precaution'?edit_note_final(previous[key]??base,value):row_key==='precaution'?edit_note_typed(previous[key]??base,value):edit_draft(previous[key]??base,row_key,value)}));
    set_originals(previous=>({...previous,[key]:changed&&source_review&&previous[key]
      ?accept_source_row(previous[key],source_review,row_key):previous[key]??first}));
    mark_dirty();   // 2026-12-11(담당자 요청): "직접 수정됨 · 재검사 필요" 안내 삭제(미리보기가 바로 바뀜)
  }
  // 12/3 박진혁: 라벨 미리보기 직접 수정. 적용은 기존 edit_row(edit_draft)와 같은 처리, 자동 생성 문구와 같아지면 원본 줄로 되돌린다.
  function restore_row_text(row_key:string){
    if(!key||!draft||!original)return;
    if(draft.rows.find(r=>r.key===row_key)?.text!==original.rows.find(r=>r.key===row_key)?.text)forget_row_checks(key,row_key);
    const base=draft,first=source_review&&originals[key]?accept_source_row(originals[key],source_review,row_key):original;
    const carry_source=other_key?drafts[other_key]:undefined;
    if(source_review)set_originals(previous=>({...previous,[key]:first}));
    set_drafts(previous=>{
      const next=restored_entry(previous[key]??base,first,row_key,{pinned:Boolean(pinned[key]),carry_edited:Boolean(carry_source?.edited)}),copy={...previous};
      // 고친 줄이 하나도 남지 않으면 자동 초안으로 돌아간다(다른 포장에서 이어받은 수정이 있으면, 불러온 저장본이면 이 초안 값으로 남김 — 다른 줄 번역 보존).
      if(next)copy[key]=next;else delete copy[key];
      return copy;
    });
    mark_dirty();   // 12/10: 정상 복원 완료 안내 제거(미리보기가 바로 바뀜)
  }
  function apply_preview_edit(row_key:string,text:string,final=false){
    const base=original?.rows.find(r=>r.key===row_key);
    if(base&&text===base.text){restore_row_text(row_key);return;}
    edit_row(row_key,text,final);
  }
  // 2026-12-14(채주현, 전체 UI 25차): 입력 초기화 확인을 브라우저 기본 확인 창 대신 화면 안 작은 창(reset_dialog)으로 묻는다. 초기화 동작은 그대로.
  function reset_production(){
    if(!key||!selected||!country_code)return;
    reset_dialog.current?.showModal();
  }
  function confirm_reset(){
    reset_dialog.current?.close();
    if(!key||!selected||!country_code)return;
    set_shared_links(old=>old[key]?{...old,[key]:null}:old);   // 12/10: 초기화한 입력은 이미 저장된 결과 저장본을 고치는 것이 아니라 새 작업이다
    // 빈 입력을 이 포장 값으로 남겨, 초기화 뒤 다른 포장 값을 다시 이어받지 않게 한다.
    const cleared=ensure_ids(initial_production(selected,country_code,pack));
    set_contexts(old=>({...old,[key]:cleared}));mark_dirty();   // 12/10: 정상 초기화 완료 안내 제거(입력칸이 바로 비워짐)
  }
  // 수출 대상 제품이 1개면 제품 탭을 보여 주지 않는다(자동 조회).
  const single_product=options?.length===1&&!list_error;
  // 2026-12-11(최유진, 담당자 요청): 제품을 아직 고르지 않았으면 목록의 첫 제품을 연다(빈 "제품 선택" 화면 없음).
  // HOME [이어서] 링크(work_key)로 들어왔으면 그 작업 불러오기가 제품을 고르므로 기다리고, 불러오지 못해 안내(resume_notice)가 뜬 뒤나 저장소가 없을 때만 첫 제품을 연다.
  const resume_pending=Boolean(work_key)&&!resume_notice&&(account.mode==='checking'||Boolean(work_repo));
  useEffect(()=>{
    if(code||!country_code||!options?.length||list_error||resume_pending)return;
    select_product(options[0].code);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[code,country_code,options,list_error,resume_pending]);
  // 12/3 PM: 라벨 필수 사항·제품 관리에서 채우는 줄은 문구 수정 대상에서 뺀다(미리보기에는 그대로 나온다).
  const form_rows=new Set(form_row_keys);
  const phrase_rows=draft?draft.rows.filter(r=>!form_rows.has(r.key)):[];
  // 라벨 검토 결과 분류(화면 표시만). 필수 문구는 지금 미리보기와 같은 줄(라벨 필수 사항에서 채우는 줄은 빼고 "라벨 필수 사항 미입력"으로 묶음).
  const review_rows=(output?.draft??live_draft??draft)?.rows.filter(r=>!form_rows.has(r.key)&&!conditional_omitted.includes(r.key))??[];
  const precaution_row=(output?.draft??live_draft??draft)?.rows.find(r=>r.key==='precaution');
  // 12/7: 직접 입력한 주의 문구 번역. 입력창에는 원문, 미리보기에는 검증된 번역문. 입력할 때마다가 아니라 입력창을 벗어날 때(onBlur) 한 번만 요청한다.
  const note_text=note_source_text(precaution_row);
  // 2026-12-12: 주의 문구 체크. 직접 켜고 끈 적이 없으면 문구가 있을 때 켜진 것으로 본다. 끄면 문구를 지워 라벨에서 뺀다.
  const note_on=note_open[key??'']??note_text.trim()!=='';
  function toggle_note(next:boolean){set_note_open(old=>({...old,[key??'']:next}));if(!next&&note_text.trim())apply_preview_edit('precaution','');}
  // 12/7: 제품 관리 주의 문구(product.caution_en)가 있는데 확인 전이면 라벨에 넣지 않고 검토 결과 참고로만 알린다(필드가 없는 제품 관리 응답이면 null).
  const caution_field=selected?.source.fields.find(f=>f.key==='product.caution_en');
  const caution_unconfirmed:string|null=Boolean(caution_field&&typeof caution_field.raw==='string'&&caution_field.raw.trim()&&!(caution_field.status==='confirmed'&&caution_field.usable))?String(caution_field?.status_label??'미확인'):null;
  const note_entry=selected&&country_code&&note_needs_translation(precaution_row)?note_store[note_entry_key(selected.source.code,country_code,precaution_row?.text.trim()??'')]:undefined;
  const note_issue=note_issue_text(precaution_row,note_entry);
  // 번역 응답 적용(이벤트·응답 처리 안에서만 호출): 그 키의 초안이 지금도 있고 줄 원문이 요청한 원문과 같을 때만 붙는다(apply_note_to_drafts).
  // 새 값으로 다시 채우기·초기화로 지워진 초안, 원문이 바뀐 줄, 다른 제품·국가·포장의 초안은 늦게 온 응답이 다시 만들거나 덮어쓰지 않는다.
  function apply_note(k:string,entry:NoteEntry){
    if(!entry.text)return;
    set_drafts(previous=>apply_note_to_drafts(previous,k,entry.text,entry.model??''));
  }
  function request_note(){
    // 이 포장에 직접 입력한(또는 불러온) 초안이 있을 때만 요청한다. 다른 포장에서 이어받아 보이기만 하는 문구는 그 포장의 번역 결과가 붙은 뒤 따라온다.
    if(!key||!selected||!country_code||!draft||!drafts[key]||blocked||stale||!note_needs_translation(precaution_row))return;
    const source=precaution_row!.text.trim(),entry_key=note_entry_key(selected.source.code,country_code,source);
    const asked=JSON.stringify(build_note_request(country_code,source)),code=selected.source.code,k=key;
    const known=note_store[entry_key];
    // 같은 원문은 다시 요청하지 않는다(실패·미승인도 기억). 이미 받아 둔 정상 번역이면 AI 호출 없이 다시 붙인다(캐시 재사용).
    // 일시적 실패(실패·형식 오류·호출 제한)는 일정 시간 뒤 사용자가 다시 입력창을 벗어날 때에 한해 같은 원문을 다시 요청할 수 있다(자동 반복 없음).
    if(known&&!note_can_retry(known,now_ms())){if(known.status==='ok'&&known.asked===asked&&known.got===asked)apply_note(k,known);return;}
    if(note_inflight.current.has(entry_key))return;
    note_inflight.current.add(entry_key);
    set_note_store(old=>({...old,[entry_key]:{status:'pending',asked,got:null}}));
    void fetch('/api/labels/translate_note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,country:country_code,text:source})})
      .then(r=>r.json())
      .then((body:{status?:string;message?:string;result?:AiResult;request?:unknown})=>{
        const entry:NoteEntry={status:body.status??'failed',message:body.message,text:body.status==='ok'?body.result?.texts.find(x=>x.id==='precaution'):undefined,model:body.result?.model,asked,got:body.request?JSON.stringify(body.request):null,at:now_ms()};
        set_note_store(old=>({...old,[entry_key]:entry}));
        if(entry.status==='ok'&&entry.got===asked)apply_note(k,entry);
      })
      .catch(()=>set_note_store(old=>({...old,[entry_key]:{status:'failed',message:'AI 번역 요청 실패',asked,got:null,at:now_ms()}})))
      .finally(()=>note_inflight.current.delete(entry_key));
  }
  const refill_button=<button type="button" className={styles.btn_small} disabled={blocked} onClick={refill}>전체 초안을 새 값으로 다시 채우기</button>;
  const saved_issues=key&&pinned[key]&&draft?saved_ai_issues(draft):[];
  const review_result=selected&&active_review?label_review_result({evidence:active_evidence,review:active_review,missing_inputs:missing,storage_conditional,exporter_entered,extra_input_errors:extra_errors,inline_input_errors:inline_errors,
    missing_fields:missing_fields.map(f=>({key:f.key,label:f.label,component:f.component,status_label:status_labels[f.status]})),rows:review_rows,all_rows:(output?.draft??live_draft??draft)?.rows,held_reasons:sg_nip_omitted?[]:[...new Set([...selected.nutrition.held_reasons,...(nutrition?.label_held_reasons??[])])],   /* 2026-12-10(2단계): SG 패널 의무 대상 아님 확인 → 패널을 빼므로 영양 계산 보류는 조치 항목 아님 */
    allergen_issues:allergens?[...allergens.issues,...allergens.suspicions]:[],ai_issues:[...ai_issues(ai_result,draft,selected),...saved_issues],note_issue,caution_unconfirmed,pack}):null;
  // 12/8(35): 최종 저장 차단 사유(번역 미완료·필수 문구 미확인·번역 의미 불확실·필수 입력 등). 임시저장·미리보기·검토용 출력은 이 값과 무관하다.
  // 2026-12-10(최유진): FR은 원재료 목록 강조로, SG는 알레르기 줄의 Contains 문구로 직접 함유를 확인한다.
  const gate_rows=(output?.draft??live_draft??draft)?.rows;
  // 2026-12-10(2단계): SG도 원재료 목록에 알레르기 이름이 있어야 한다(식품규정 5(4)(b)(vii)) — Contains 줄 검사와 함께 본다.
  /* 2026-12-13: FR은 원재료 줄 강조를 보고, 알레르기 줄(혼입 가능 문구)은 직접 함유를 혼입 가능·미함유로 적은 모순만 본다(allergen_line_conflicts).
     SG는 예전처럼 Contains 줄 누락·모순(allergen_omission_lines)과 원재료 줄 이름(sg_ingredient_allergen_lines)을 본다. */
  const allergy_text=gate_rows?.find(r=>r.key==='allergens')?.text;
  const ingredients_row=gate_rows?.find(r=>r.key==='ingredients');
  const allergen_omissions=allergens&&country_code?[
    ...cross_contact_omission_lines(allergens,allergy_text,country_code),
    ...(country_code==='fr'?[
      ...fr_ingredient_emphasis_lines(allergens.direct,ingredients_row,g=>allergen_ko[g]??g),
      ...allergen_line_conflicts(allergens.direct,allergy_text,g=>allergen_ko[g]??g,'fr'),
    ]:[
      ...allergen_omission_lines(allergens.direct,allergy_text,g=>allergen_ko[g]??g,'sg'),
      ...sg_ingredient_allergen_lines(allergens.direct,ingredients_row,g=>allergen_ko[g]??g),
    ]),
  ]:[];
  const untranslated_rows=country_code?((output?.draft??live_draft??draft)?.rows??[]).filter(r=>!form_rows.has(r.key)||r.key==='origin')   /* 2026-12-12: 제조원은 라벨에서 빼므로 번역 확인 대상 아님 */.filter(r=>row_untranslated(r,country_code)).map(r=>r.label_ko):[];
  const allergen_suspicions=allergens?.unresolved??[];
  // 2026-12-10(2단계): FR 개별포장은 영양성분표가 필수(EU 1169/2011 제9조 제1항(l)) → 수치를 낼 수 없으면 최종 저장을 막는다(부속서 V 면제는 자동 판정하지 않음).
  // 2026-12-13(PR #59 리뷰 ②): SG는 담당자가 "표시 의무 있음"을 골랐으면 영양정보 패널이 필수 → 수치를 낼 수 없으면(패널 전체가 확인 필요) 최종 저장도 막는다.
  const sg_nutrition_required=country_code==='sg'?sg_nip_required_reasons(context?.output_checks,nutrition?.label_held_reasons):[];
  const nutrition_required=country_code==='fr'&&pack==='unit'?nutrition?.label_held_reasons??[]:sg_nutrition_required;
  const final_gate=final_save_blockers({missing_inputs:missing,result:review_result,allergen_omissions,untranslated_rows,allergen_suspicions,source_conflicts,nutrition_required,nutrition_required_basis:country_code==='sg'?sg_nutrition_required_basis:undefined});
  const final_blocked=save_blocked||final_gate.length>0;
  // 2026-12-10 최유진(3단계): 실제 부착용 PDF 판정 입력. 내용 사유는 최종 저장 차단 사유와 같고(임시저장 가능 여부와 무관), 치수는 그 출력 단위(A+B·A·B)의 부착 면적이다.
  // 2026-12-11(최유진, 담당자 판단): 최대 면 80cm² 미만 확인(fr_small_pack)을 뺐다 — 혜윰 포장에 해당 없음. FR은 늘 일반 기준 1.2mm(largest_surface_cm2 = null).
  const content_blockers=[...final_gate.map(b=>b.lines.length?`${b.title}: ${b.lines.slice(0,4).join(', ')}${b.lines.length>4?` 외 ${b.lines.length-4}개`:''}`:b.title),...(export_rows&&output?[]:['라벨 출력 모델 없음']),...(()=>{const e=placeholder_rows(export_rows,nutrition,country_code);return e.length?[`확인 필요 문구로 인쇄될 빈 줄 ${e.length}개: ${e.join(', ')} · 내용 입력(미리보기에서 직접 수정) 후 출력`]:[];})()];
  const part_area_ok=(part:LabelPart)=>{const v=part==='all'?area_input:area_input?.parts?.[part];return Boolean(v&&validate_exact_area(v.w,v.h).ok);};
  const actual_base=(part:LabelPart):Omit<ActualPrintInput,'fit_ok'|'min_x_height_mm'|'reviewer'|'legal_check_confirmed'|'split'>|null=>country_code?{country:country_code,expiry,signed_in:account.mode==='db'||account.mode==='mock',content_blockers,dimensions_confirmed:part_area_ok(part),largest_surface_cm2:null,part}:null;
  const output_mark=(part:LabelPart)=>country_code?print_mark(country_code,pack,part,export_rows,context?.output_checks):null;
  const actual_preview=(part:LabelPart)=>{
    if(!actual_open)return [];
    const b=actual_base(part),error=output_mark(part)?.error;
    return b?[...actual_print_preview(b),...(error?[error]:[])]:['수출국 선택 필요'];
  };
  // 2026-12-13(PR #59 리뷰 ①): 지금 라벨 내용의 지문과, 그 내용에 대해 아직 유효한 출력 확인 체크.
  const print_key=(part:LabelPart)=>print_content_key({country:country_code,pack,part,rows:export_rows,nutrition:sg_nip_omitted?null:nutrition,mark_mm:output_mark(part)?.mm})+JSON.stringify(identity);
  const live_checks=(part:LabelPart)=>actual_checks_for(actual_checks,actual_checked_key,print_key(part));
  const set_checks=(part:LabelPart,next:typeof actual_checks)=>{set_actual_checks(next);set_actual_checked_key(print_key(part));};
  const part=actual_open?.part??'all',pre=actual_preview(part),c=live_checks(part),split=part!=='all';
  const rechecking=actual_open&&actual_checks_reset(actual_checks,actual_checked_key,print_key(part));
  const ready=!pre.length&&Boolean(actual_by.trim())&&c.content&&(!split||(c.same_pack&&c.covers_all&&(country_code!=='fr'||c.same_view)));
  async function print_actual(part:LabelPart){
    const base=actual_base(part);
    if(!base||!await verify_latest())return;
    const by=actual_by.trim(),c=live_checks(part);   // 체크한 뒤 내용이 바뀌었으면 체크가 풀린 것으로 판정한다
    const request:ActualRequest={mark:output_mark(part),evaluate:measured=>actual_print_gate({...base,fit_ok:measured.fit_ok,min_x_height_mm:measured.min_x_height_mm,reviewer:by,legal_check_confirmed:c.content,split:part==='all'?null:{same_pack:c.same_pack,covers_all_mandatory:c.covers_all,name_and_quantity_same_view:c.same_view}})};
    void export_pdf_exact(part,{request,by});
  }
  useEffect(()=>{latest.current.final_reasons=final_gate.map(b=>b.title);latest.current.final_key=key;});   // 저장 세션이 최종 저장 직전에 읽는 최신 차단 사유(렌더마다 갱신)
  // 미리보기에서 고칠 수 있는 줄: 필수 문구 카드와 같은 줄 중 수치 줄(내용량·입수량·개별 내용량·총중량)은 뺀다.
  // 수치·단위는 제품 관리 검증값이라 미리보기에서 바꾸지 않는다. 생산분·사업자·원산지·제조원·영양 줄도 라벨 필수 사항·제품 관리 경로만 쓴다.
  // 12/4: AI 상태 안내(기존 상태 줄 한 곳). 키·모델 값은 보여 주지 않는다.
  // 12/10: 미리보기 하단 상태 줄에는 AI 정상 적용·건수 안내(라벨 검토 결과와 중복)를 두지 않는다. 실패·미적용·진행 중만 표시.
  const ai_note=!selected||!ai_has_work?'':ai_result?'':ai_disabled?'':ai_entry&&ai_entry.asked===ai_request_json?(ai_entry.status==='ok'?'AI 번역 결과가 현재 원문과 달라 적용하지 않음':ai_entry.status==='disabled'||ai_entry.status==='empty'?'':`AI 번역 미적용 · ${ai_entry.message??'실패'}`):'';
  // 12/4: 제조원은 제품 관리 원본(읽기 전용)을 건드리지 않고 라벨용 외국어 명칭만 미리보기에서 직접 입력·수정·복원할 수 있게 한다(AI는 제조원을 만들지 않음).
  // 2026-12-13(담당자 결정): FR 원산지 줄은 미리보기에서 직접 고칠 수 있다 — 주원료 원산지(EU 1169/2011 제26조 제3항)를 담당자가 덧붙인다(자동으로 붙이지 않음).
  const preview_edit_keys=new Set([...phrase_rows.map(r=>r.key).filter(k=>!product_value_keys.includes(k)),...(country_code==='fr'?['origin']:[])]);
  // 2026-12-11(최유진, 담당자 요청): 나눈 목록(split_checks, 위)을 폼·미리보기에 연결. 체크 값·차단 사유(check_problems)는 그대로.
  const change_production=(value:ProductionInput)=>{if(!context||!key)return;try{const changed=expiry_on_date_change(context,ensure_ids(value),selected?.date_period,Boolean(pinned[key])),next=reset_lot_omission(context,changed.input);   /* 2026-12-13(PR #59 리뷰 ③): 로트·제조일·기한이 바뀌면 SG LOT 생략 확인을 푼다 */set_contexts(old=>({...old,[key]:next}));mark_dirty();}catch(cause){report(cause instanceof Error?cause.message:'생산분 입력 실패');}};
  // 2026-12-13(담당자 결정): 같은 제품·수출국의 다른 포장(개별포장↔외박스)에 입력이 있으면 같은 [확인]을 그쪽에도 같게 반영한다(포장별 확인 pack_specific_checks 제외).
  //  다른 포장에 아직 입력이 없으면 처음 포장을 바꿀 때 carry_production이 공유 확인을 함께 복사한다.
  const pick_sheet_check=(id:OutputCheckId,on:boolean)=>{
    if(!context||!selected||!draft)return;
    const source=source_signature(selected);
    const state=pick_output_check(out_checks,context.output_checks,id,on);
    change_production(bind_check(context,state,id,source,draft.rows));
    // 공통 확인은 다른 포장에도 복사하되 그쪽의 문구가 다르면 current_checks에서 재확인을 요구한다.
    if(other_key&&contexts[other_key]&&!pack_specific_checks.includes(id)){
      set_contexts(old=>{
        if(!old[other_key])return old;
        const other=with_product_terms(old[other_key],selected);
        const shared=pick_output_check(out_checks,other.output_checks,id,on);
        return {...old,[other_key]:bind_check(other,shared,id,source,draft.rows)};
      });
      mark_dirty(other_key);
    }
  };
  const status_text=[message,resume_notice,account.mode==='checking'||account.mode==='signed_out'||account.mode==='error'?account_notice[account.mode]:'',store_notices,key?auto_note[key]??'':'',ai_note,note_issue?`주의 문구: ${note_issue}`:''].filter(Boolean).join(' · ');
  // 2026-12-14(채주현, 전체 UI 25차): [이전 작업] 목록을 본문 위 칸 대신 식품 규제 '검토 결과 보관함'처럼 가운데 창(dialog)으로 연다.
  //  목록·열기·지우기 동작은 그대로이고, 창을 닫으면(닫기·Esc·바깥) 예전처럼 목록이 닫힌 상태(works=null)가 된다.
  const works_panel=country_code&&<dialog ref={works_dialog} className={styles.works_dialog} aria-labelledby="label_works_title" onClose={()=>set_works(null)}>
        <div className={styles.works_head}>
          <h2 id="label_works_title">보관함</h2>
          <button type="button" className={styles.btn_small} onClick={()=>works_dialog.current?.close()}>닫기</button>
        </div>
        {works&&<div id="label_works" className={styles.works_panel}>
          {(()=>{const all=works.filter(w=>w.country===country_code);
            // 2026-12-14(채주현, 전체 UI 25차 보완): CoA 보관함과 같은 모양 — 검색·제품·포장·정렬 줄, 건수, 표(제품 | 포장 | 상태 | 저장일 | 작업). 열기·지우기 동작은 그대로.
            const f=works_filter,q=f.q.trim().toLowerCase();
            const products=[...new Map(all.map(w=>[w.product_code,w.product_name])).entries()];
            const list=all.filter(w=>(!q||`${w.product_name} ${w.reviewer??''} ${w.owner_label??''}`.toLowerCase().includes(q))&&(!f.product||w.product_code===f.product)&&(!f.pack||w.pack===f.pack))
              .sort((x,y)=>f.sort==='old'?x.saved_at.localeCompare(y.saved_at):f.sort==='name'?x.product_name.localeCompare(y.product_name,'ko'):y.saved_at.localeCompare(x.saved_at));
            const filtered=Boolean(q||f.product||f.pack);
            return <div className={styles.works_box}>
              <div className={styles.works_filters}>
                <label className={styles.works_search}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                  <input type="search" value={f.q} placeholder="검색" aria-label="보관함 검색" onChange={e=>set_works_filter({...f,q:e.target.value})}/>
                </label>
                <select value={f.product} aria-label="제품으로 찾기" onChange={e=>set_works_filter({...f,product:e.target.value})}>
                  <option value="">모든 제품</option>{products.map(([c,n])=><option key={c} value={c}>{n}</option>)}
                </select>
                <select value={f.pack} aria-label="포장으로 찾기" onChange={e=>set_works_filter({...f,pack:e.target.value as ''|'unit'|'outer'})}>
                  <option value="">모든 포장</option><option value="unit">{pack_names.unit}</option><option value="outer">{pack_names.outer}</option>
                </select>
                <select value={f.sort} aria-label="정렬" onChange={e=>set_works_filter({...f,sort:e.target.value as 'new'|'old'|'name'})}>
                  <option value="new">저장일 최신순</option><option value="old">저장일 오래된순</option><option value="name">제품 이름순</option>
                </select>
              </div>
              <p className={styles.works_meta}>작업 <b>{list.length}</b>건{filtered&&<> · <button type="button" onClick={()=>set_works_filter(empty_works_filter)}>필터 초기화</button></>}</p>
              {!all.length?<p className={styles.works_empty}>이 수출국으로 저장한 작업이 없습니다.</p>:!list.length?<p className={styles.works_empty}>찾는 작업이 없습니다.</p>:
              <div className={styles.works_table} role="table" aria-label="보관함 목록">
                <div className={`${styles.works_row} ${styles.works_th}`} role="row"><span role="columnheader">제품</span><span role="columnheader">포장</span><span role="columnheader">상태</span><span role="columnheader">저장일</span><span role="columnheader">작업</span></div>
                {list.map(w=><div key={w.id} className={styles.works_row} role="row">
                  <span role="cell" className={styles.works_name}><strong>{w.product_name}</strong>
                    {(w.state==='final'&&(w.mine===false||w.owner_label)||w.state==='final'&&w.edited_at)&&<small>{w.state==='final'&&(w.mine===false||w.owner_label)&&<>최초 저장{w.owner_label?` ${w.owner_label}`:' 팀원'}</>}{w.state==='final'&&w.edited_at&&<> · 수정 {w.edited_by_label??'팀원'} {saved_time(w.edited_at)}</>}</small>}</span>
                  <span role="cell">{pack_names[w.pack]}</span>
                  <span role="cell"><span className={`${styles.badge} ${w.state==='final'?styles.badge_auto:styles.badge_pending}`}>{w.state==='final'?`저장 · 확인 ${w.reviewer}`:'임시저장'}</span></span>
                  <span role="cell" className={styles.works_date}>{saved_time(w.saved_at)}</span>
                  <span role="cell" className={styles.works_actions}>
                    <button type="button" className={styles.works_open} disabled={blocked} onClick={()=>open_work(w.id)}>열기</button>
                    <button type="button" className={styles.works_delete} aria-label={`${w.product_name} ${saved_time(w.saved_at)} 기록 지우기`} onClick={()=>delete_work(w.id)}>지우기</button>
                  </span>
                </div>)}
              </div>}
            </div>;})()}
        </div>}
      </dialog>;
  const product_pick=!single_product&&!list_error&&options&&options.length>0?<ProductSelect options={options} code={code} busy={busy} on_select={select_product}/>:null;
  // 2026-12-14(채주현, PR #72 뒤 · 채채 '위에 바가 왜 생김'): #71의 [제품 정보 다시 조회] 단추가 본문 맨 위에 화면 폭 막대로 보여, 제목 줄 도구(보관함 옆)로 옮겼다. 뜻은 풍선 글로.
  const refresh_button=selected&&<button type="button" className={`${styles.btn_small} ${styles.works_btn}`} disabled={blocked||checking} title="제품 관리의 최신 정보로 다시 조회 · 고친 문구는 유지" onClick={()=>void verify_latest(true)}>
      {checking?'대조 중…':'정보 다시 조회'}
    </button>;
  const works_button=<button type="button" className={`${styles.btn_small} ${styles.works_btn}`} aria-expanded={Boolean(works)} aria-controls="label_works" disabled={!work_repo} title={work_repo?undefined:(works_view?.notice||'로그인 시 보관함 조회 가능')} onClick={toggle_works}>보관함</button>;
  return <div className={styles.workspace}>
    {/* 2026-12-11(최유진, 담당자 요청): 포장 구분·[내보내기] 줄을 미리보기 위에서 제품 탭 줄 오른쪽으로 올렸다.
        2026-12-13(채주현, 전체 UI 통일 18차): 캔버스 배치대로 포장 구분·[내보내기]는 미리보기 카드 머리로, [이전 작업]은 화면 제목 줄(#top_bar_tools)로 옮겼다. 동작은 그대로다. */}
    {/* 2026-12-14(채주현, 25차): 제품 고르기는 탭 대신 드롭다운(ProductSelect)으로, 식품 규제처럼 제목 줄 수출국 옆에 둔다. 목록 조회 중·오류·빈 목록 안내만 본문(top_row)에 남는다. */}
    {tool_slot&&country_code?createPortal(<>{product_pick}{refresh_button}{works_button}</>,tool_slot):null}
    {!single_product&&(!product_pick||!tool_slot)&&<div className={styles.top_row}>
      {product_pick&&!tool_slot?product_pick:<ProductTabs options={options} list_error={list_error} code={code} loaded_code={selected?selected.source.code:null} missing_count={selected?.missing_fields.length??0} busy={busy}
        on_select={select_product} on_retry={()=>{set_options(null);set_list_error('');set_list_version(v=>v+1);}}/>}
    </div>}
    {works_panel}
    <dialog ref={reset_dialog} className={styles.confirm_dialog} aria-labelledby="label_reset_title">
      <h2 id="label_reset_title">입력 초기화</h2>
      <p>이 포장의 라벨 필수 사항 입력을 모두 비워요.</p>
      <p className={styles.muted}>저장한 작업 기록은 그대로 남아요.</p>
      <div className={styles.confirm_actions}>
        <button type="button" className={styles.btn_small} onClick={()=>reset_dialog.current?.close()}>취소</button>
        <button type="button" className={styles.btn_fill} onClick={confirm_reset}>초기화</button>
      </div>
    </dialog>
    {!country_code&&<p className={styles.notice}>상단에서 수출국을 선택해 주세요.</p>}
    {/* 2026-12-13(feature_spec §124): 근거 자료 변경 알림 상세 — 처리 안 된 알림이 있을 때만 한 줄로 보인다. */}
    {country_code&&<LawNoticePanel country={country_code}/>}
    {error&&<p role="alert" className={styles.warn}>{error} · 기존 조회 결과는 보존됩니다. <button type="button" className={styles.btn_small} disabled={busy||!code} onClick={()=>void read_product()}>다시 조회</button></p>}
    {busy&&<p role="status" className={styles.muted}>제품 데이터를 확인하고 있습니다.</p>}
    {!tool_slot&&refresh_button}
    <div className={styles.split}>
      <div className={styles.left}>
        {context&&key&&<section className={styles.card} aria-labelledby="label_production_title" data-folded={prod_folded?'':undefined}>
          {/* 12/3 화면 정리(PM): 요약 줄·입력 접힘·생산분 전환·생산분 입력 검토(검토 사항의 "생산분·책임사업자"와 중복)를 없애고 입력칸을 바로 보여 준다. */}
          {/* 2026-12-11(최유진, 담당자 요청): 카드 제목은 화면에서 빼고(화면 읽기용 제목만 유지),
              [입력 초기화]는 카드 맨 아래 오른쪽으로 옮겼다. */}
          {/* 2026-12-13(채주현, 18차): 캔버스 배치대로 카드 머리에 제목 '라벨 필수 사항'과 [입력 초기화]를 다시 보인다. */}
          <div className={styles.card_head}>
            <h2 id="label_production_title" className={styles.card_title}>라벨 필수 사항</h2>
            <button type="button" className={styles.btn_small} disabled={!contexts[key]} onClick={reset_production}>입력 초기화</button>
            {prod_folded&&<span className={`m_show ${styles.fold_state}`}>모두 입력</span>}
            {prod_done&&<button type="button" className={`m_show ${styles.fold_btn}`} aria-expanded={!prod_folded} onClick={()=>set_prod_fold(old=>({...old,[key]:!prod_folded}))}>{prod_folded?'펼치기':'접기'}</button>}
          </div>
          {incomplete_context&&<p className={styles.warn}>생산분 입력 상태를 확인할 수 없습니다. 입력을 초기화한 뒤 다시 입력하세요.</p>}
          {/* 2026-12-13(담당자 결정): 다른 포장 입력을 이어받았다는 안내 문장을 뺐다. 이어받기 동작(처음 포장을 바꿀 때 한 번 복사)은 그대로다. */}
          <ProductionForm value={context} source={selected?source_signature(selected):''} lot_problem={lot_problem} date_period={selected?.date_period} extra={area_input&&area_key&&<div className={styles.area_group}>{/* 2026-12-11(담당자 요청): 라벨 부착 면적·분리 출력 면적을 한 묶음으로 — 좁은 화면에서도 둘이 함께 줄을 바꾼다. */}<div className={`${styles.field} ${styles.area_field}`}>
            {/* 12/3 PM: 포장 이름은 위 포장 버튼으로 알 수 있어 빼고, 제조일·로트 번호와 한 줄에 들어가게 칸을 줄였다. */}
            {/* 2026-12-12(담당자 요청): 제목 줄 높이를 옆 [분리 출력 면적] 스위치 줄과 같게(area_title) → 입력칸이 같은 높이에 */}
            <span className={styles.area_title}>라벨 부착 면적 (mm)</span>
            <span className={styles.area_inputs}>
              <input className={`${styles.area_input} ${area_input.w.trim()?'':styles.missing_input}`} inputMode="decimal" aria-label="부착 면적 가로 mm" placeholder="가로" value={area_input.w} onChange={e=>{const w=e.target.value;set_areas(old=>({...old,[area_key]:{...area_input,w}}));mark_dirty();}}/>
              ×
              <input className={`${styles.area_input} ${area_input.h.trim()?'':styles.missing_input}`} inputMode="decimal" aria-label="부착 면적 세로 mm" placeholder="세로" value={area_input.h} onChange={e=>{const h=e.target.value;set_areas(old=>({...old,[area_key]:{...area_input,h}}));mark_dirty();}}/>
            </span>
            {(area_input.w||area_input.h)&&!label_area&&<span className={styles.warn}>0보다 큰 숫자(mm)</span>}
            {exact_notice(area_input,'all')}
            </div>
          {/* 12/7: 실규격 PDF의 A·B 분리 출력은 부분마다 따로 면적을 받는다. 왼쪽 가로×세로는 A+B 합본 면적.
              2026-12-11(최유진, 담당자 요청 "분리 출력 면적 토글로 해서 선택할 수 있게 하고 AB를 위아래로 두지 말고 나란히"): 제목 옆 스위치로 켜고 끈다.
              같은 날 담당자 요청("밑으로 빠지게 하지 말고 나란히 … 제품 정보 말고 A B 라고만"): 이름은 A·B만(마우스를 올리면 전체 이름), 칸 폭을 줄여 켜도 라벨 부착 면적 옆 같은 줄에 남게 했다.
              켜면 A·B 면적 칸이 한 줄에 나란히 나오고, 끄면 칸을 숨기고 A·B 면적 값을 지운다(A·B 출력은 면적이 없으면 막힘 — part_area_ok).
              2026-12-13(담당자 결정): 칸 이름을 A·B 대신 "제품 정보"·"영양 정보"로 바꿨다(내보내기 메뉴 이름과 같게). */}
          {(()=>{const has_parts=Boolean(area_input.parts&&[area_input.parts.info,area_input.parts.nutrition].some(v=>v.w.trim()||v.h.trim()));
            const on=split_open[area_key]??has_parts;
            const toggle=(next:boolean)=>{set_split_open(old=>({...old,[area_key]:next}));if(!next&&area_input.parts){set_areas(old=>({...old,[area_key]:{w:area_input.w,h:area_input.h,compact:area_input.compact}}));mark_dirty();}};
            return <div className={`${styles.field} ${styles.area_field}`}>
            <label className={styles.split_switch}><span>분리 출력 면적 (mm)</span><input type="checkbox" role="switch" aria-checked={on} checked={on} onChange={e=>toggle(e.target.checked)}/></label>
            {on&&<div className={styles.area_parts}>{(['info','nutrition'] as const).map(part=>{
              const v=area_input.parts?.[part]??{w:'',h:''},tag=part_titles[part];
              const change=(field:'w'|'h',value:string)=>{set_areas(old=>({...old,[area_key]:{...area_input,parts:{info:area_input.parts?.info??{w:'',h:''},nutrition:area_input.parts?.nutrition??{w:'',h:''},[part]:{...v,[field]:value}}}}));mark_dirty();};
              return <div key={part} className={styles.area_part_row}><span>{tag}</span>
                <span className={styles.area_inputs}><input className={styles.area_input} inputMode="decimal" aria-label={`${tag} 부착 면적 가로 mm`} placeholder="가로" value={v.w} onChange={e=>change('w',e.target.value)}/>×
                <input className={styles.area_input} inputMode="decimal" aria-label={`${tag} 부착 면적 세로 mm`} placeholder="세로" value={v.h} onChange={e=>change('h',e.target.value)}/></span>
                {exact_notice(v,part)}
              </div>;
            })}</div>}
          </div>;})()}</div>}
          onChange={change_production}/>
          {nutrients&&nutrients.organic_acid_sources.length>0&&nutrients.basis!=='mixed'&&!sg_nip_omitted&&
            <div className={`${styles.local_parties} ${styles.precaution_field}`}>
              <label className={styles.field}>완제품 {nutrients.basis}당 유기산 총량 (g)
                <input className={styles.phrase_input} inputMode="decimal" placeholder="분석자료에서 확인한 값"
                  aria-describedby="organic_acid_help" maxLength={20} disabled={blocked||stale}
                  value={context.organic_acid_g??''} onChange={e=>change_production({...context,organic_acid_g:e.target.value,organic_acid_source:nutrients.source_signature})}/>
              </label>
              <small id="organic_acid_help" className={nutrients.organic_acid_g===null?styles.warn:styles.muted}>
                {nutrients.organic_acid_sources.slice(0,3).join('· ')} 등 유기산 원료가 있습니다. 탄수화물과 중복되지 않는 총량을 입력하세요. 확인한 경우에만 0을 입력하세요. 미입력·유효하지 않은 값은 영양표 계산을 보류합니다.
              </small>
            </div>}
          {/* 12/3 박진혁(최유진 PM 2차 의견): 주의 문구 선택 입력. 미리보기 주의 문구 줄과 같은 초안 값(apply_preview_edit)이라 양쪽이 함께 바뀐다.
              국가·품목별 표시 의무가 확인되지 않아 필수(빨간 칸)로 두지 않는다. 출력 보류 조건은 그대로. 
              12/7(채주현 피드백 6번): 입력 안내(placeholder)를 한국어 예시로 바꿨다. 안내용 글자일 뿐 라벨 내용으로 자동 입력하지 않는다(두 나라 동일). */}
          {/* 2026-12-12(최유진, 담당자 요청: 토글 대신 체크박스, 체크하면 입력): FR·SG 모두 일반 주의 문구는
              법정 필수가 아니다(조건부 경고는 출력 전 확인 "첨가물 추가 표시 문구"에서 따로 확인). 입력칸을 늘 펼치지 않고 [주의 문구 (선택)] 체크를 켜면 나온다.
              체크를 풀면 문구를 지워 라벨에서 뺀다(미리보기 주의 문구 줄도 비어 숨겨짐). */}
          {precaution_row&&<div className={`${styles.local_parties} ${styles.precaution_field}`}>
            <label className={styles.opt_check}><input type="checkbox" checked={note_on} disabled={blocked||stale} onChange={e=>toggle_note(e.target.checked)}/>주의 문구 (선택)</label>
            {note_on&&<textarea className={styles.phrase_input} aria-label="주의 문구" lang={country_code==='fr'?'fr':'en'} value={note_text} disabled={blocked||stale} onFocus={()=>set_note_focus(true)} onBlur={()=>{set_note_focus(false);request_note();}}
              placeholder="예: 개봉 후 즉시 섭취, 가열 시 화상 주의 등" onChange={e=>apply_preview_edit('precaution',e.target.value)}/>}
          </div>}
        </section>}
        {/* 12/3 박진혁: "필수 문구" 카드 제거. 문구 수정은 라벨 미리보기 직접 수정(편집 팝업)으로, 수치·단위는 제품 관리에서 고친다.
            카드의 상태 배지·i 설명(검토 사유·자동 생성 원본·한국어 뜻·비교 근거·모의 번역 원문)은 편집 팝업·툴팁·라벨 검토 결과로 옮겼다. */}
        {/* 2026-12-14(채주현, 31차 · 채채 "해석 창을 화면 빈 곳에"): 문구 수정 창은 입력 카드 아래 빈 자리(#label_edit_slot)에 열린다(label_sheet EditPopup → portal).
            25차에는 왼쪽 칸 맨 위였는데 입력 카드를 가려서 아래로 옮겼다. */}
        <div id="label_edit_slot" className={styles.edit_slot}/>
      </div>
      <div className={styles.right}>
        {/* 12/3 화면 정리(PM): 라벨은 흰 카드 없이 바로 배치. 라벨 아래 오른쪽에 [이전 작업]·[임시저장]·[저장]. */}
        <h2 className={styles.visually_hidden}>라벨 미리보기 ({pack==='unit'?'개별포장':'외박스'})</h2>
        <div className={styles.preview_head}>
          <LabelHeader pack={pack} on_pack={switch_pack} can_export={Boolean(export_rows)&&!stale&&!blocked&&!source_conflicts.length} on_pdf_actual={part=>{if(!key)return;set_actual_open({part,key});set_actual_checks(empty_actual_checks());set_actual_checked_key(null);set_actual_problem([]);}}/>
        </div>
        {!draft?<div className={styles.empty_sheet}>{!country_code?'상단에서 수출국 선택 필요':options&&!options.length?'수출 대상 제품 없음':error||list_error?'제품을 불러오지 못함':'제품 불러오는 중'}</div>
          :stale?<><p role="alert" className={styles.warn}>{source_changed?<>제품 관리 값이 바뀌었는데 저장 당시 자동 초안이 없어 어느 줄이 바뀌었는지 비교할 수 없습니다. 아래는 저장 당시 미리보기이며 최신 제품 관리 값으로 검증된 라벨이 아닙니다(저장·출력은 막혀 있어요). 직접 고친 문구는 자동으로 바꾸지 않았습니다. {refill_button}</>:'라벨 필수 사항 입력 상태 확인 불가 · 입력 초기화 후 재입력'}</p>{source_changed&&<div id="label_print_source" aria-label="저장 당시 미리보기(최신 값으로 검증되지 않음)"><LabelSheet key={`old-${key??''}`} rows={without_date(draft.rows)!} country_code={country_code} nutrition={null}/></div>}</>
          :<>{source_conflicts.length>0&&<p role="alert" className={styles.warn}>제품 관리 값 변경 줄에 직접 수정 문구 있음: {source_conflicts.join(', ')}. 새 값과 일치 확인 후 해당 줄 재수정 또는 원본 복원 전까지 저장·출력 불가 · 직접 수정 문구는 자동 변경 안 함</p>}<div id="label_print_source"><LabelSheet key={key??''} rows={without_date((output?.draft??live_draft??draft).rows)!} country_code={country_code} nutrition={nutrition}
            edit={blocked?undefined:{editable:preview_edit_keys,originals:original?Object.fromEntries(original.rows.map(r=>[r.key,r])):undefined,references,on_apply:(k,v)=>apply_preview_edit(k,v,true),on_restore:restore_row_text}}
            checks={{rows:split_checks.rows,state:context?.output_checks,on_pick:pick_sheet_check}}/></div></>}
        {!stale&&area_key&&area_input&&country_code&&export_rows&&<LayoutPreview
          country={country_code} area={area_input} content_key={print_key('all')} mark={output_mark('all')}
          has_panel={export_rows.some(r=>r.key==='nutrition')} disabled={blocked}
          on_compact={compact=>{set_areas(old=>({...old,[area_key]:{...area_input,compact}}));mark_dirty();}}
        />}
        {date_notice&&<p className={styles.warn} role="alert">{date_notice.message}</p>}
        {!stale&&saved_issues.length>0&&<div role="alert" className={styles.warn}>
          {saved_issues.map((issue,i)=><p key={i}>{issue}</p>)}
          {refill_button}
        </div>}
        {context?.source_recheck&&Array.isArray(context.previous_source_notes)&&<div className={styles.warn}>
          이전 입력은 계산에서 제외했습니다. 필요한 값을 다시 입력하세요. 재대조를 마치면 이 안내가 사라집니다.
          <ul>{context.previous_source_notes.map((note,index)=>typeof note==='string'&&<li key={index}>{note}</li>)}</ul>
        </div>}
        {context?.source_recheck&&<label className={styles.check_line}>
          <input type="checkbox" checked={false} disabled={blocked||stale}
            onChange={()=>change_production({...context,source_recheck:undefined,previous_source_notes:undefined})}/>
          제품 정보 변경 전 입력한 포장 문구·판본·원료 규격서 근거를 최신 원자료와 다시 대조했습니다. 가림 여부와 반올림 단위는 다시 선택하세요.
        </label>}
        {country_result&&context&&nutrients&&<CountryReviewPanel review={country_result} disabled={blocked}
          on_apply_name={name=>apply_preview_edit('product_name',name,true)}
          on_change={country_answers=>{
            const packaging_changed=country_answers.packaging_claims!==country_result.packaging_claims||
              Boolean(country_answers.packaging_review?.registered_removed)!==Boolean(country_result.packaging.value.registered_removed)||
              (country_answers.packaging_review?.reference??'')!==(country_result.packaging.value.reference??'');
            const next=packaging_changed?invalidate_edit(context,'packaging_claims'):context;
            change_production({...next,country_answers,country_answers_source:nutrients.source_signature});
          }}/>}
        {country_code&&<div className={styles.sheet_actions}>
          <span role="status" className={styles.muted}>{status_text}</span>
          {!tool_slot&&works_button}
          <button type="button" className={styles.btn_outline} disabled={!can_save||!output||blocked||stale||source_conflicts.length>0} title={can_save?undefined:(works_view?.notice||'로그인 시 계정에 임시저장 가능')} onClick={()=>void save_work('temp')}>임시저장</button>
          <button type="button" className={styles.btn_fill} disabled={!can_save||!output||blocked||stale||source_conflicts.length>0||final_blocked} title={!can_save?(works_view?.notice||'로그인 시 계정에 저장 가능'):missing.length?`필수 입력: ${missing.join(', ')}`:input_errors.length?`입력 오류: ${input_errors.join(', ')}`:final_gate.length?final_blocker_message(final_gate):undefined} onClick={()=>set_reviewer_open(true)}>저장</button>
        </div>}
        {reviewer_open&&output&&!stale&&!final_blocked&&<ReviewerDialog value={reviewer} on_change={set_reviewer} on_submit={()=>void save_work('final')} on_close={()=>set_reviewer_open(false)}/>}
        {actual_open&&actual_open.key===key&&country_code&&
          <form className={styles.actual_form} aria-label="PDF 출력 확인" onSubmit={e=>{e.preventDefault();if(ready)void print_actual(part);}}>
            <strong>PDF {part_titles[part]} 출력 확인</strong>
            {identity&&<span className={styles.expiry_hint}>출력본 {identity.version} · {identity.lot?`LOT ${identity.lot}`:'LOT 미표기'}{split&&' · 두 파일의 출력본 번호가 같은지 확인하세요.'}</span>}
            {pre.length>0?<><span className={styles.warn}>출력 불가 사유 {pre.length}건</span><ul role="alert" className={styles.warn}>{pre.map(b=><li key={b}>{b}</li>)}</ul></>:<span className={styles.muted}>출력 직전 실규격·글자 크기(x-height) 다시 측정</span>}
            {output_mark(part)?.mm&&<span className={styles.muted}>{country_code==='fr'?'순내용량 숫자':'기한 문구·숫자'} 높이 {output_mark(part)?.mm} mm 이상 검사 · 인쇄 배율 100%로 출력 후 실측하세요.</span>}
            <label>확인 담당자<input className={styles.reviewer_input} value={actual_by} placeholder="이름" onChange={e=>set_actual_by(e.target.value)}/></label>
            <label className={styles.check_line}><input type="checkbox" checked={c.content} onChange={e=>set_checks(part,{...c,content:e.target.checked})}/>출력 문구 전체를 제품 관리 원자료·미리보기 [확인] 항목과 대조해 확인</label>
            {split&&<label className={styles.check_line}><input type="checkbox" checked={c.same_pack} onChange={e=>set_checks(part,{...c,same_pack:e.target.checked})}/>{part==='info'?'영양 정보':'제품 정보'} 라벨과 같은 포장에 함께 부착</label>}
            {split&&<label className={styles.check_line}><input type="checkbox" checked={c.covers_all} onChange={e=>set_checks(part,{...c,covers_all:e.target.checked})}/>기존 포장 표시를 포함해 필수 표시사항이 모두 있음</label>}
            {split&&country_code==='fr'&&<label className={styles.check_line}><input type="checkbox" checked={c.same_view} onChange={e=>set_checks(part,{...c,same_view:e.target.checked})}/>식품명·순내용량이 같은 시야에 보임(EU 1169/2011 제13조 제5항)</label>}
            {rechecking&&<span role="alert" className={styles.warn}>라벨 내용이 바뀌어 확인이 풀림 · 바뀐 내용으로 다시 확인 필요</span>}
            {actual_problem.length>0&&<ul role="alert" className={styles.warn}>{actual_problem.map(b=><li key={b}>{b}</li>)}</ul>}
            <div className={styles.actual_actions}>
              <button type="submit" className={styles.btn_fill} disabled={!ready||checking||blocked}>출력</button>
              <button type="button" className={styles.btn_small} onClick={()=>set_actual_open(null)}>취소</button>
            </div>
          </form>}
        {/* 12/3 PM: 영양표·출력 영역과 "자동 생성 원본 및 수정 내용 비교" 카드 삭제. 원본은 필수 문구 i 설명에 표시. 출력 모델·PDF 서비스 코드는 그대로. */}
      </div>
    </div>
    {/* 12/3 박진혁: 검토 사항 + 식품 규제 점검 결과 → 라벨 검토 결과 하나(조치 필요 → 검토 필요 → 자료 확인됨 접힘). 최유진 PM의 아래 노란 상자 자리·모양 유지. */}
    {/* 2026-12-13(담당자 결정): 아래 노란 "라벨 검토 결과" 상자(ReviewResult)를 화면에서 지웠다. 판정(label_review_result·final_gate)은 그대로이고,
        저장 버튼 비활성 사유(title)·PDF 출력 창의 보류 사유·미리보기 [확인]·빨간 입력칸으로 보인다. */}
  </div>;
}

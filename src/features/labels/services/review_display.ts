import type { regulatory_evidence } from './regulatory_evidence';
import type { DraftReview } from './draft_review';
import type { ProductionInput, ProductionReview } from './label_output';
import type { DraftRow } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { note_needs_translation, note_source_text } from './precaution_note.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_groups_in } from './ai_checks.ts';

// R1~R3: 화면 표시용 요약만 계산한다. 검토 데이터·법령 근거·출력 모델은 읽기만 하며 변경하지 않는다.
type Evidence = ReturnType<typeof regulatory_evidence>;
type Check = Evidence['checks'][number];
export type CheckStatus = 'input_needed' | 'review' | 'input_present';
export const check_status_labels: Record<CheckStatus, string> = { input_needed: '입력 확인 필요', review: '조건 검토 필요', input_present: '등록 자료 있음' };
const order: CheckStatus[] = ['input_needed', 'review', 'input_present'];

// R1: 상태별 건수와 정렬. 입력 확인이 필요한 항목을 먼저 보여 주고, 같은 상태 안에서는 기존 순서를 유지한다.
export function summarize_checks(evidence: Evidence) {
  const counts: Record<CheckStatus, number> = { input_needed: 0, review: 0, input_present: 0 };
  for (const check of evidence.checks) counts[check.status as CheckStatus]++;
  const rank = (c: Check) => order.indexOf(c.status as CheckStatus);
  const sorted = evidence.checks.map((check, index) => ({ check, index })).sort((a, b) => rank(a.check) - rank(b.check) || a.index - b.index).map(x => x.check);
  return { total: evidence.checks.length, counts, sorted };
}

// R2: 하단 "검토 사항"에서 위 규제 검토 패널과 같은 문장을 반복하는 "국가별 표시 조건" 그룹만 화면에서 뺀다.
// 원본 review.groups(PDF·초안 사유 연결에 사용)는 그대로 둔다.
export function display_review_groups(review: DraftReview, evidence: Evidence | null) {
  const panel = new Set((evidence?.checks ?? []).map(c => `${c.topic}: ${c.reason} (${c.reference})`));
  const groups = review.groups.filter(g => !(g.id === 'regulations' && g.reasons.every(r => panel.has(r))));
  return { groups, moved: review.groups.length - groups.length };
}

// 12/3 박진혁: "라벨 검토 결과" 화면 분류(최유진 PM 2차 의견 반영). 검토 로직·법령 근거·출력 모델은 읽기만 하고 바꾸지 않는다.
// - action(조치 필요, 기본 화면·빨간색): 이 제품에서 실제로 찾은 누락·미확인·불일치·오류 중 사용자가 고칠 수 있는 구체적 원인만.
//   제품 관리 미확인 항목, 제품 관리 영양 계산 보류, 현지어 번역 필요, 필수 문구 확인 필요(주의 문구 제외), 제품 수치 확인 필요,
//   라벨 필수 사항 입력 오류(빨간 칸으로 드러나지 않는 날짜 순서·사업자 소재지 등), 직접 수정한 문구 재확인.
//   왼쪽 라벨 필수 사항의 빨간 칸(빈 필수 칸)과 같은 원인은 여기서 반복하지 않는다.
// - detail("상세 검토 및 법령 근거" 접힘 하나): 규제 점검 전 항목(상태 그대로), 영역별 검토 사유, 국가별 알레르기 상세, 공통 법령·조항 요약.
//   "자료 확인됨"은 기본 화면에 따로 두지 않는다. 숨긴 항목을 검증 완료로 바꾸지 않으며 상태 이름은 그대로 보인다.
// - 주의 문구는 국가·품목별 의무가 확인되지 않아 조치 필요로 강제하지 않는다(라벨 필수 사항 아래 선택 입력). 출력 보류 조건은 그대로.
export type ReviewField = { key: string; label: string; component?: string | null; status_label: string };
// 12/4(최유진 PM 요청): count = 실제 조치 항목 수(경고 종류 수가 아님). 조치 필요 집계는 count의 합이다.
// display: 화면에 보일 줄(없으면 lines). lines는 최종 저장 차단 사유 그대로 둔다(final_save_gate가 씀).
export type ActionItem = { id: string; title: string; lines: string[]; count: number; link?: 'products'; display?: string[] };
// 12/4: 조치가 아닌 안내. notes = 일반 확인 권고·조건부 항목(조건이 확인될 때만 입력), linkage = 제품 관리 API 미연동(사용자가 입력할 것이 아님).
export type NoteItem = { id: string; title: string; lines: string[] };
// 조건이 확인되지 않은 항목은 비어 있어도 필수 조치로 세지 않는다. 조리 방법은 제품에 따라 다르고, 외박스의 보관·조리는 개별포장 기준 값이라 외박스 표시 조건이 확인될 때만 필요하다.
// 2026-12-13(담당자 결정): 개별포장 보관 방법도 조건부가 될 수 있다 — storage_conditional(output_checks.storage_is_conditional)이 true일 때.
//  FR: DLC를 골랐거나 냉동·냉장이면 필수(부속서 X 2(b)·제25조), 아니면 조건부. SG: 냉장 식품이면 필수(Second Schedule 8·10(3)), 아니면 조건부.
export const conditional_row_keys = (pack?: 'unit' | 'outer', storage_conditional?: boolean) => pack === 'outer' || storage_conditional ? ['storage', 'instructions'] : ['instructions'];
// 제품 자체의 수치·단위 줄. 제품 관리에서 고치는 것이 원칙이라 미리보기 직접 수정 대상에서 뺀다.
export const product_value_keys = ['net_weight', 'count', 'unit_quantity', 'gross'];
// 라벨 필수 사항(생산분·사업자)·제품 관리에서 채우는 줄. 빨간 칸·제품 관리 항목으로 드러나므로 문구 확인 목록에서 뺀다.
export const form_row_keys = ['production_date', 'expiry_date', 'lot', 'origin', 'manufacturer', 'exporter', 'importer', 'operator', 'nutrition'];
// 국가·품목별 표시 의무가 확인되지 않아 모든 제품에 강제하지 않는 선택 문구.
// 2026-12-10 최유진(3단계): 수출자도 입력 화면에서 "(선택)"이고 두 나라 모두 필수 표시 항목이 아니다(FR 제9조 제1항 (h)·SG 5(4)(e)는 식품사업자·현지 수입자) → 비어 있으면 라벨에서 줄을 뺀다(자리표시로 인쇄하지 않음).
// 2026-12-13(담당자 결정): 제조원도 [제조원 (선택)] 입력 칸에서 넣을 때만 라벨에 나온다(법정 필수 아님) → 비어 있으면 줄을 뺀다. 수출자 줄은 더 채우지 않는다.
export const optional_row_keys = ['precaution', 'exporter', 'manufacturer'];
// 미리보기에서 수입자·책임사업자를 한 줄로 합치는지. 같은 사업자면 합친다(12/3 PM).
// 2026-12-11(최유진, 담당자 결정): 둘 다 비어 있을 때도 "Importateur / Opérateur responsable: [À vérifier]" 한 줄.
// 법정 표시는 책임 식품사업자 한 곳(EU 1169/2011 제8조 제1항·제9조 제1항 (h): EU 밖 제조면 EU 수입자 / SG 식품규정 5(4)(e): 현지 수입자·유통업자·대리인)이라 빈 자리표시 두 줄은 불필요.
// 자리표시는 그대로 남아 실제 부착용 출력을 막는다(필수 항목, 숨기지 않음). 초안·저장 데이터는 두 줄 그대로.
export const local_rows_merged = (importer?: { text: string }, operator?: { text: string }): boolean => Boolean(importer && operator && importer.text.trim() === operator.text.trim());
// 생산분 검토 사유가 가리키는 라벨 필수 사항 영역. 그 영역에 빨간 칸이 있으면 같은 원인이라 반복하지 않는다.
type Area = 'date' | 'lot' | 'party' | 'exporter' | 'other';
export function production_area(reason: string): Area {
  if (/수출자|제조원/.test(reason)) return 'exporter';   // 2026-12-13: 선택 입력 칸 이름이 제조원
  // 2026-12-10(레퍼런스 대조): FR 기한 종류 미선택은 출력 전 확인 사유(output_check_problems)가 같은 원인을 이미 보여 준다 → 한 번만 보이게 일반 안내로 분류.
  if (/^프랑스 기한 종류/.test(reason)) return 'other';
  // 12/9(59): LOT 생략 불가 사유는 문구에 "기한"이 들어가도 기한 빈칸(빨간 칸)과 같은 원인이 아니므로 로트 영역으로 분류해 항상 표시한다.
  if (/^(?:로트 번호 생략 불가|LOT 번호 미입력)/.test(reason)) return 'lot';
  if (/제조일|기한/.test(reason)) return 'date';
  if (/로트/.test(reason)) return 'lot';
  if (/수입자|책임사업자|현지 사업자/.test(reason)) return 'party';
  return 'other';
}
// 12/3 박진혁: 라벨 필수 사항의 명확한 입력 오류(빈칸 말고 값이 틀린 것). 라벨 검토 결과 "라벨 필수 사항 확인 필요"와 [저장] 제한이 같은 기준을 쓴다.
// 빨간 칸(빈 필수 칸)이 있는 영역의 사유는 같은 원인이라 빼고, 선택 항목인 수출자는 입력했을 때만, 일반 안내·제조원 주소 사유(other)는 오류로 보지 않는다.
export function production_input_errors(missing_inputs: string[], production_reasons: string[], exporter_entered = false): string[] {
  const red = { date: missing_inputs.some(m => m === '제조일' || m === '기한'), lot: missing_inputs.includes('로트 번호'), party: missing_inputs.some(m => m.startsWith('현지 사업자')), exporter: missing_inputs.some(m => m.startsWith('제조원')) };
  return production_reasons.filter(r => { const a = production_area(r); return !(a === 'other' || red[a] || (a === 'exporter' && !exporter_entered)); });
}
export function label_review_result(input: {
  evidence: Evidence | null; review: DraftReview | null; missing_inputs: string[]; missing_fields: ReviewField[];
  rows: DraftRow[]; held_reasons: string[]; exporter_entered?: boolean;
  // 12/4: all_rows = 생산분 줄까지 포함한 전체 줄(한글로 남은 제조원·제조국의 번역 필요 표시용), allergen_issues·ai_issues = 알레르기·AI 확인 필요 사유.
  all_rows?: DraftRow[]; allergen_issues?: string[]; ai_issues?: string[]; pack?: 'unit' | 'outer'; storage_conditional?: boolean;
  // 12/7: 직접 입력한 주의 문구의 번역 상태 사유(번역 중·미적용·미승인·검증 실패 등). 번역이 필요한 줄이 아니면 null.
  note_issue?: string | null;
  // 12/7: 제품 관리 "주의 문구"가 있으나 확인 전이라 라벨에 넣지 않은 경우의 확인 상태 문구(없으면 null).
  caution_unconfirmed?: string | null;
  // 12/9(59 보완): 생산분 검토가 아직 돌지 않는 기본 상태에서도 보여야 하는 입력 오류(LOT 생략 조건 미충족). 생산분 검토 사유와 같으면 한 번만 보인다.
  extra_input_errors?: string[];
  // 2026-12-11(최유진, 담당자 요청): 입력칸·미리보기에 이미 빨갛게 보이는 사유(place = 보이는 곳). 검토 결과에서는 긴 문장 대신 "어디에 몇 건"만 보인다.
  inline_input_errors?: { text: string; place: string }[];
}) {
  const checks = input.evidence ? summarize_checks(input.evidence).sorted : [];
  const rows = input.rows.filter(r => !form_row_keys.includes(r.key));
  const action: ActionItem[] = [];
  if (input.missing_fields.length) action.push({ id: 'product_fields', title: '제품 관리 미확인', lines: input.missing_fields.map(f => `${f.component ? `${f.component} ` : ''}${f.label}${f.status_label === '미확인' ? '' : ` (${f.status_label})`}`), count: input.missing_fields.length, link: 'products' });
  if (input.held_reasons.length) action.push({ id: 'nutrition_held', title: `제품 관리 영양 계산 보류 ${input.held_reasons.length}건`, lines: input.held_reasons, count: input.held_reasons.length, link: 'products' });
  // 현지어 번역: 제품 관리는 현지어 번역을 제공하지 않는다(제품 관리 명세 "범위 밖"). 제품 관리 원문(한국어·영문)을 라벨 언어로 옮겨야 하는 줄.
  // 12/4(PR #26 의견): 한글로 남은 제조원·제조국(원산지)도 번역 필요 목록에 보인다. 영양 줄은 제외.
  const translate = (input.all_rows ?? input.rows).filter(r => r.status === 'pending' && r.source_fill?.translate && !r.ai && r.key !== 'nutrition' && (!form_row_keys.includes(r.key) || r.key === 'manufacturer' || r.key === 'origin'));
  // 12/7: 직접 입력한 주의 문구가 아직 번역되지 않았으면 같은 "현지어 번역 필요"에 넣는다(원문은 삭제하지 않고 라벨에는 번역 전 표시로 남는다).
  const note_pending = (input.all_rows ?? input.rows).filter((r: DraftRow) => note_needs_translation(r));
  const translate_lines = [...translate.map(r => `${r.label_ko} (제품 관리 ${r.source_fill?.language === 'ko' ? '한국어' : '영문'} 원문)`), ...note_pending.map((r: DraftRow) => `${r.label_ko} (직접 입력한 원문 · ${input.note_issue ?? '번역 필요'})`)];
  if (translate_lines.length) action.push({ id: 'translate', title: `현지어 번역 필요 ${translate_lines.length}개`, lines: translate_lines, count: translate_lines.length });
  const conditional = conditional_row_keys(input.pack, input.storage_conditional);
  const pending_all = rows.filter(r => r.status === 'pending' && !r.source_fill?.translate && !product_value_keys.includes(r.key) && !optional_row_keys.includes(r.key));
  const allergen_issues = [...new Set(input.allergen_issues ?? [])];
  // 12/10(6): 알레르기 줄이 보류인 이유는 "알레르기 확인 필요"가 이미 사유와 함께 보여 주므로 "라벨 문구 확인 필요"에서는 뺀다(같은 원인을 두 번 세지 않음). 최종 저장 차단은 allergen_held로 그대로 유지한다.
  const pending_raw = pending_all.filter(r => !(conditional.includes(r.key) && !r.text.trim()));
  const allergen_held = allergen_issues.length > 0 && pending_raw.some(r => r.key === 'allergens');
  const pending = allergen_held ? pending_raw.filter(r => r.key !== 'allergens') : pending_raw;
  const conditional_empty = pending_all.filter(r => conditional.includes(r.key) && !r.text.trim());
  if (pending.length) action.push({ id: 'pending', title: `라벨 문구 확인 필요 ${pending.length}개`, lines: pending.map(r => `${r.label_ko}${r.text.trim() ? '' : ' (미입력)'}`), count: pending.length });
  const values_all = rows.filter(r => r.status === 'pending' && !r.source_fill?.translate && product_value_keys.includes(r.key));
  // 제품 관리 API가 아직 값을 주지 않는 수치(외박스 입수량·순중량·총중량)는 사용자 미입력이 아니라 연동 대기다. 채주현 담당 PR #23 연동 상태와 구분해 따로 안내한다.
  const waiting = (r: DraftRow) => r.reason.includes('반영 대기');
  const values = values_all.filter(r => !waiting(r));
  const linkage_rows = values_all.filter(waiting);
  // 사유가 같은 수치 줄은 이름을 모아 한 번만 적는다(검토 묶음 안내 꼬리 " · … 참조"는 화면에서만 뺀다).
  if (values.length) action.push({ id: 'product_values', title: `제품 수치 확인 필요 ${values.length}개`, lines: condense(values.map(r => [`${r.label_ko}${r.text.trim() ? '' : ' (미입력)'}`, r.reason.replace(/ · [^·]*검토 사항 참조$/, '')])).map(([names, reason]) => `${names} — ${reason}`), count: values.length, link: 'products' });
  // 라벨 필수 사항 입력 오류: 생산분 검토 사유 중 빨간 칸으로 드러나지 않는 것만(예: 날짜 순서 오류, 대상국이 아닌 사업자 소재국).
  const input_errors = [...new Set([...production_input_errors(input.missing_inputs, input.review?.groups.find(g => g.id === 'production')?.reasons ?? [], input.exporter_entered), ...(input.extra_input_errors ?? [])])];
  const inline = (input.inline_input_errors ?? []).filter(e => input_errors.includes(e.text));
  const inline_texts = new Set(inline.map(e => e.text)), places = [...new Set(inline.map(e => e.place))];
  const display = inline.length ? [...input_errors.filter(l => !inline_texts.has(l)), `${places.map(p => `${p} ${inline.filter(e => e.place === p).length}건`).join(' · ')} — 해당 입력칸에 표시`] : undefined;
  if (input_errors.length) action.push({ id: 'input_errors', title: `라벨 필수 사항 확인 필요 ${input_errors.length}건`, lines: input_errors, count: input_errors.length, ...(display ? { display } : {}) });
  // 12/4: 알레르기 확인 필요(미확인 원재료·분류 미확인 교차접촉·원재료별 정보 없음·AI 불확실)와 AI 번역 확인 필요(불확실·형식 문제).
  if (allergen_issues.length) action.push({ id: 'allergen_check', title: `알레르기 확인 필요 ${allergen_issues.length}건`, lines: allergen_issues, count: allergen_issues.length, link: 'products' });
  const ai_uncertain = (input.all_rows ?? input.rows).filter(r => r.ai?.uncertain && r.status !== 'edited' && r.key !== 'allergens').map(r => `${r.label_ko}${r.ai?.note ? ` (${r.ai.note})` : ''}`);
  // 2026-12-11: AI 결과 문제 목록의 "product_name: 사유" 같은 문구 줄 사유는 위 줄 단위 안내(한국어 이름·사유·AI 후보)에 이미 있으면 뺀다(내부 키 이름으로 한 번 더 보이던 중복).
  const ai_rows = (input.all_rows ?? input.rows).filter(r => r.ai?.uncertain && r.status !== 'edited' && r.key !== 'allergens');
  const already_shown = (issue: string) => { const m = /^([a-z_]+): (.+)$/.exec(issue); return Boolean(m && ai_rows.some(r => r.key === m[1] && m[2].split(', ').every(part => (r.ai?.note ?? '').includes(part)))); };
  const named = (issue: string) => { const m = /^([a-z_]+): (.+)$/.exec(issue), r = m && (input.all_rows ?? input.rows).find(x => x.key === m[1]); return m && r ? `${r.label_ko}: ${m[2]}` : issue; };
  const ai_lines = [...new Set([...ai_uncertain, ...(input.ai_issues ?? []).filter(i => !already_shown(i)).map(named)])];
  if (ai_lines.length) action.push({ id: 'ai_check', title: `AI 번역 확인 필요 ${ai_lines.length}건`, lines: ai_lines, count: ai_lines.length });
  // 일반 확인 권고(필수 조치 아님): 직접 수정한 문구, 조건이 확인되지 않은 항목. 직접 입력한 제조원 외국어 명칭은 공식 명칭 확인·법령 검증이 끝났다는 뜻이 아니다.
  const notes: NoteItem[] = [];
  const edited = (input.all_rows ?? input.rows).filter(r => r.status === 'edited');
  if (edited.length) notes.push({ id: 'edited', title: `직접 수정한 문구 ${edited.length}개 · 한국어 뜻·표시 내용 재확인 권장`, lines: edited.map(r => r.key === 'manufacturer' ? `${r.label_ko} (입력한 외국어 명칭 · 공식 명칭 확인 전)` : r.label_ko) });
  // 12/7: 주의 문구에 알레르기 표현이 있으면 알레르기 줄과 중복·불일치할 수 있다. 자동으로 지우거나 고치지 않고 확인만 권한다.
  const precaution_row = (input.all_rows ?? input.rows).find((r: DraftRow) => r.key === 'precaution');
  if (precaution_row && precaution_row.status === 'edited' && allergen_groups_in(note_source_text(precaution_row)).length) notes.push({ id: 'precaution_allergen', title: '주의 문구에 알레르기 표현 포함 · 알레르기 줄과 중복·불일치 여부 확인 권장(자동 수정 없음)', lines: ['주의 문구'] });
  if (input.caution_unconfirmed) notes.push({ id: 'caution_unconfirmed', title: `제품 관리 주의 문구 미확인(${input.caution_unconfirmed}) · 라벨 미반영 · 제품 관리에서 확인하거나 이 화면에 직접 입력`, lines: ['주의 문구'] });
  if (conditional_empty.length) notes.push({ id: 'conditional', title: `조건부 항목 ${conditional_empty.length}개 · 필요 조건이 확인될 때만 입력`, lines: conditional_empty.map(r => r.label_ko) });
  const linkage: NoteItem[] = linkage_rows.length ? [{ id: 'linkage', title: `제품 관리 연동 대기 ${linkage_rows.length}개 · 사용자가 입력할 항목 아님`, lines: linkage_rows.map(r => r.label_ko) }] : [];

  // 상세 검토: 영역별 사유. 규제 점검 문장과 같은 문장, 조치 필요에 나온 문장, 빨간 칸·선택 수출자와 같은 생산분 사유는 빼고,
  // 알레르기 묶음(후보 건수·구성품 원문·교차접촉)은 국가별 알레르기 상세와 같은 내용이라 상세 하나로 보인다.
  const seen = new Set<string>([...checks.flatMap(c => [`${c.topic}: ${c.reason} (${c.reference})`, c.reason]), ...action.flatMap(a => a.lines)]);
  const groups = (input.review?.groups ?? []).filter(g => g.id !== 'allergens').map(g => ({ id: g.id, title: g.title,
    reasons: g.reasons.filter(r => !(g.id === 'production' && production_area(r) !== 'other')).filter(r => { if (seen.has(r)) return false; seen.add(r); return true; }) })).filter(g => g.reasons.length);
  // "대상: 사유" 꼴의 같은 사유(예: "1.1 쌀: 등록 영문 명칭 없음" × 9)는 "사유: 대상1, 대상2 …" 한 줄로 묶는다. 문장은 빠뜨리지 않는다.
  const compact = groups.map(g => ({ ...g, reasons: condense_reasons(g.reasons) }));
  return { action, action_count: action.reduce((sum, a) => sum + a.count, 0), notes, linkage, checks, groups: compact, clauses: clause_summaries(checks), header: evidence_header(checks), total_checks: checks.length, allergen_held };
}
// [이름, 사유] 목록에서 같은 사유끼리 이름을 모은다(처음 나온 순서 유지).
function condense(pairs: [string, string][]): [string, string][] {
  const map = new Map<string, string[]>();
  for (const [name, reason] of pairs) map.set(reason, [...(map.get(reason) ?? []), name]);
  return [...map.entries()].map(([reason, names]) => [names.join(', '), reason]);
}
export function condense_reasons(reasons: string[]): string[] {
  const out: string[] = [], index = new Map<string, number>(), names = new Map<string, string[]>();
  for (const reason of reasons) {
    const m = /^(.+?): (.+)$/.exec(reason);
    if (!m) { out.push(reason); continue; }
    const [, target, cause] = m;
    if (!index.has(cause)) { index.set(cause, out.length); out.push(''); names.set(cause, []); }
    names.get(cause)!.push(target);
  }
  for (const [cause, i] of index) { const list = names.get(cause)!; out[i] = list.length > 1 ? `${cause} ${list.length}개: ${list.join(', ')}` : `${list[0]}: ${cause}`; }
  return out;
}
// 12/3 박진혁(최유진 PM 2차 의견): 같은 조항 요약(예: Regulation 5)은 상세 검토 안에 한 번만 두고, 점검 항목에는 근거 조항 이름만 연결한다.
// 법령·출처·판본·조항·요약이 모두 같을 때만 하나로 보고, 하나라도 다르면 따로 둔다.
export function clause_summaries(checks: Check[]) {
  const map = new Map<string, { key: string; ref: string; summary: string; source: string; used_by: string[] }>();
  for (const check of checks) for (const s of check.sources) {
    const key = JSON.stringify([source_key(s), s.ref, s.summary_ko]);
    const entry = map.get(key) ?? { key, ref: s.ref, summary: s.summary_ko, source: source_key(s), used_by: [] };
    if (!entry.used_by.includes(check.id)) entry.used_by.push(check.id);
    map.set(key, entry);
  }
  return [...map.values()];
}

// 12/3 박진혁(최유진 PM 의견): 법령명·출처·보유 판본·최신성 상태·재확인 안내를 항목마다 반복하지 않고 위에 한 번만 보인다.
// 법령·출처·기본 주소(# 앞)·판본·열람일·최신성 확인이 모두 같은 근거만 한 묶음으로 본다. 하나라도 다르면 따로 둔다(임의로 합치지 않음).
// 조항 번호와 조항별 요약(항목마다 다른 근거)은 각 항목에 그대로 둔다.
type Source = Check['sources'][number];
export const base_url = (url: string) => url.split('#')[0];
export const source_key = (s: Source) => JSON.stringify([s.law, s.institution, base_url(s.url), s.version, s.checked_at, s.latest_verified]);
export function evidence_header(checks: Check[]) {
  const groups = new Map<string, { key: string; law: string; institution: string; url: string; version: string; checked_at: string | null; latest_verified: boolean }>();
  for (const check of checks) for (const s of check.sources) {
    const key = source_key(s);
    if (!groups.has(key)) groups.set(key, { key, law: s.law, institution: s.institution, url: base_url(s.url), version: s.version, checked_at: s.checked_at, latest_verified: s.latest_verified });
  }
  const notes = [...new Set(checks.map(c => c.note))];
  return { sources: [...groups.values()], shared_note: notes.length === 1 ? notes[0] : null };
}

// R3: 생산분·현지 사업자 입력 상태를 한 줄로 요약한다. 확인 체크된 값만 "확인됨"으로 센다.
export function production_summary(input: ProductionInput, review?: ProductionReview): string[] {
  const state = (entry: { value: string; confirmed: boolean }) => !entry.value.trim() ? '미입력' : entry.confirmed ? '확인됨' : '확인 전';
  // 2026-12-11: 목록 방식은 첫 한 곳만 쓴다(0 또는 1명). 예전 단일 입력(importer·operator)은 그대로 센다.
  const parties = Math.min((input.local_parties ?? []).length, 1) + (input.local_parties?.length ? 0 : [input.importer, input.operator].filter(Boolean).length);
  // 2026-12-13: 제조원은 [제조원 (선택)] 입력(저장 칸 exporter)으로만 라벨에 나온다.
  const items = [`제조일 ${input.manufactured_enabled===false?'미입력':state(input.manufactured_at)}`, `실제 기한 ${state(input.expiry_at)}`, `LOT ${state(input.lot)}`, `현지 사업자 ${parties}명`, `제조원 ${input.exporter ? '입력됨' : '미입력'}`];
  if (review) items.push(`검토 사항 ${review.reasons.length}건`);
  return items;
}

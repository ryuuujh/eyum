import type { regulatory_evidence } from './regulatory_evidence';
import type { DraftReview } from './draft_review';
import type { ProductionInput, ProductionReview } from './label_output';
import type { DraftRow } from './label_generator';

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

// 12/3 박진혁: "검토 사항"과 "식품 규제 점검 결과"를 하나의 "라벨 검토 결과"로 합친 화면 분류.
// 검토 로직·법령 근거·출력 모델은 읽기만 한다. 분류 기준:
// - action(조치 필요, 맨 위·빨간색): 사용자가 입력·확인·수정해야 하는 것 — 라벨 필수 사항 미입력, 제품 관리 미확인 항목,
//   필수 문구 번역 필요·확인 필요(보류), 규제 점검 "입력 확인 필요", 제품 관리 영양 계산 보류.
// - review(검토 필요): 자료는 있으나 조건·법적 판단이 남은 것 — 규제 점검 "조건 검토 필요", 영역별 검토 사유.
// - checked(자료 확인됨, 맨 아래 접힘): 규제 점검 "등록 자료 있음"만. 필요한 자료가 확인됐다는 뜻이며 법적 적합성 확정이 아니다.
//   미검증 항목은 여기에 넣지 않는다.
// 같은 문장은 한 번만 보여 준다(위에서 보인 규제 점검 문장·사유는 아래 영역별 사유에서 뺀다).
export type ReviewField = { key: string; label: string; component?: string | null; status_label: string };
export type ActionItem = { id: string; title: string; lines: string[]; check?: Check; link?: 'products' };
export function label_review_result(input: {
  evidence: Evidence | null; review: DraftReview | null; missing_inputs: string[]; missing_fields: ReviewField[];
  rows: DraftRow[]; held_reasons: string[];
}) {
  const checks = input.evidence ? summarize_checks(input.evidence).sorted : [];
  const action: ActionItem[] = [];
  if (input.missing_inputs.length) action.push({ id: 'inputs', title: `라벨 필수 사항 미입력 ${input.missing_inputs.length}개`, lines: input.missing_inputs });
  if (input.missing_fields.length) action.push({ id: 'product_fields', title: `제품 관리 미확인 항목 ${input.missing_fields.length}개`, lines: input.missing_fields.map(f => `${f.component ? `${f.component} · ` : ''}${f.label} · ${f.status_label}`), link: 'products' });
  const translate = input.rows.filter(r => r.status === 'pending' && r.source_fill?.translate);
  // 12/3 박진혁: 필수 문구 카드 제거 후 — 수치 줄(내용량·입수량·개별 내용량·총중량)은 미리보기에서 고치지 않고 제품 관리에서 고친다.
  // 그래서 보류된 수치 줄은 사유와 함께 따로 묶고 제품 관리 링크를 붙인다(카드의 i 설명에 있던 사유를 잃지 않게).
  const pending = input.rows.filter(r => r.status === 'pending' && !r.source_fill?.translate && !product_value_keys.includes(r.key));
  const values = input.rows.filter(r => r.status === 'pending' && !r.source_fill?.translate && product_value_keys.includes(r.key));
  if (translate.length) action.push({ id: 'translate', title: `필수 문구 번역 필요 ${translate.length}개`, lines: translate.map(r => r.label_ko) });
  if (pending.length) action.push({ id: 'pending', title: `필수 문구 확인 필요 ${pending.length}개`, lines: pending.map(r => `${r.label_ko}${r.text.trim() ? '' : ' (미입력)'}`) });
  if (values.length) action.push({ id: 'product_values', title: `제품 수치 확인 필요 ${values.length}개`, lines: values.map(r => `${r.label_ko}${r.text.trim() ? '' : ' (미입력)'} — ${r.reason}`), link: 'products' });
  for (const c of checks.filter(c => c.status === 'input_needed')) action.push({ id: `check_${c.id}`, title: `${c.topic} — ${c.reason}`, lines: [], check: c });
  if (input.held_reasons.length) action.push({ id: 'nutrition_held', title: `제품 관리 영양 계산 보류 ${input.held_reasons.length}건`, lines: input.held_reasons });
  const review_checks = checks.filter(c => c.status === 'review');
  const checked = checks.filter(c => c.status === 'input_present');
  // 위 규제 점검(전체 문장과 사유)과 조치 필요 줄에 이미 나온 문장은 영역별 사유에서 뺀다. 영역 사이에서도 같은 문장은 처음 한 번만.
  const seen = new Set<string>([...checks.flatMap(c => [`${c.topic}: ${c.reason} (${c.reference})`, c.reason]), ...action.flatMap(a => a.lines)]);
  const groups = (input.review?.groups ?? []).map(g => ({ id: g.id, title: g.title, reasons: g.reasons.filter(r => { if (seen.has(r)) return false; seen.add(r); return true; }) })).filter(g => g.reasons.length);
  // 12/3 박진혁(최유진 PM 의견): 같은 주제의 토글은 하나로. 검토 묶음이 "검토 필요"에 있는 같은 주제 규제 점검과 짝이면 그 점검 안에 사유를 넣는다.
  // 짝이 "조치 필요"·"자료 확인됨"에 있으면 분류를 옮기지 않기 위해 합치지 않는다. 국가별 알레르기 상세는 알레르기 토글 안에 둔다.
  const merged_ids = Object.entries(same_topic).filter(([group_id, check_id]) => groups.some(g => g.id === group_id) && review_checks.some(c => c.id === check_id));
  // 직접 고친 문구(카드의 "직접 수정" 배지 대신): 한국어 뜻·법적 표시 재검토가 필요하므로 검토 필요 맨 앞에 둔다.
  const edited = input.rows.filter(r => r.status === 'edited');
  const review_items: ReviewItem[] = [
    ...(edited.length ? [{ id: 'edited', title: `직접 수정한 문구 ${edited.length}개`, reasons: edited.map(r => `${r.label_ko}: ${r.text || '(비움)'} — ${r.reason}`), allergen_detail: false }] : []),
    ...review_checks.map(check => {
      const joined = merged_ids.filter(([, check_id]) => check_id === check.id).map(([group_id]) => groups.find(g => g.id === group_id)!);
      return { id: check.id, check, reasons: joined.flatMap(g => g.reasons), allergen_detail: check.id === same_topic.allergens || joined.some(g => g.id === 'allergens') };
    }),
    ...groups.filter(g => !merged_ids.some(([group_id]) => group_id === g.id)).map(g => ({ id: g.id, title: g.title, reasons: g.reasons, allergen_detail: g.id === 'allergens' && !review_checks.some(c => c.id === same_topic.allergens) })),
  ];
  if (!review_items.some(item => item.allergen_detail)) review_items.push({ id: 'allergen_detail', title: '국가별 알레르기 상세', reasons: [], allergen_detail: true });
  return { action, review_checks, groups, review_items, checked, total_checks: checks.length, header: evidence_header(checks) };
}
// 제품 자체의 수치·단위 줄. 제품 관리에서 고치는 것이 원칙이라 미리보기 직접 수정 대상에서 뺀다.
export const product_value_keys = ['net_weight', 'count', 'unit_quantity', 'gross'];
// 검토 묶음 id → 같은 주제의 규제 점검 id(알레르기·교차접촉 = C01 알레르기 및 교차접촉, 영양표 = E01 영양표).
const same_topic: Record<string, string> = { allergens: 'C01', nutrition: 'E01' };
export type ReviewItem = { id: string; check?: Check; title?: string; reasons: string[]; allergen_detail: boolean };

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
  const parties = (input.local_parties ?? []).length + (input.local_parties?.length ? 0 : [input.importer, input.operator].filter(Boolean).length);
  const address = input.manufacturer ? state(input.manufacturer.address) : '미입력';
  const items = [`제조일 ${state(input.manufactured_at)}`, `실제 기한 ${state(input.expiry_at)}`, `LOT ${state(input.lot)}`, `현지 사업자 ${parties}명`, `제조원 주소 ${address}`];
  if (input.exporter) items.push('수출자 입력됨');
  if (review) items.push(`검토 사항 ${review.reasons.length}건`);
  return items;
}

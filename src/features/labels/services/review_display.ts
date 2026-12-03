import type { regulatory_evidence } from './regulatory_evidence';
import type { DraftReview } from './draft_review';
import type { ProductionInput, ProductionReview } from './label_output';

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

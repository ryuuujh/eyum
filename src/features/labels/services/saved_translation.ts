// 12/8 박진혁(번역 2차): 불러온(고정) 저장본의 "미번역 문구만" 선택 번역 — 순수 함수.
// 고정(pinned) 보호는 해제하지 않는다. 사용자가 명시적으로 요청했을 때만, 요청 시점에 미번역이던 번역 대상 줄만 바꾼다.
// 직접 수정한 줄(edited)·생산분(제조일·기한·LOT·사업자)·면적·수치·이미 번역된 줄은 건드리지 않는다. AI 결과는 현재 원자료에서 만든 기존 요청의 결과(승인 해시 변경 없음)다.
import type { MappedProduct } from '../adapters/product_api';
import type { LabelDraft } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { source_signature } from './label_generator.ts';
import type { AiResult } from './ai_translation';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { apply_ai_result } from './ai_translation.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { row_untranslated } from './meaning_display.ts';

// 제품 관리 원자료로 AI가 번역하는 줄만(주의 문구는 별도 직접 입력 번역 흐름, 제조국·사업자·수치는 번역 대상 아님).
export const selective_keys = ['product_name', 'ingredients', 'allergens', 'storage', 'instructions'];
export function untranslated_row_keys(draft: LabelDraft): string[] {
  return draft.rows.filter(r => selective_keys.includes(r.key) && r.status !== 'edited' && row_untranslated(r, draft.country)).map(r => r.key);
}
export type SelectiveGuard = { signature: string; country: string; texts: Record<string, string> };
export const make_guard = (product: MappedProduct, draft: LabelDraft, keys: string[]): SelectiveGuard =>
  ({ signature: source_signature(product), country: draft.country, texts: Object.fromEntries(keys.map(k => [k, draft.rows.find(r => r.key === k)?.text ?? ''])) });
export type SelectiveOutcome = { draft: LabelDraft; applied: string[]; skipped: { key: string; reason: 'source_changed' | 'country' | 'text_changed' | 'not_untranslated' | 'edited' | 'no_change' }[] };
export function apply_selective_translation(product: MappedProduct, draft: LabelDraft, ai: AiResult | null, guard: SelectiveGuard): SelectiveOutcome {
  const keys = Object.keys(guard.texts);
  const all = (reason: SelectiveOutcome['skipped'][number]['reason']): SelectiveOutcome => ({ draft, applied: [], skipped: keys.map(key => ({ key, reason })) });
  if (!ai || ai.country !== draft.country || guard.country !== draft.country) return all('country');
  // 원자료가 요청 때나 AI 결과 때와 달라졌으면(제품 관리 수정·다른 제품의 응답) 적용하지 않는다.
  if (guard.signature !== source_signature(product) || draft.source_signature !== source_signature(product)) return all('source_changed');
  const candidate = apply_ai_result(product, draft, ai) as LabelDraft;
  const applied: string[] = [], skipped: SelectiveOutcome['skipped'] = [];
  const rows = draft.rows.map(row => {
    if (!keys.includes(row.key)) return row;                                                            // 요청 때 미번역이 아니던 줄은 그대로(다른 줄·직접 입력값 보호)
    if (row.status === 'edited') { skipped.push({ key: row.key, reason: 'edited' }); return row; }
    if (row.text !== guard.texts[row.key]) { skipped.push({ key: row.key, reason: 'text_changed' }); return row; }   // 요청 뒤 문구가 바뀜
    if (!row_untranslated(row, draft.country)) { skipped.push({ key: row.key, reason: 'not_untranslated' }); return row; }
    const next = candidate.rows.find(r => r.key === row.key);
    if (!next || JSON.stringify(next) === JSON.stringify(row)) { skipped.push({ key: row.key, reason: 'no_change' }); return row; }
    applied.push(row.key);
    return next;
  });
  return applied.length ? { draft: { ...draft, rows }, applied, skipped } : { draft, applied, skipped };
}

// 12/8(발견 사항 48): 선택 번역 뒤 저장이 실패하던 문제(`assert_pair`: 원본 초안과 현재 초안의 문구가 다른데 현재 줄이 직접 수정이 아니면 거부).
// 불러온 저장본의 "원본 초안(자동 생성 기준선)"이 한국어 줄 그대로라서, 번역이 적용된 줄만 원본 초안의 같은 줄도 번역 결과로 맞춘다. 정상 흐름(새 초안은 AI 반영본이 기준선)과 같은 취급이다.
// - 실제로 적용된 줄(applied)만 바꾼다. 다른 줄·원자료 서명·생산분 서명·국가·포장·키는 그대로.
// - 원본과 현재가 같은 작업(키·국가·포장·원자료 서명·줄 구성)이 아니거나, 원본 쪽 줄이 직접 수정 상태이거나, 현재 줄이 직접 수정 상태이면 null(동기화 불가 → 번역을 적용하지 않는다).
// - assert_pair 검증을 우회·완화하지 않는다: 이 함수는 검증을 통과하도록 기준선을 맞출 뿐, 검증 코드는 바뀌지 않는다.
export function sync_original_rows(original: LabelDraft, next_draft: LabelDraft, applied: string[]): LabelDraft | null {
  if (original.key !== next_draft.key || original.country !== next_draft.country || original.pack !== next_draft.pack || original.source_signature !== next_draft.source_signature
    || original.production_signature !== next_draft.production_signature || original.rows.length !== next_draft.rows.length) return null;
  const rows = original.rows.map(o => {
    if (!applied.includes(o.key)) return o;
    const n = next_draft.rows.find(r => r.key === o.key);
    if (!n || o.status === 'edited' || n.status === 'edited' || o.title !== n.title || o.label_ko !== n.label_ko) return null;
    return n;
  });
  if (rows.some(r => r === null)) return null;
  return applied.length ? { ...original, rows: rows as LabelDraft['rows'] } : original;
}

// 12/8(자동 번역): 번역·한국어 뜻 요청을 사용자가 버튼으로 누르지 않고 화면이 자동으로 보내므로, "같은 요청을 반복하지 않는" 규칙을 한 곳에서 판단한다(무한 재호출 방지).
// - 같은 지문(작업 키·연결 번호·요청 내용)은 한 번만. 진행 중(pending)·완료(done)·미승인(not_approved)·꺼짐(disabled)·형식 오류(invalid)는 다시 보내지 않는다(설정·승인·문구가 바뀌어 지문이 달라질 때만 새 요청).
// - 일시적 실패(failed)·호출 제한(rate_limited)만 2분 뒤 다음 자동 판단 때 한 번 더 시도할 수 있다(연속 반복 없음).
// - 이 판단은 "보낼지 말지"이며 전송 승인이 아니다: 요청이 나가도 서버가 승인 목록·요청 해시·호출 한도·공용 DB 차단·민감정보 검사를 그대로 적용한다.
export type AutoState = { status: string; at: number };
export const auto_retry_ms = 120000;
export const auto_fingerprint = (kind: 'translate' | 'meaning', work_key: string, epoch: number, payload: string): string => `${kind}|${work_key}|${epoch}|${payload}`;
export function should_auto_request(tried: Map<string, AutoState>, fp: string, now: number): boolean {
  const s = tried.get(fp);
  if (!s) return true;
  return (s.status === 'failed' || s.status === 'rate_limited') && now - s.at >= auto_retry_ms;
}

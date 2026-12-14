// 12/8 박진혁(발견 사항 08·09): 실규격 PDF 출력 실패 안내를 "출력 대상(제품·수출국·포장 + A+B/A/B)"별로 기억하고, 부착 면적 입력 가까이에 보여 준다.
//  - 08: 면적 부족(가로·세로 초과·워터마크 미수용·면적 미입력/형식 오류) 오류를 상태 줄에만 두지 않고 해당 면적 입력 옆에 보인다.
//  - 09: 면적을 바꾸면 그 면적을 근거로 한 이전 오류는 "이전 면적 기준"으로 낮춰 보여 주고(새 조건에서 성공했다고 표시하지 않음 — 다시 출력해 확인해야 함),
//        면적과 무관한 오류(글꼴·글자 높이 가독성·영양정보 없음·출력 준비 오류)는 그대로 둔다. 성공하면 그 대상의 기록만 지운다.
// 순수 함수라 화면(React) 없이 검증한다. 실제 브라우저 측정·PDF 출력 검증이 아니다.
import type { LabelPart } from './label_export';

export type ExactReason = { text: string; area_related: boolean };
type Layout = { w: string; h: string; compact?: boolean };
export type ExactFailure = Layout & { reasons: ExactReason[] };
export type ExactFailures = Record<string, ExactFailure>;

// 부착 면적과 직접 관련된 사유: 면적 입력 없음·형식 오류, 가로·세로 초과, 워터마크가 면적 안에 안 들어감.
export const is_area_reason = (text: string): boolean => /부착 면적|워터마크/.test(text);
export const failure_key = (area_key: string, part: LabelPart): string => `${area_key}|${part}`;
export const to_reasons = (texts: string[]): ExactReason[] => texts.map(text => ({ text, area_related: is_area_reason(text) }));
export function with_failure(store: ExactFailures, area_key: string, part: LabelPart, area: Layout, texts: string[]): ExactFailures {
  return { ...store, [failure_key(area_key, part)]: { w: area.w.trim(), h: area.h.trim(), compact:!!area.compact, reasons: to_reasons(texts) } };
}
export function without_failure(store: ExactFailures, area_key: string, part: LabelPart): ExactFailures {
  const k = failure_key(area_key, part);
  if (!(k in store)) return store;
  const next = { ...store }; delete next[k]; return next;
}
export type FailureView = { errors: string[]; stale: string | null };
// 지금 입력된 면적(current)과 비교해 보여 줄 내용을 정한다. errors = 지금도 유효한 오류, stale = 면적이 바뀌어 더는 현재 조건으로 보증되지 않는 이전 오류 안내.
export function failure_view(store: ExactFailures, area_key: string, part: LabelPart, current: Layout): FailureView {
  const f = store[failure_key(area_key, part)];
  if (!f) return { errors: [], stale: null };
  const layout_changed = !!f.compact !== !!current.compact;
  const same = !layout_changed && f.w === current.w.trim() && f.h === current.h.trim();
  const errors = f.reasons.filter(r => same || !r.area_related).map(r => r.text);
  const changed = !same && f.reasons.some(r => r.area_related);
  if (changed && layout_changed) return { errors, stale:'이전 배치 기준의 부착 면적 오류 · 변경한 배치로 다시 출력해 확인 필요' };
  return { errors, stale: changed ? `이전 부착 면적(${f.w || '미입력'}×${f.h || '미입력'}mm) 기준의 오류 · 지금 면적(${current.w.trim() || '미입력'}×${current.h.trim() || '미입력'}mm) 기준 미확인 · 다시 출력해 확인 필요` : null };
}
// 12/8(발견 사항 47): 문장이 끝나면("…다." 뒤 공백) 줄을 바꿔 입력 패널 너비 안에서 읽기 쉽게 한다. 문구 내용·차단 조건은 바꾸지 않는다. 줄바꿈은 화면에서 white-space: pre-line으로 보인다.
export const part_failure_text = (part_title: string, errors: string[]): string => `실규격 PDF 출력 차단 · ${part_title}: ${errors.join(' ')}`.replace(/다\.\s+/g, '다.\n');

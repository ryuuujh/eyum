// 12/7 박진혁(채주현 피드백 6번): 직접 입력한 주의 문구(precaution)의 자동 번역 상태 관리(화면 쪽 순수 함수).
// 구조: 입력창에는 사용자가 쓴 "원문"을 유지하고, 미리보기에는 검증된 번역문을 보인다. 줄 하나에 둘을 함께 보존한다.
//   - 번역 전: row.text = 사용자가 쓴 원문, row.ai 없음  → 번역 필요(미번역 원문, 정상 번역처럼 보이지 않게 표시)
//   - 번역 후: row.text = 검증된 번역문, row.ai = { source_text: 원문, back_ko: 한국어 역번역, ... }
//   - 미리보기 팝업에서 현지어 문구를 직접 확정한 줄: source_fill.translate=false (다시 번역하지 않음)
// 번역이 실패·미승인·미검증(검증 충돌)이면 문구를 바꾸지 않는다(원문 삭제 없음). 오래된 응답은 원문이 달라져 있으면 적용하지 않는다.
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { edit_draft } from './label_generator.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { clearly_english } from './ai_checks.ts';
import type { DraftRow, LabelDraft } from './label_generator';
import type { AiTextResult } from './ai_translation';

export const note_row_key = 'precaution';
// 서버(build_note_request)와 같은 규칙으로 원문을 맞춘다(NFC·줄바꿈·앞뒤 공백).
const norm = (text: string): string => text.normalize('NFC').replace(/\r\n?/g, '\n').trim();
// 검증을 통과한 번역이 붙어 있는 줄인가.
export const note_translated = (row: DraftRow | undefined): boolean => Boolean(row?.ai && !row.ai.uncertain);
// 번역이 필요한 줄: 사용자가 직접 쓴 문구가 있고, 번역이 붙어 있지 않고, 미리보기 팝업에서 현지어로 확정한 줄이 아닐 때.
// 한글이 없다는 이유만으로 대상 언어라고 판단하지 않는다 — 번역 요청에서 AI가 대상 언어 여부를 알려 주고 번역문이 같으면 그대로 쓴다.
export function note_needs_translation(row: DraftRow | undefined): boolean {
  return Boolean(row && row.key === note_row_key && row.status === 'edited' && row.text.trim() && row.source_fill?.translate !== false && !note_translated(row));
}
// 입력창에 보여 줄 글: 번역이 붙어 있으면 원문, 아니면 줄 문구 그대로.
export const note_source_text = (row: DraftRow | undefined): string => row?.ai?.source_text ?? row?.text ?? '';
// 미리보기 팝업에서 현지어 문구를 직접 고쳐 확정한다(번역 대상이 아님).
export function edit_note_final(draft: LabelDraft, text: string): LabelDraft {
  const next = edit_draft(draft, note_row_key, text);
  if (next === draft) return draft;
  return { ...next, rows: next.rows.map(r => r.key === note_row_key && r.text.trim() ? { ...r, source_fill: { field: 'manual.precaution', language: 'en' as const, translate: false } } : r) };
}
// 12/8(발견 사항 05): 입력창에 직접 입력한 주의 문구. SG(영어 라벨) 라벨에서 문구가 명확한 영어이면 번역할 필요가 없으므로(AI 요청·번역 필요 표시·미번역 원문 표시 없음) 영어 원문을 그대로 쓴다.
// 영어라고 해서 문구의 안전성·법령 적합성을 확인한 것은 아니다(직접 입력 줄로 남고 확인 필요 안내가 붙는다). 명확하지 않으면(한글·혼합·다른 언어·짧은 문구) 기존처럼 번역 필요로 둔다. FR 라벨은 영어여도 프랑스어 번역이 필요하다.
export function edit_note_typed(draft: LabelDraft, text: string): LabelDraft {
  const next = edit_draft(draft, note_row_key, text);
  if (next === draft || draft.country !== 'sg' || !clearly_english(text)) return next;
  return { ...next, rows: next.rows.map(r => r.key === note_row_key && r.text.trim() ? { ...r, source_fill: { field: 'manual.precaution', language: 'en' as const, translate: false },
    reason: `${r.reason} · 영어 원문 그대로 사용(번역 불필요로 판단 · 문구·법령 적합성은 확인 필요)` } : r) };
}
// 검증을 통과한 번역을 줄에 붙인다. 줄의 원문이 요청한 원문과 다르거나(원문이 바뀜·이미 번역됨·직접 확정함) 검증 충돌·불확실이면 그대로 돌려준다.
export function apply_note_translation(draft: LabelDraft, res: AiTextResult | undefined, model: string): LabelDraft {
  const row = draft.rows.find(r => r.key === note_row_key);
  if (!res || !note_needs_translation(row) || norm(row!.text) !== norm(res.source)) return draft;
  if (res.conflict || res.uncertain || !res.text.trim()) return draft;
  return { ...draft, rows: draft.rows.map(r => r.key === note_row_key ? { ...r, text: res.text, meaning: res.source_lang === 'ko' ? res.source : null, status: 'edited' as const,
    reason: 'AI 번역(직접 입력한 주의 문구) · 한국어 역번역 확인 필요 · 법령 적합성 미확인', source_fill: undefined,
    ai: { source_text: res.source, source_lang: res.source_lang, back_ko: res.back_ko, model, uncertain: false, note: res.note, checks: 2 } } : r) };
}
// 번역이 안 된 채 라벨에 남은 주의 문구인가(직접 입력한 원문 또는 제품 관리 원문이 번역 대기 중). 미리보기 보류 색·PDF 표시에 쓴다. 번역문·직접 확정한 문구는 아니다.
export function note_untranslated(row: DraftRow | undefined): boolean {
  return Boolean(row && row.key === note_row_key && row.text.trim() && (note_needs_translation(row) || (row.status === 'pending' && row.source_fill?.translate === true && (!row.ai || row.ai.uncertain))));
}
// 응답·캐시를 초안 목록에 붙인다. 그 키의 초안이 이미 있을 때만 붙이고(없으면 건드리지 않음) 줄 원문이 요청 원문과 같을 때만 바뀐다.
// "새 값으로 다시 채우기"·초기화로 지워진 초안, 다른 제품·국가·포장의 초안, 원문이 바뀐 줄을 늦게 온 응답이 다시 만들거나 덮어쓰지 않게 한다.
export function apply_note_to_drafts(previous: Record<string, LabelDraft>, key: string, res: AiTextResult | undefined, model: string): Record<string, LabelDraft> {
  const current = previous[key];
  if (!current) return previous;
  const next = apply_note_translation(current, res, model);
  return next === current ? previous : { ...previous, [key]: next };
}
export const note_entry_key = (product_code: string, country: string, source: string): string => `${product_code}|${country}|note|${source}`;

// 화면이 기억하는 번역 상태(제품·수출국·원문 키). asked = 요청한 요청 JSON, got = 서버가 실제로 번역한 요청 JSON. 둘이 같을 때만 적용한다.
export type NoteEntry = { status: string; message?: string; text?: AiTextResult; model?: string; asked: string; got: string | null; at?: number };
// 일시적 실패(실패·응답 형식 오류·호출 제한)는 일정 시간 뒤 같은 원문을 다시 번역할 수 있다. 자동으로 반복 호출하지 않고, 사용자가 입력창을 다시 벗어날 때만 시도한다.
// 서버도 실패를 2분 기억하고 호출량 제한이 있어 기존 호출 제한은 그대로다. 꺼짐·미승인·민감정보·길이 초과는 설정이나 원문을 바꿔야 하므로 다시 시도하지 않는다.
export const note_retry_ms: Record<string, number> = { failed: 120000, invalid: 120000, rate_limited: 60000 };
export function note_can_retry(entry: NoteEntry | undefined, now: number): boolean {
  return Boolean(entry && entry.at !== undefined && Object.hasOwn(note_retry_ms, entry.status) && now - entry.at >= note_retry_ms[entry.status]);
}
// 라벨 검토 결과·상태 줄에 쓸 사유 문장. 번역이 붙어 있거나 원문이 비었거나 번역이 필요 없으면 null.
export function note_issue_text(row: DraftRow | undefined, entry: NoteEntry | undefined): string | null {
  if (!note_needs_translation(row)) return null;
  if (!entry) return '입력창을 벗어나면 번역해요';
  if (entry.status === 'pending') return '번역 중';
  if (entry.status === 'ok') {
    if (!entry.text) return 'AI 응답에 번역이 없어 적용하지 않음';
    if (entry.text.conflict || entry.text.uncertain) return `AI 번역이 검증을 통과하지 못해 적용하지 않음 · ${entry.text.note || '확인 필요'}`;
    return '번역 결과가 현재 원문과 달라 적용하지 않음';
  }
  if (entry.status === 'disabled' || entry.status === 'empty') return 'AI 번역이 꺼져 있어 적용하지 않음';
  const retry = Object.hasOwn(note_retry_ms, entry.status) ? ` · 잠시 뒤 입력창을 다시 벗어나면 다시 시도해요(약 ${Math.round(note_retry_ms[entry.status] / 60000)}분)` : '';
  return `AI 번역 미적용 · ${entry.message ?? '실패'}${retry}`;
}
// 12/8(번역 1차 개선 · 05번): 12/8 수정 이전에 저장된 SG 직접 입력 주의 문구(영어)는 영어 판별 결과가 저장되지 않아 복원하면 "번역 필요"로 남는다.
// 저장본을 열 때 메모리에서만 다시 판별한다: SG·직접 입력(edited)·AI 정보 없음·번역 여부 표시(source_fill) 없음·명확한 영어일 때만 번역 불필요로 표시하고, 한국어·혼합·FR·짧은 문구는 그대로 둔다.
// 저장본은 자동으로 덮어쓰지 않는다(사용자가 저장해야 반영). 영어 판별은 한국어 뜻·법령 적합성 검증 완료가 아니다.
export function reclassify_saved_note(draft: LabelDraft): LabelDraft {
  if (draft.country !== 'sg') return draft;
  const row = draft.rows.find(r => r.key === note_row_key);
  if (!row || row.status !== 'edited' || !row.text.trim() || row.ai || row.source_fill !== undefined || !clearly_english(row.text)) return draft;
  return { ...draft, rows: draft.rows.map(r => r.key === note_row_key ? { ...r, source_fill: { field: 'manual.precaution', language: 'en' as const, translate: false },
    reason: `${r.reason} · 영어 원문 그대로 사용(저장본을 열 때 번역 불필요로 다시 판단 · 문구·한국어 뜻·법령 적합성은 확인 필요)` } : r) };
}

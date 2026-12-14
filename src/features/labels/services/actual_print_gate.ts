// 12/10 실제 부착용 PDF(워터마크 없음) 출력 허용 판정. 순수 함수이며 기본값은 모두 "차단"이다.
// 허용 조건(모두 충족): ⓪ 로그인(2026-12-10 담당자 결정, 역할 구분 없음)
//  (① 법령 확인 기록은 2026-12-11 담당자 요청으로 조건에서 뺐다. law_confirm.ts 서비스는 남김.)
//  ② 필수 정보·번역 완료 ③ 확인된 부착 치수·실규격 측정 통과 ④ 글자 크기 법정 기준(FR) 충족 ⑤ 분리 출력(A 또는 B)이면 전체 필수 표시사항 충족 확인 ⑥ 확인 담당자 ⑦ 담당자 법령 확인 명시.
// 이 판정은 법령 적합성을 보증하지 않는다. 검토용 PDF는 이 판정과 무관하게 항상 DRAFT 워터마크를 유지한다.

// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (review_display.ts와 같은 방식)
import { optional_row_keys } from './review_display.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { expiry_review, type PrintedExpiry } from './production_safety.ts';

// 글자 크기: FR은 EU 1169/2011 제13조(일반 x-height 1.2 mm, 최대 면 80 cm² 미만으로 "확인된" 소형 포장은 0.9 mm). 최대 면 면적이 확인되지 않으면 일반 기준을 쓴다.
// SG는 2026-01-30부터 일반 법정 최소 글자 높이가 없고(SFA 가이드: 명확한 가독성), 1.5 mm·0.9 mm는 자체 가독성 목표다 → 법정 판정에 쓰지 않는다.
export const fr_x_height_mm = { general: 1.2, small: 0.9, small_surface_cm2: 80 } as const;
export const sg_internal_x_height_mm = 1.5;
export type FontCheck = { applies: boolean; required_mm: number | null; ok: boolean; reason: string | null; note: string | null };
export function legal_font_check(country: 'fr' | 'sg', min_x_height_mm: number | null, largest_surface_cm2: number | null): FontCheck {
  if (country === 'sg') {
    const below = min_x_height_mm !== null && min_x_height_mm < sg_internal_x_height_mm;
    return { applies: false, required_mm: null, ok: true, reason: null, note: below ? `자체 가독성 목표 ${sg_internal_x_height_mm} mm 미달(법정 기준 아님)` : null };
  }
  const small = typeof largest_surface_cm2 === 'number' && Number.isFinite(largest_surface_cm2) && largest_surface_cm2 > 0 && largest_surface_cm2 < fr_x_height_mm.small_surface_cm2;
  const required = small ? fr_x_height_mm.small : fr_x_height_mm.general;
  if (min_x_height_mm === null || !Number.isFinite(min_x_height_mm) || min_x_height_mm <= 0) return { applies: true, required_mm: required, ok: false, reason: '글자 높이(x-height) 측정값 없음', note: null };
  return min_x_height_mm + 1e-9 >= required
    ? { applies: true, required_mm: required, ok: true, reason: null, note: null }
    : { applies: true, required_mm: required, ok: false, reason: `글자 높이(x-height) ${min_x_height_mm.toFixed(2)}mm가 법정 기준 ${required}mm 미만(EU 1169/2011 제13조${small ? ' · 최대 면 80cm² 미만 확인' : ''})`, note: null };
}

export type SplitConfirmation = { same_pack: boolean; covers_all_mandatory: boolean; name_and_quantity_same_view: boolean };
export type ActualPrintInput = {
  country: 'fr' | 'sg';
  expiry?: PrintedExpiry;
  signed_in: boolean;                    // 2026-12-10(최유진, 담당자 결정): 실제 부착용 출력은 로그인한 사용자만. 역할 구분은 없다(로그인만 하면 출력).
  content_blockers: string[];            // 필수 정보·번역·영양 미확인 사유(print_blockers의 법적 승인 문구 제외)
  dimensions_confirmed: boolean;
  fit_ok: boolean | null;                // 실규격 측정(check_exact_fit) 통과 여부, 미측정 null
  min_x_height_mm: number | null;        // 실규격 측정에서 얻은 가장 작은 글자의 x-height
  largest_surface_cm2: number | null;    // 확인된 포장 최대 면 면적(미확인 null)
  part: 'all' | 'info' | 'nutrition';    // 출력 단위(A+B 합본·A·B)
  split: SplitConfirmation | null;       // 분리 출력일 때 담당자 확인
  reviewer: string | null;
  legal_check_confirmed: boolean;
};
export type ActualPrintGate = { allowed: boolean; blockers: string[]; notes: string[] };

// 2026-12-10(최유진, 3단계): 시트가 "확인 필요" 자리표시([À vérifier]·[Confirmation required])로 그리는 빈 줄·빈 영양 수치의 항목명.
// label_sheet와 같은 규칙(선택 문구·후보 상태의 빈 알레르기 줄은 시트에서 숨김, 영양 줄은 표가 있으면 표의 빈 칸)을 쓴다. 최종 저장 차단 사유에 없는 빈 줄(제조원·수출자·조건부 항목 등)도 실제 부착용에서는 막는다.
// 인쇄 직전에는 출력 복사본의 표식(label_exact_pdf.pending_places)으로 한 번 더 막는다.
export function placeholder_rows(rows: { key: string; text: string; status?: string; label_ko: string }[] | undefined, nutrition: { rows: { ko: string; value: string | null }[] } | null | undefined, country?: 'fr' | 'sg'): string[] {
  const out: string[] = [];
  // 2026-12-13(담당자 결정): FR은 원재료 줄이 있으면 빈 알레르기 줄을 시트에 자리표시로 그리지 않는다(label_sheet allergen_tail과 같은 규칙). SG는 예전처럼 별도 줄.
  const has_ingredients = country === 'fr' && (rows ?? []).some(r => r.key === 'ingredients');
  for (const r of rows ?? []) {
    if (r.text.trim() || optional_row_keys.includes(r.key) || (r.key === 'allergens' && (r.status === 'candidate' || has_ingredients))) continue;
    if (r.key === 'nutrition' && nutrition) { const empty = nutrition.rows.filter(n => n.value == null).map(n => n.ko); if (empty.length) out.push(`${r.label_ko}(${empty.join('·')})`); continue; }
    out.push(r.label_ko);
  }
  return out;
}
// 2026-12-13(PR #59 리뷰 ①): 출력 확인 체크(문구 대조·분리 부착)는 체크한 순간의 라벨 내용에 대한 확인이다.
//  체크한 뒤 LOT·수입자명 등 라벨에 찍히는 내용이 바뀌면 그 체크를 쓰지 않는다(다시 확인해야 출력) — 예전에는 체크가 남아 바뀐 내용이 그대로 출력됐다.
//  print_content_key = 라벨 시트에 찍히는 내용(나라·포장·출력 단위·줄 문구·영양표)의 지문. 부착 면적은 내용이 아니라 넣지 않는다(실규격은 출력 때 다시 잰다).
export type ActualChecks = { content: boolean; same_pack: boolean; covers_all: boolean; same_view: boolean };
export const empty_actual_checks = (): ActualChecks => ({ content: false, same_pack: false, covers_all: false, same_view: false });
export function print_content_key(input: { country: string | null | undefined; pack: string; part: string; rows: { key: string; text: string }[] | undefined; nutrition: unknown; mark_mm?: number }): string {
  return JSON.stringify([input.country ?? '', input.pack, input.part, (input.rows ?? []).map(r => [r.key, r.text]), input.nutrition ?? null, input.mark_mm ?? 0]);
}
// checked_key = 마지막으로 체크를 바꾼 순간의 지문. 지금 지문과 다르면 모든 체크를 푼 것으로 본다.
export function actual_checks_for(checks: ActualChecks, checked_key: string | null, current_key: string): ActualChecks {
  return checked_key === current_key ? checks : empty_actual_checks();
}
// 내용이 바뀌어 풀린 체크가 있는지(화면 안내용).
export function actual_checks_reset(checks: ActualChecks, checked_key: string | null, current_key: string): boolean {
  return checked_key !== null && checked_key !== current_key && (checks.content || checks.same_pack || checks.covers_all || checks.same_view);
}
// 2026-12-10(최유진, 3단계): 화면(label_workspace)에서 실제로 부른다. content_blockers는 최종 저장 차단 사유와 같다.
// 측정 전 미리보기(출력 창에서 막힘 사유를 먼저 보여 줌)는 actual_print_preview로 본다 — 측정·담당자 확인 항목은 출력 시점에 다시 판정한다.
export function actual_print_preview(input: Omit<ActualPrintInput, 'fit_ok' | 'min_x_height_mm' | 'reviewer' | 'legal_check_confirmed' | 'split'>): string[] {
  const g = actual_print_gate({ ...input, fit_ok: true, min_x_height_mm: Number.MAX_VALUE, reviewer: 'preview', legal_check_confirmed: true, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: true } });
  return g.blockers;
}
export function actual_print_gate(input: ActualPrintInput, today?: string): ActualPrintGate {
  const blockers: string[] = [], notes: string[] = [];
  if (input.signed_in !== true) blockers.push('로그인 필요(PDF 출력은 로그인한 사용자만)');
  blockers.push(...input.content_blockers);
  // 팝업을 연 채 날짜가 바뀌었어도 실측 후 최종 판정에서 다시 비교한다.
  const expiry=expiry_review(input.country,input.expiry,today);
  if (expiry) {
    if (expiry.hold) {
      if (!blockers.some(reason=>reason.includes(expiry.message))) blockers.push(expiry.message);
    } else notes.push(expiry.message);
  }
  if (!input.dimensions_confirmed) blockers.push('확인된 라벨 부착 치수 필요');
  if (input.fit_ok !== true) blockers.push(input.fit_ok === false ? '실규격 측정 미통과' : '실규격 측정 미실시');
  const font = legal_font_check(input.country, input.min_x_height_mm, input.largest_surface_cm2);
  if (!font.ok && font.reason) blockers.push(font.reason);
  if (font.note) notes.push(font.note);
  if (input.part !== 'all') {
    const s = input.split;
    if (!s || !s.same_pack || !s.covers_all_mandatory) blockers.push('분리 부착: 기존 포장을 포함한 전체 필수 표시사항 충족 확인 필요');
    if (input.country === 'fr' && (!s || !s.name_and_quantity_same_view)) blockers.push('분리 부착: 식품명·순내용량 동일 시야 확인 필요(EU 1169/2011 제13조 제5항)');   // 2026-12-10 원문 확인: 제9조 제1항 (a)·(e)·(k)는 같은 시야
  }
  if (!input.reviewer?.trim()) blockers.push('확인 담당자 기록 없음');
  if (!input.legal_check_confirmed) blockers.push('담당자 법령 확인 미완료');
  return { allowed: blockers.length === 0, blockers, notes };
}

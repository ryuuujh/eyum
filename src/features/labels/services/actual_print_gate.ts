// 12/10 실제 부착용 PDF(워터마크 없음) 출력 허용 판정. 순수 함수이며 기본값은 모두 "차단"이다.
// 허용 조건(모두 충족): ① 국가별 법령 확인이 fresh(최근 조회 성공 + 후보 확인·생성 규칙 반영 완료 + 승인된 법령 버전·규칙 버전 일치)
//  ② 필수 정보·번역 완료 ③ 확인된 부착 치수·실규격 측정 통과 ④ 글자 크기 법정 기준(FR) 충족 ⑤ 분리 출력(A 또는 B)이면 전체 필수 표시사항 충족 확인 ⑥ 확인 담당자 ⑦ 담당자 법령 확인 명시.
// 이 판정은 법령 적합성을 보증하지 않는다. 검토용 PDF는 이 판정과 무관하게 항상 DRAFT 워터마크를 유지한다.

// 법령 확인 상태(law_monitor.law_status 결과의 필요한 부분만 받는다).
export type LawStatusLike = { fresh: boolean; blockers: string[] };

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
  law: LawStatusLike | null;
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

export function actual_print_gate(input: ActualPrintInput): ActualPrintGate {
  const blockers: string[] = [], notes: string[] = [];
  if (!input.law) blockers.push('법령 확인 기록 없음');
  else if (!input.law.fresh) blockers.push(...input.law.blockers.map(b => `법령: ${b}`));
  blockers.push(...input.content_blockers);
  if (!input.dimensions_confirmed) blockers.push('확인된 라벨 부착 치수 필요');
  if (input.fit_ok !== true) blockers.push(input.fit_ok === false ? '실규격 측정 미통과' : '실규격 측정 미실시');
  const font = legal_font_check(input.country, input.min_x_height_mm, input.largest_surface_cm2);
  if (!font.ok && font.reason) blockers.push(font.reason);
  if (font.note) notes.push(font.note);
  if (input.part !== 'all') {
    const s = input.split;
    if (!s || !s.same_pack || !s.covers_all_mandatory) blockers.push('분리 부착: 기존 포장을 포함한 전체 필수 표시사항 충족 확인 필요');
    if (input.country === 'fr' && (!s || !s.name_and_quantity_same_view)) blockers.push('분리 부착: 식품명·순내용량 동일 시야 확인 필요(EU 1169/2011 제13조 제5항 · 원문 대조 전)');
  }
  if (!input.reviewer?.trim()) blockers.push('확인 담당자 기록 없음');
  if (!input.legal_check_confirmed) blockers.push('담당자 법령 확인 미완료');
  return { allowed: blockers.length === 0, blockers, notes };
}

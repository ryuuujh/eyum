// 12/8 박진혁(번역·한국어 뜻 1차 개선): 라벨 미리보기의 한국어 뜻 표시와 "미번역" 판정을 화면(React)과 분리한 순수 함수.
// 화면(label_sheet.tsx)·실규격 PDF(label_export.ts 표식)·최종 저장 검사가 같은 판정을 쓰게 한다.
// 원칙: 실제로 있는 한국어(등록값·한국어 원문·검증을 통과해 줄에 붙은 AI 역번역)만 보여 주고 없으면 임의로 만들지 않는다.
//  - 직접 편집(edit_draft)은 줄의 한국어 뜻과 AI 정보를 지우므로, 줄에 AI 정보가 남아 있다면 현재 표시 문구에 대응하는 값이다(직접 입력 문구를 AI가 번역해 붙인 경우). 과거 역번역이 편집 뒤 문구에 재사용되지 않는다.
//  - AI 역번역은 AI가 만든 값이라 법령·의미 검증 완료가 아니다(보조 확인용).
//  - 2026-12-13: AI 번역 줄의 back_ko(번역과 같은 호출, 원문을 보며 씀)는 원문을 베끼는 경우가 많아 한국어 뜻으로 보여 주지 않는다.
//    번역문만 보낸 별도 호출의 직역(back)을 보여 주고, 아직 없으면 한국어 원문임을 밝혀 보여 준다.
import type { DraftRow } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { note_untranslated } from './precaution_note.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { language_guess } from './ai_checks.ts';

export const has_hangul = (text: string): boolean => /[가-힣ㄱ-ㆎ]/.test(text);
// 번역하지 않고 입력·등록한 그대로 보존하는 식별 정보(상호·주소·LOT·날짜). 의미를 풀어 쓰지 않는다.
export const identity_row_keys = ['production_date', 'expiry_date', 'lot', 'exporter', 'importer', 'operator'];
// 수치·단위 줄(제품 관리 검증값 그대로).
export const number_row_keys = ['net_weight', 'count', 'unit_quantity', 'gross'];
// 라벨에 한국어가 남으면 안 되는 번역 대상 줄(제조원·사업자 이름은 제외).
export const translatable_row_keys = ['product_name', 'ingredients', 'allergens', 'storage', 'instructions', 'precaution', 'origin'];

// 현재 문구에 정확히 대응하는 AI 한국어 역번역(back)이 있는가 / 원재료 조각별 뜻이 현재 줄 문구에 대응하는가.
export const back_ok = (row: DraftRow): boolean => Boolean(row.back && row.back.for_text === row.text && row.back.ko.trim());
export function row_parts(row: DraftRow): { start: number; end: number; ko: string }[] | null {
  const parts = row.parts;
  if (!parts?.length || row.parts_for !== row.text) return null;
  let at = 0;
  for (const p of parts) { if (!(p.start >= at && p.end > p.start && p.end <= row.text.length && p.ko.trim())) return null; at = p.end; }
  return parts;
}
// 번역이 필요한데 되지 않은 줄(원문이 라벨 문구 자리에 그대로 있음 · 목표 언어가 아님). 미리보기 보류 표시·인쇄·PDF의 "[번역 필요 · 미번역 원문]" 표식·엑셀 상태·최종 저장 차단이 모두 이 판정을 쓴다.
// country를 주면 번역 대상 줄(제품명·보관·조리·주의 문구)에서 목표 언어가 아닌 문구(FR 라벨의 영어, SG 라벨의 프랑스어)도 미번역으로 본다(직접 수정 줄 포함). 언어 판별은 키워드 방식의 추정이다.
const wrong_language_keys = ['product_name', 'storage', 'instructions', 'precaution'];
export function row_untranslated(row: DraftRow, country?: 'fr' | 'sg'): boolean {
  if (!row.text.trim()) return false;
  if (note_untranslated(row)) return true;
  if (row.status === 'pending' && row.source_fill?.translate === true && (!row.ai || row.ai.uncertain)) return true;
  if (translatable_row_keys.includes(row.key) && has_hangul(row.text)) return true;                  // AI 결과·저장본에 한국어가 남은 줄(검증을 통과한 번역이어도 한국어 잔존은 미번역)
  if (row.ai && !row.ai.uncertain) return false;                                                    // 검증을 통과해 붙은 번역
  if (country && wrong_language_keys.includes(row.key)) { const g = language_guess(row.text); return (country === 'fr' && g === 'en') || (country === 'sg' && g === 'fr'); }
  return false;
}

// 줄 본문(현지어 문구) 위에 마우스를 올렸을 때 보여 줄 한국어 뜻. 기본은 자연스러운 한국어 뜻 한 줄이고, 확인이 필요한 경우에만 짧게 덧붙인다(내부 처리 설명은 보이지 않음).
// 실제 뜻이 없으면 만들어 내지 않고 "확보 실패 · 검토 필요"로 둔다. 한국어 뜻은 저장돼 있는 값을 읽을 뿐이며 마우스 오버로 AI를 부르지 않는다.
const no_meaning = '한국어 뜻 확보 실패 · 검토 필요';
export function row_tip(row: DraftRow): string {
  if (identity_row_keys.includes(row.key)) return '식별 정보(상호·주소·LOT·날짜): 번역 없이 입력값 그대로 표시';
  if (number_row_keys.includes(row.key)) return '수치·단위: 제품 관리 값 그대로 표시';
  if (back_ok(row)) {
    const extra = [row.ai?.uncertain ? '번역 확인 필요' : '', row.back!.uncertain ? `재번역 확인 필요${row.back!.note ? ` · ${row.back!.note}` : ''}` : ''].filter(Boolean).join(' · ');
    return extra ? `${row.back!.ko}
(${extra})` : row.back!.ko;
  }
  if (row.ai) {
    const src = row.ai.source_text?.trim();
    if (!src) return no_meaning;
    return `${src}
(${row.ai.source_lang === 'ko' ? '한국어' : '영문'} 원문 · 번역문의 독립 재번역 없음${row.ai.uncertain ? ' · 번역 확인 필요' : ''})`;
  }
  if (row.status === 'edited') return has_hangul(row.text) ? `${row.text}
(한국어 문구 · 현지어 문구로 바꿔야 해요)` : no_meaning;
  if (row.meaning?.trim()) {
    if (row.source_fill?.language === 'ko' && row.status === 'pending' && row.meaning === row.text) return `${row.meaning}
(번역 전 한국어 원문)`;
    return `${row.meaning}
(제품 관리 등록값)`;   // 표시 문구와 같은 뜻인지 AI로 확인된 것은 아니다 — 확인되면 위의 역번역이 우선한다
  }
  return no_meaning;
}
// 항목명(Ingredients: 등)의 한국어 뜻 = 초안 줄의 한국어 항목명. 합쳐 보이는 줄은 이름을 함께 보여 준다.
export const heading_tip = (...labels: string[]): string => labels.filter(Boolean).join(' / ');
// 영양성분표 제목·영양성분명. 값(수치)에는 뜻을 붙이지 않는다.
// 2026-12-13: 항목명 툴팁은 번역만 — 검토 상태는 제목 옆 "검토용" 표시(display_ready가 아닐 때만)가 따로 맡는다.
export const nutrition_title_tip = '영양성분표';
export const nutrition_name_tip = (ko: string): string => ko;
// 검토 PDF·엑셀용 평문 한국어 뜻(툴팁과 같은 규칙: AI 역번역이 있으면 그것).
export function row_meaning_plain(row: DraftRow): string | null {
  if (back_ok(row)) return row.back!.ko;
  if (row.ai) return row.ai.source_text?.trim() ? `${row.ai.source_text} (${row.ai.source_lang === 'ko' ? '한국어' : '영문'} 원문 · 번역문의 독립 재번역 없음)` : null;
  if (row.status === 'edited' && !row.ai) return null;
  if (!row.meaning?.trim()) return null;
  // 등록 한국어가 지금 표시 문구와 같은 뜻인지는 확인되지 않았다(한국어 원문이 줄 문구 자체인 경우만 그대로).
  return row.meaning === row.text ? row.meaning : `${row.meaning} (등록 한국어 · 표시 문구와 같은 뜻인지는 확인되지 않음)`;
}

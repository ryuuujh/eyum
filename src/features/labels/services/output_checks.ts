// 2026-12-10 최유진(라벨 정확도 2단계): 출력 전 사람이 확인해야 하는 항목.
// 시스템이 자료로 판정할 수 없는 법정 조건을 추측하지 않고, 담당자가 실물·제품 자료를 보고 체크해야 최종 저장이 열린다.
// 체크 값은 생산분 입력(ProductionInput.output_checks)에 포장별로 저장된다(포장마다 실물이 달라 다른 포장으로 이어받지 않음).
// 근거는 2026-12-10에 공식 원문과 대조했다: EUR-Lex 1169/2011 통합본(2025-04-01), 싱가포르 식품규정(SSO 2026-12-10 현행본), 프랑스 환경법 L541-9-3.
import type { LabelCountry, LabelPack } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { conditional_row_keys } from './review_display.ts';

export type OutputCheckId = 'fr_triman' | 'compound_ingredients' | 'sg_nip_not_required' | 'sg_date_mark' | 'fr_small_pack' | 'na_instructions' | 'na_storage'
  | 'food_name' | 'fr_date_ddm' | 'fr_date_dlc' | 'fr_quid' | 'fr_quick_frozen' | 'sticker_no_cover' | 'additive_statements' | 'sg_added_water';
// group = 같은 묶음 안에서 하나만 고르는 항목(라디오). 필수 묶음은 하나를 골라야 통과한다.
export type OutputCheck = { id: OutputCheckId; title: string; label: string; basis: string; required: boolean; group?: string };
// empty_conditional = 지금 비어 있는 조건부 항목 키(conditional_row_keys 중 문구가 없는 줄). 이 줄만 "해당 없음" 확인을 보인다.
// frozen = 제품 관리 보관 조건이 냉동(FR 급속냉동 표시 확인을 보인다).
export type OutputCheckContext = { sg_nutrition_held: boolean; empty_conditional?: string[]; frozen?: boolean };
type CheckState = Partial<Record<OutputCheckId, boolean>> | undefined;

// 2026-12-10(최유진, 4단계 후속): 조건부 항목 "해당 없음". 2026-12-10 원문 대조:
// - EU 1169/2011 제9조 제1항 (g)(특별한 보관 조건·사용 조건)·(j)(사용 방법이 없으면 적절히 사용하기 어려운 경우의 사용 방법), 제25·27조
// - 싱가포르 식품규정 5(4)(fa)(잘못 사용·취급하면 안전하지 않거나 부적합해지는 경우의 사용·취급 방법, S 92/2025, 2026-01-30부터)
// 조건이 맞는지는 자료로 판정할 수 없어 담당자가 확인한다. 체크 전에는 빈 줄이 "확인 필요" 자리표시로 남아 실제 부착용 출력이 막힌다.
// 문구를 입력하면 체크와 관계없이 줄이 다시 라벨에 나온다(빈 줄만 뺀다).
const na_checks = (country: LabelCountry, pack: LabelPack): { key: string; check: OutputCheck }[] => [
  { key: 'instructions', check: { id: 'na_instructions', title: '조리·사용 방법 표시 해당 없음', required: false,
    label: country === 'fr'
      ? '조리·사용 방법이 없어도 이 식품을 적절히 사용할 수 있음 → 비어 있는 조리 방법 줄을 라벨에서 뺌'
      : '잘못 조리·사용·취급해도 식품이 안전하지 않거나 부적합해지지 않음 → 비어 있는 조리 방법 줄을 라벨에서 뺌',
    basis: country === 'fr' ? 'EU 1169/2011 제9조 제1항 (j) · 제27조' : '싱가포르 식품규정 5(4)(fa)' } },
  ...(pack === 'outer' ? [{ key: 'storage', check: { id: 'na_storage' as const, title: '외박스 보관 방법 표시 해당 없음', required: false,
    label: country === 'fr'
      ? '이 외박스 라벨에 특별한 보관 조건 표시가 필요 없음 → 비어 있는 보관 방법 줄을 라벨에서 뺌(냉동·냉장 등 특별한 보관 조건이 있으면 체크하지 말고 입력)'
      : '보관·취급을 잘못해도 식품이 안전하지 않거나 부적합해지지 않고, 기한이 특정 보관 조건을 지켜야만 유효한 식품도 아님 → 비어 있는 보관 방법 줄을 라벨에서 뺌(냉동·냉장 등 보관 조건이 있거나 기한이 보관 조건에 달려 있으면 체크하지 말고 입력)',
    basis: country === 'fr' ? 'EU 1169/2011 제9조 제1항 (g) · 제25조' : '싱가포르 식품규정 5(4)(fa) · 10(3) · 10A(c)' } }] : []),
];
// 비어 있고 "해당 없음"을 체크한 조건부 항목 키 → 라벨·출력에서 줄을 뺀다(label_workspace의 hidden_rows).
export function omitted_conditional_keys(country: LabelCountry, pack: LabelPack, rows: { key: string; text: string }[] | undefined, state: CheckState): string[] {
  const keys = conditional_row_keys(pack) as string[];
  return na_checks(country, pack).filter(n => keys.includes(n.key) && state?.[n.check.id] === true && (rows ?? []).some(r => r.key === n.key && !r.text.trim())).map(n => n.key);
}

export function output_checks(country: LabelCountry, pack: LabelPack, ctx: OutputCheckContext): OutputCheck[] {
  const out: OutputCheck[] = [];
  if (country === 'fr' && pack === 'unit') out.push({ id: 'fr_triman', title: 'Triman 로고·Info-tri 분리배출 안내 포장 표시', required: true,
    label: '포장에 Triman 로고와 분리배출 안내(Info-tri)가 인쇄되어 있음 · 안내 문구는 Citeo 등 포장재 생산자책임 기관 기준(이 라벨에서 만들지 않음)',
    basis: '프랑스 환경법 L541-9-3 · R541-12-17(AGEC) · 가정용 포장 의무' });
  out.push({ id: 'compound_ingredients', title: '복합 원재료의 하위 원재료 표시', required: true,
    label: country === 'fr'
      ? '복합 원재료(고추장·간장 등 2가지 이상으로 만든 원재료)의 하위 원재료가 제품 관리에 등록되어 원재료 줄에 나옴 · 하위 원재료 생략은 (a) EU 법령이 구성을 정한 복합 원재료로 완제품의 2% 미만, (b) 향신료·허브 혼합물로 2% 미만, (c) 원재료 목록이 필요 없는 식품일 때만 가능(첨가물·알레르기는 생략 불가) · 고추장·간장 등은 생략 대상 아님'
      : '복합 원재료(고추장·간장 등 2가지 이상으로 만든 원재료)의 하위 원재료가 제품 관리에 등록되어 원재료 줄에 나옴',
    basis: country === 'fr' ? 'EU 1169/2011 제18조 · 부속서 VII Part E' : '싱가포르 식품규정 5(4)(b)(v), 2026-01-30부터' });
  if (country === 'sg' && ctx.sg_nutrition_held) out.push({ id: 'sg_nip_not_required', title: '영양정보 패널 의무 대상 아님', required: true,
    label: '영양 강조·건강 강조 표시 없음, 식용 유지·특수용도 식품·Nutri-Grade 음료 아님 → 영양정보 패널 의무 대상 아님(체크하면 라벨에서 영양정보 패널을 뺌)',
    basis: '싱가포르 식품규정 8A · 79(2) · 184C · SFA 라벨 가이드 (C)5 · HPB 영양표시 가이드 3' });
  if (country === 'sg') out.push({ id: 'sg_date_mark', title: '기한 표시 대상 여부·글자 높이 3 mm', required: true,
    label: '기한 표시 대상 식품(식품규정 Second Schedule)이면 포장에 기한이 글자 높이 3 mm 이상으로 표시됨 · 대상이 아니면 대상 아님을 확인',
    basis: '싱가포르 식품규정 10(4)' });
  if (country === 'fr') out.push({ id: 'fr_small_pack', title: '가장 큰 면 80 cm² 미만', required: false,
    label: '포장의 가장 큰 면 면적이 80 cm² 미만(체크하면 PDF 글자 높이 하한이 1.2 mm에서 0.9 mm로)',
    basis: 'EU 1169/2011 제13조 제3항' });
  out.push(...reference_checks(country, ctx));
  for (const n of na_checks(country, pack)) if (ctx.empty_conditional?.includes(n.key)) out.push(n.check);
  return out;
}

// 2026-12-10(최유진, 레퍼런스 대조): 담당자가 준 국가별 레퍼런스(실제 프랑스 판매 라벨 3종 — Maggi 컵누들, Tang Frères 수입 면 2종 /
// SFA 라벨 가이드 2025-11 개정판·SFA 안내 페이지·KKH 알레르기 안내)와 원문(EUR-Lex 1169/2011 통합본 제17·22·24조·부속서 III·VI·VIII·X,
// 지침 89/108/EEC 제8조, 규칙 1333/2008 부속서 V, Légifrance 소비법 R412-3~R412-10·R412-18, SSO 식품규정 5(4))을 대조해 빠진 법정 조건을 더했다.
// 자료로 판정할 수 없는 조건이라 담당자가 확인한다. 문구가 필요하면 미리보기에서 직접 넣는다(자동 생성하지 않음).
function reference_checks(country: LabelCountry, ctx: OutputCheckContext): OutputCheck[] {
  const out: OutputCheck[] = [];
  // 제품명: 실제 프랑스 수입 라벨은 상표·고유 이름 옆에 설명형 명칭("Préparation alimentaire à base de blé tendre")을 둔다.
  out.push({ id: 'food_name', title: '제품명 = 식품의 실체를 알 수 있는 명칭', required: true,
    label: country === 'fr'
      ? '제품명 줄이 법정·관용 명칭 또는 설명형 명칭임(예: "Gâteaux de riz à la sauce pimentée") · 상표·브랜드·고유 이름(예: Tteokbokki)만으로는 안 됨 · 냉동·건조 등 상태를 빼면 오해할 수 있으면 명칭에 포함'
      : '제품명 줄이 식품의 실체를 알 수 있는 일반 명칭·설명임(예: "Rice cake in spicy sauce") · 고유 이름·브랜드만 있으면 설명을 함께 적음',
    basis: country === 'fr' ? 'EU 1169/2011 제17조 제1·4항 · 부속서 VI Part A 1' : '싱가포르 식품규정 5(4)(a) · SFA 라벨 가이드 (A)1' });
  if (country === 'fr') {
    // 한국 "소비기한"은 EU "use by"(DLC)와 같은 개념이 아니다. EU는 미생물학적으로 쉽게 상해 곧 위험해지는 식품만 DLC, 나머지는 DDM.
    // 실제 프랑스 라벨 3종 모두 DDM("À consommer de préférence avant …"). 선택 전에는 기한 줄을 만들지 않는다(label_output).
    const basis = 'EU 1169/2011 제24조 제1항 · 부속서 X · 프랑스 소비법 R412-9';
    out.push({ id: 'fr_date_ddm', group: 'fr_date_kind', title: '프랑스 기한 종류(DDM·DLC) 선택', required: true, basis,
      label: 'DDM "À consommer de préférence avant le" — 일반 식품(상온·냉동 등). 한국 소비기한 제품도 대부분 여기에 해당' });
    out.push({ id: 'fr_date_dlc', group: 'fr_date_kind', title: '프랑스 기한 종류(DDM·DLC) 선택', required: true, basis,
      label: 'DLC "À consommer jusqu’au" — 미생물학적으로 쉽게 상해 기한 후 바로 위험해지는 식품(냉장 생식품 등) · 기한 뒤에 지켜야 할 보관 조건을 적고, 기한이 지나면 판매 금지' });
    // QUID: Tang Frères 라벨 "Farine de blé tendre 88,5%"(명칭에 blé tendre), Maggi "Nouilles rissolées 73,3%".
    out.push({ id: 'fr_quid', title: '원재료 함량(%) 표시(QUID)', required: true,
      label: '제품명에 나오거나 그림·문구로 강조한 원재료(예: 명칭의 "riz")의 함량 %가 원재료 줄에 있음(없으면 미리보기에서 직접 추가) · 그런 원재료가 없으면 해당 없음을 확인',
      basis: 'EU 1169/2011 제22조 · 부속서 VIII' });
    if (ctx.frozen) out.push({ id: 'fr_quick_frozen', title: '급속냉동(surgelé) 표시', required: true,
      label: '급속냉동 제품이면 명칭에 "surgelé", 소비자 보관 기간·보관 온도(또는 냉동고 등급), "Ne pas recongeler après décongélation" 문구를 넣음 · 급속냉동이 아니면 그 사실을 확인 · 해동해서 팔면 "décongelé"',
      basis: '지침 89/108/EEC 제8조 · EU 1169/2011 부속서 VI Part A 1·2' });
  }
  // 2026-12-10(최유진, SFA 개정 브리핑 대조): SG는 2026-01-30부터 넣은 물도 원재료 목록에 적는다. 예외는 식품규정 5(4)(b)(iv) (A)~(D)뿐(SSO 현행본 원문 확인).
  // 넣은 물은 제품 관리 원재료 등록에 달려 있어 자료로 판정할 수 없으므로 담당자가 확인한다.
  if (country === 'sg') out.push({ id: 'sg_added_water', title: '넣은 물(added water) 표시', required: true,
    label: '물을 넣은 제품이면 원재료 줄에 물(water)이 무게 순서대로 있음(없으면 제품 관리 원재료에 등록) · 생략은 (A) 물이 소금물·시럽·육수 등의 일부이고 그 원재료를 하위 원재료와 함께 적은 경우, (B) 제조 중 물이 증발한 경우, (C) 물이 완제품의 5% 미만(액체는 부피, 점성 식품은 무게), (D) 건조 원재료를 말릴 때 뺀 만큼만 물로 되살린 경우에만 가능 · 물을 넣지 않았으면 해당 없음을 확인',
    basis: '싱가포르 식품규정 5(4)(b)·(b)(iv), 2026-01-30부터 · SFA 개정 브리핑 자료 · SFA 라벨 가이드 (A)2(d)' });
  out.push({ id: 'additive_statements', title: '첨가물 추가 표시 문구', required: true,
    label: country === 'fr'
      ? '감미료가 있으면 제품명에 "avec édulcorant(s)"(당류도 넣었으면 "avec sucre(s) et édulcorant(s)") · 아스파탐을 E번호로만 적었으면 "Contient de l’aspartame (source de phénylalanine)", 이름으로 적었으면 "Contient une source de phénylalanine" · 폴리올 10% 초과면 "Une consommation excessive peut avoir des effets laxatifs." · 보호 가스 포장이면 "conditionné sous atmosphère protectrice" · 색소 E110·E104·E122·E129·E102·E124가 있으면 "(색소 이름 또는 E번호): peut avoir des effets indésirables sur l’activité et l’attention chez les enfants" · 감초(réglisse)·고카페인·식물 스테롤 등 부속서 III의 다른 항목에 해당하면 그 원문 문구 · 모두 없으면 해당 없음을 확인'
      : '타르트라진은 원재료 줄에 "tartrazine" 또는 "colour (102)"로, 아스파탐은 "Phenylketonurics: Contains phenylalanine", 로열젤리는 제품명 바로 뒤에 "WARNING — THIS PRODUCT MAY NOT BE SUITABLE FOR ASTHMA AND ALLERGY SUFFERERS.", 지정 감미료 음료·과일 통조림은 어린이 섭취 권고 문구를 넣음 · 없으면 해당 없음을 확인',
    basis: country === 'fr' ? 'EU 1169/2011 부속서 III · 규칙 1333/2008 부속서 V' : '싱가포르 식품규정 5(4)(c)·(f) · 151A · SFA 라벨 가이드 (C)3·7' });
  out.push({ id: 'sticker_no_cover', title: '스티커가 기존 표시를 가리지 않음', required: true,
    label: country === 'fr'
      ? '라벨이 단단히 붙고, 원래 포장의 필수 표시(기한·로트 등)를 가리거나 끊지 않음'
      : '스티커가 늘 단단히 붙어 있고, 원래 포장의 기한 표시·다른 필수 표시를 가리지 않음(원래 기한 표시를 가리거나 고치면 위반)',
    basis: country === 'fr' ? 'EU 1169/2011 제13조 제1항' : '싱가포르 식품규정 10A · SFA 라벨 가이드 (A) 스티커 라벨' });
  return out;
}
// 필수 확인 중 체크되지 않은 것 → "라벨 필수 사항 확인 필요"(최종 저장 차단) 사유. 묶음(group)은 하나라도 고르면 통과.
export function output_check_problems(checks: OutputCheck[], state: Partial<Record<OutputCheckId, boolean>> | undefined): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const c of checks.filter(c => c.required)) {
    if (c.group) {
      if (seen.has(c.group)) continue; seen.add(c.group);
      if (!checks.some(o => o.group === c.group && state?.[o.id] === true)) out.push(`출력 전 확인 필요: ${c.title} · 근거: ${c.basis}`);
    } else if (state?.[c.id] !== true) out.push(`출력 전 확인 필요: ${c.title} · 근거: ${c.basis}`);
  }
  return out;
}
// 묶음에서 하나를 고르면 같은 묶음의 다른 항목은 끈다(화면 라디오).
export function pick_output_check(checks: OutputCheck[], state: CheckState, id: OutputCheckId, on: boolean): Partial<Record<OutputCheckId, boolean>> {
  const c = checks.find(x => x.id === id);
  const next: Partial<Record<OutputCheckId, boolean>> = { ...state, [id]: on };
  if (c?.group && on) for (const o of checks) if (o.group === c.group && o.id !== id) next[o.id] = false;
  return next;
}
// 2026-12-11(최유진, 담당자 요청 "출력 전 확인이 너무 길다, 미리보기에 녹여"): 특정 라벨 줄의 문구를 보고 판단하는 확인은
// 미리보기 그 줄 옆 [확인] 표시에서 체크한다. 포장 실물(Triman·스티커·면적)·"해당 없음"(체크하면 줄이 빠짐)·영양정보 패널 생략은 왼쪽 목록에 남긴다.
// 대상 줄이 미리보기에 없으면(예: 기한 줄이 아직 없음, 미리보기가 저장 당시 화면) 왼쪽 목록으로 돌린다 → 어느 확인도 화면에서 사라지지 않는다.
export const check_row_keys: Partial<Record<OutputCheckId, string>> = {
  food_name: 'product_name', fr_quick_frozen: 'product_name',
  compound_ingredients: 'ingredients', fr_quid: 'ingredients', additive_statements: 'ingredients', sg_added_water: 'ingredients',
  fr_date_ddm: 'expiry_date', fr_date_dlc: 'expiry_date', sg_date_mark: 'expiry_date',
};
export function split_output_checks(checks: OutputCheck[], sheet_keys: string[] | null): { rows: Record<string, OutputCheck[]>; panel: OutputCheck[] } {
  const rows: Record<string, OutputCheck[]> = {}, panel: OutputCheck[] = [];
  for (const c of checks) {
    const k = check_row_keys[c.id];
    if (k && sheet_keys?.includes(k)) (rows[k] ??= []).push(c); else panel.push(c);
  }
  return { rows, panel };
}
// FR 기한 문구: 담당자가 고른 EU 기한 종류. 고르기 전이면 null(기한 줄을 만들지 않음).
export function fr_date_prefix(state: CheckState): string | null {
  return state?.fr_date_dlc === true ? 'À consommer jusqu’au : ' : state?.fr_date_ddm === true ? 'À consommer de préférence avant le : ' : null;
}
// EU 1169/2011 제13조 제2·3항: 필수 표시 글자의 x-height 1.2 mm 이상, 가장 큰 면이 80 cm² 미만이면 0.9 mm 이상. SG는 일반 최소 크기가 없다(2026-01-30 삭제).
export function min_x_height_mm(country: LabelCountry, state: Partial<Record<OutputCheckId, boolean>> | undefined): { mm: number; legal: boolean } {
  if (country === 'fr') return { mm: state?.fr_small_pack === true ? 0.9 : 1.2, legal: true };
  return { mm: 0.9, legal: false };
}

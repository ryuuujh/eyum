// 2026-12-10 최유진(라벨 정확도 2단계): 출력 전 사람이 확인해야 하는 항목.
// 시스템이 자료로 판정할 수 없는 법정 조건을 추측하지 않고, 담당자가 실물·제품 자료를 보고 체크해야 최종 저장이 열린다.
// 체크 값은 생산분 입력(ProductionInput.output_checks)에 포장별로 저장된다(포장마다 실물이 달라 다른 포장으로 이어받지 않음).
// 근거는 2026-12-10에 공식 원문과 대조했다: EUR-Lex 1169/2011 통합본(2025-04-01), 싱가포르 식품규정(SSO 2026-12-10 현행본).
import type { LabelCountry, LabelPack } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { conditional_row_keys } from './review_display.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { sg_claim_ids, sg_claims, sg_nip_duty_yes_only, type SgClaimId } from './sg_nutrients.ts';

// 2026-12-13(담당자 결정): 확인 설명에는 표시 조건만 적는다. "확인 후 체크"·"미리보기에서 직접 추가"·"제품 관리에 등록"·"체크 대신 직접 입력" 같은 진행 안내는 쓰지 않는다.
//  "해당 없음" 확인의 "체크 시 … 라벨에서 제외"는 체크하면 줄이 빠진다는 동작 설명이라 남긴다.
// 2026-12-11(최유진, 담당자 요청): Triman·Info-tri 포장 표시(fr_triman — 포장 인쇄물이라 라벨에서 만들지 않음), 스티커가 기존 표시를 가리지 않음(sticker_no_cover — 라벨 출력에서 확인할 일 아님),
//  가장 큰 면 80 cm² 미만(fr_small_pack — 혜윰 포장에 해당 없음, FR 글자 높이는 늘 1.2 mm)을 뺐다. 예전 저장본에 남은 이 키는 읽어도 쓰지 않는다.
export type OutputCheckId = SgClaimId | 'sg_date_standard' | 'compound_ingredients' | 'sg_nip_not_required' | 'sg_nip_duty_none' | 'sg_nip_duty_yes' | 'sg_date_mark' | 'na_instructions' | 'na_storage' | 'sg_allergen_list' | 'fr_allergen_emphasis' | 'fr_primary_origin'
  | 'food_name' | 'fr_date_ddm' | 'fr_date_dlc' | 'fr_quid' | 'fr_quick_frozen' | 'additive_statements' | 'sg_added_water' | 'sg_ingredient_names' | 'fr_ingredient_names' | 'gluten_free_claim' | 'sg_drained_weight' | 'sg_prohibited_claims' | 'fr_prohibited_claims' | 'organic_terms' | 'sg_lot_printed';
// sg_nutrients만 복수 선택이다. 다른 묶음은 정확히 하나를 고른다.
// note: 설명(label)을 짧게 두고 세부 예외는 근거 아래 작은 글씨로 보인다(2026-12-12, SG 넣은 물).
// quiet = 선택 확인이지만 줄 옆 표시에서 "선택 n"으로 세지 않는다(하지 않아도 끝난 상태인 확인: SG 영양정보 패널 빼기).
export type OutputCheck = { id: OutputCheckId; title: string; label: string; basis: string; required: boolean; group?: string; note?: string; quiet?: boolean };
// empty_conditional = 지금 비어 있는 조건부 항목 키(conditional_row_keys 중 문구가 없는 줄). 이 줄만 "해당 없음" 확인을 보인다.
// frozen = 제품 관리 보관 조건이 냉동(FR 급속냉동 표시 확인을 보인다).
// gluten_free_claim = 제품명(등록 영문·한글명, 미리보기 제품명 줄)에 글루텐 프리 표시(sans gluten·글루텐 프리·"GF" 등)가 있음 → 글루텐 프리 표시 요건 확인을 보인다.
// sg_nip_duty_none = 담당자가 SG 영양정보 패널 "표시 의무 없음"을 골랐음 → 이때만 "영양정보 패널 빼기" 확인을 보인다.
// storage_conditional = 개별포장 보관 방법이 조건부인지(storage_is_conditional). 외박스는 늘 조건부.
// sg_lot_empty = SG 로트 번호 칸이 비어 있음 → LOT 줄 [확인]에 "포장에 LOT 식별 표시가 이미 인쇄되어 있음"을 보인다(2026-12-13).
export type OutputCheckContext = { sg_lot_empty?: boolean; sg_nutrition_held: boolean; empty_conditional?: string[]; frozen?: boolean; gluten_free_claim?: boolean; sg_nip_duty_none?: boolean; sg_nip_duty_yes?: boolean; storage_conditional?: boolean; organic?: boolean };
// 2026-12-13(담당자 결정): 원재료(하위 원재료 포함)에 유기농 표기(유기농·organic·biologique 또는 유기 표시)가 있으면 유기 인증 확인을 보인다. inorganic·organic acid(유기산)는 유기농 표기가 아니므로 제외.
type OrganicItem = { name: string; name_en?: string | null; origin?: string | null; is_organic?: boolean; children: OrganicItem[] };
export const organic_wording = (text: string) => /유기농|\borganic\b(?![\s-]+acids?\b)|\bbio(?:logiques?)?\b/i.test(text);
export function has_organic(components: { ingredients: OrganicItem[] }[]): boolean {
  const hit = (i: OrganicItem): boolean => Boolean(i.is_organic) || organic_wording(`${i.name} ${i.name_en ?? ''} ${i.origin ?? ''}`) || i.children.some(hit);
  return components.some(c => c.ingredients.some(hit));
}
// 2026-12-12(담당자 질문): "GF" 같은 약어도 글루텐 프리 표시로 본다.
export function gluten_free_claim(names: unknown[]): boolean {
  return names.some(n => typeof n === 'string' && /\b(?:gluten[\s‑‐–-]*free|free of gluten|without gluten|sans gluten|no gluten|zero gluten|GF)\b|글루텐[\s-]*(?:프리|무함유|없)|무글루텐/i.test(n));
}
type CheckState = Partial<Record<OutputCheckId, boolean>> | undefined;
// 2026-12-13(담당자 결정, 원문 확인: EU 1169/2011 제25조·부속서 X 2(b), SG 식품규정 10(1)·(3)·Second Schedule 8):
//  개별포장 보관 방법이 필수인 경우 — FR: DLC를 골랐거나(기한 뒤 보관 조건 필수) 냉동·냉장 등 특별한 보관 조건. SG: 냉장 보관 식품(기한 표시 의무 + 기한이 보관에 좌우).
//  그 밖에는 조건부(비어 있으면 "해당 없음" 확인으로 뺄 수 있음). 외박스는 기존대로 늘 조건부.
//  제품 관리 보관 조건이 확인되지 않았으면(storage_condition이 상온·냉장·냉동이 아님) 필수로 둔다(조건을 추측하지 않음).
export function storage_is_conditional(country: LabelCountry, pack: LabelPack, state: CheckState, storage_condition: unknown): boolean {
  if (pack === 'outer') return true;
  if (country === 'fr') return storage_condition === '상온' && !(state?.fr_date_dlc === true && state?.fr_date_ddm !== true);
  return storage_condition === '상온' || storage_condition === '냉동';
}

// 2026-12-10(최유진, 4단계 후속): 조건부 항목 "해당 없음". 2026-12-10 원문 대조:
// - EU 1169/2011 제9조 제1항 (g)(특별한 보관 조건·사용 조건)·(j)(사용 방법이 없으면 적절히 사용하기 어려운 경우의 사용 방법), 제25·27조
// - 싱가포르 식품규정 5(4)(fa)(잘못 사용·취급하면 안전하지 않거나 부적합해지는 경우의 사용·취급 방법, S 92/2025, 2026-01-30부터)
// 조건이 맞는지는 자료로 판정할 수 없어 담당자가 확인한다. 체크 전에는 빈 줄이 "확인 필요" 자리표시로 남아 실제 부착용 출력이 막힌다.
// 문구를 입력하면 체크와 관계없이 줄이 다시 라벨에 나온다(빈 줄만 뺀다).
const na_checks = (country: LabelCountry, pack: LabelPack, storage_conditional = false): { key: string; check: OutputCheck }[] => [
  { key: 'instructions', check: { id: 'na_instructions', title: '조리·사용 방법 표시 해당 없음', required: false,
    label: country === 'fr'
      ? '조리·사용 방법 없이도 적절히 사용 가능한 식품 · 체크 시 빈 조리 방법 줄 라벨에서 제외'
      : '잘못 조리·사용·취급해도 안전성·적합성 문제 없는 식품 · 체크 시 빈 조리 방법 줄 라벨에서 제외',
    // 2026-12-12(담당자 요청): 예시는 note(근거 아래 작은 글씨)에 둔다.
    note: country === 'fr'
      ? '해당 없음 예: 바로 먹는 과자·음료 · 조리 방법 필요 예: 떡볶이 떡·냉동 떡볶이("Faire cuire 5 minutes dans l’eau bouillante.")'
      : '해당 없음 예: 바로 먹는 과자·음료 · 조리 방법 필요 예: 떡볶이 떡·냉동 떡볶이("Boil for 5 minutes before serving.")',
    basis: country === 'fr' ? 'EU 1169/2011 제9조 제1항 (j) · 제27조' : '싱가포르 식품규정 5(4)(fa)' } },
  ...(pack === 'unit' && storage_conditional ? [{ key: 'storage', check: { id: 'na_storage' as const, title: '보관 방법 표시 해당 없음', required: false,
    label: country === 'fr'
      ? '상온 보관 가능한 식품(특별한 보관 조건 없음) · 기한 종류 DDM · 체크 시 빈 보관 방법 줄 라벨에서 제외'
      : '냉장 보관 식품 아님(기한 표시 의무 대상 아님) · 보관·취급을 잘못해도 안전성·적합성 문제 없음 · 체크 시 빈 보관 방법 줄 라벨에서 제외',
    note: country === 'fr'
      ? '해당 없음 예: 상온 과자 · 입력 필요 예: 상온 떡이라도 "À conserver dans un endroit frais et sec, à l’abri de la lumière." 같은 조건이 있으면 기재'
      : '해당 없음 예: 상온 과자 · 입력 필요 예: "Store in a cool, dry place away from direct sunlight."',
    basis: country === 'fr' ? 'EU 1169/2011 제9조 제1항 (g) · 제25조 · 부속서 X 2(b)' : '싱가포르 식품규정 10(1)·(3) · Second Schedule 8 · 5(4)(fa)' } }] : []),
  ...(pack === 'outer' ? [{ key: 'storage', check: { id: 'na_storage' as const, title: '외박스 보관 방법 표시 해당 없음', required: false,
    label: country === 'fr'
      ? '외박스 라벨에 특별한 보관 조건 표시 불필요 · 체크 시 빈 보관 방법 줄 라벨에서 제외'
      : '보관·취급을 잘못해도 안전성·적합성 문제 없음 · 기한이 특정 보관 조건에 좌우되지 않음 · 체크 시 빈 보관 방법 줄 라벨에서 제외',
    note: country === 'fr'
      ? '해당 없음 예: 상온 과자·건면 외박스 · 입력 필요 예: 냉동 떡볶이 외박스("À conserver à -18 °C ou moins.")'
      : '해당 없음 예: 상온 과자·건면 외박스 · 입력 필요 예: 냉동 떡볶이 외박스("Keep frozen at -18°C or below.")',
    basis: country === 'fr' ? 'EU 1169/2011 제9조 제1항 (g) · 제25조' : '싱가포르 식품규정 5(4)(fa) · 10(3) · 10A(c)' } }] : []),
];
// 비어 있고 "해당 없음"을 체크한 조건부 항목 키 → 라벨·출력에서 줄을 뺀다(label_workspace의 hidden_rows).
export function omitted_conditional_keys(country: LabelCountry, pack: LabelPack, rows: { key: string; text: string }[] | undefined, state: CheckState, storage_conditional = false): string[] {
  const keys = conditional_row_keys(pack, storage_conditional) as string[];
  return na_checks(country, pack, storage_conditional).filter(n => keys.includes(n.key) && state?.[n.check.id] === true && (rows ?? []).some(r => r.key === n.key && !r.text.trim())).map(n => n.key);
}

// 원재료 순서·이름 확인. 2026-12-12(담당자 요청): SFA 라벨 가이드 체크리스트 Step 2 순서(2(i) 원재료 순서 → 복합 원재료·넣은 물 → 첨가물)에 맞춰
// 원재료 줄 [확인]의 맨 앞에 둔다(FR도 같은 순서).
// 2026-12-12(담당자 결정 — SG 원재료 순서·이름 확인과 같은 취지의 FR 확인): 제18조(무게 순서), 부속서 VII Part A(넣은 물·5% 이하 생략)·B(범주명)·C(첨가물 기능명 + 이름 또는 E 번호).
// 2026-12-12(담당자 질문 — SFA 라벨 가이드 원재료 표시 단계별 안내):
// ① 물·첨가물 포함 무게 많은 순서 ② 복합 원재료 하위 원재료(compound_ingredients) ③ 실제 이름·허용 일반 명칭(First Schedule)·첨가물 화학명/INS ④ 알레르기(알레르기 줄).
// ②·④와 넣은 물은 이미 있어 ①·③만 더했다. 등록 순서가 실제 투입 무게 순서인지, 첨가물을 어떤 이름으로 적었는지는 자료로 판정할 수 없어 담당자가 확인한다.
function ingredient_names_check(country: LabelCountry): OutputCheck {
  return country === 'fr'
    // 2026-12-13(담당자 요청 — 원재료 줄 원문 대조): 원재료 줄을 쓸 때 꼭 알아야 할 조건만 보인다.
    //  원문 확인(EUR-Lex 1169/2011 통합본 2025-04-01, 영·불): 제18조 제1~4항, 제20조, 제21조 제1항, 부속서 II, 부속서 VII Part A·B·C·D.
    //  같은 날 담당자 결정: 혜윰 제품(쌀떡·떡볶이 소스)에 해당하지 않는 조건(식물성 기름 묶음, 향료, 가공보조제·이월 첨가물, 경화유·나노 등)과
    //  앱이 자동으로 하는 것("Ingrédients" 제목)은 넣지 않는다. 알레르기 표시는 알레르기 줄 확인(fr_allergen_emphasis)으로 옮겼다.
    //  복합 원재료(Part E)·함량(제22조·부속서 VIII)·첨가물 추가 문구(부속서 III)는 원재료 줄의 다른 확인에 있다.
    ? { id: 'fr_ingredient_names', title: '원재료 표시 확인', required: true,
      label: [
        '모든 원재료를 제조에 넣을 때의 무게가 많은 순서로 기재(완제품의 2% 미만 원재료는 맨 뒤에 순서 없이 기재 가능)',
        '넣은 물: 완제품에 남은 무게 기준으로 순서를 정해 기재, 완제품의 5% 이하면 생략 가능',
        '원재료는 구체적인 이름으로 기재, 범주명(sucre·sirop de glucose·amidon·épices 등)은 부속서 VII Part B 범주만 사용 가능',
        '첨가물: 기능명 + 이름 또는 E 번호로 기재(예: "acidifiant : acide citrique", "acidifiant : E330")',
      ].join(' · '),
      note: '넣은 물 무게 = 완제품 무게 - 다른 원재료 무게 합계 · 표기 예: "Ingrédients : gâteaux de riz coréens 65 % (riz, eau, sel), sauce pimentée (gochujang (sirop de glucose, piment rouge en poudre, riz, sel), sucre, sauce soja (eau, soja, blé, sel)), acidifiant : E330."',
      basis: 'EU 1169/2011 제18조 · 부속서 VII Part A·B·C · DGCCRF 표시 안내' }
    : { id: 'sg_ingredient_names', title: '원재료 순서·이름', required: true,
    label: '원재료: 제조 시 투입 무게가 많은 순서로, 실제 이름으로 기재 · 첨가물: 화학명(예: citric acid) 또는 INS 번호(예: INS 330)로 기재',
    note: '일반 명칭(vegetable oil·sugar·emulsifier·colouring 등): 식품규정 First Schedule 명칭만 실제 이름·번호 대신 사용 가능 · 예: "emulsifier (INS 322(i)), citric acid (INS 330)" 또는 "emulsifier, INS 330"',
    basis: '싱가포르 식품규정 5(4)(b) · First Schedule · SFA 라벨 가이드 (A)2(h)' };
}
export function output_checks(country: LabelCountry, pack: LabelPack, ctx: OutputCheckContext): OutputCheck[] {
  const out: OutputCheck[] = [ingredient_names_check(country)];
  out.push({ id: 'compound_ingredients', title: '복합 원재료의 하위 원재료 표시', required: true,
    label: country === 'fr'
      ? '복합 원재료(고추장·간장 등 2가지 이상으로 만든 원재료)의 하위 원재료를 원재료 줄에 표시'
      : '복합 원재료(고추장·간장 등 2가지 이상으로 만든 원재료)의 하위 원재료를 원재료 줄에 표시',
    note: country === 'fr'
      ? '표기 예: "Gochujang (sirop de glucose, piment rouge en poudre, riz, sel)" · 하위 원재료 생략 가능: (a) EU 법령이 구성을 정한 복합 원재료로 완제품의 2% 미만 · (b) 향신료·허브 혼합물로 완제품의 2% 미만 · (c) 원재료 목록이 필요 없는 식품 · 첨가물·알레르기는 생략 불가'
      : '표기 예: "Gochujang (glucose syrup, red pepper powder, rice, salt)"',
    basis: country === 'fr' ? 'EU 1169/2011 제18조 · 부속서 VII Part E' : '싱가포르 식품규정 5(4)(b)(v)' });
  // 2026-12-12(담당자 결정: 표시 의무 여부는 확인 항목으로 두고, 패널 빼기는 별도 체크): SG 패널은 강조 표시 등이 있을 때만 의무(8A·184C).
  //  ① 표시 의무 여부(필수 묶음, 줄 옆 [확인]): "표시 의무 없음" / "표시 의무 있음" 중 하나를 고른다.
  //  ② 영양정보 패널 빼기(별도 체크): "표시 의무 없음"을 골랐을 때만 보인다. 의무가 없어도 넣어 둘 수 있어 체크하지 않아도 끝난 상태(quiet).
  //     수치를 낼 수 없으면(보류) 넣을 수 없으므로 필수 — 제품 관리 영양 자료를 보완하면 보류가 풀려 선택으로 돌아간다.
  //  저장 id: 빼기는 예전과 같은 sg_nip_not_required(예전 저장본의 "빼기" 체크 호환), 의무 여부는 새 id.
  if (country === 'sg') {
    const basis = '싱가포르 식품규정 8A · 79(2) · 184C · SFA 라벨 가이드 (C)5 · HPB 영양표시 가이드 3';
    out.push({ id: 'sg_nip_duty_none', group: 'sg_nip_duty', title: '영양정보 패널 표시 의무', required: true, basis,
      label: '표시 의무 없음: 영양 강조·건강 강조 표시 없음, 식용 유지·특수용도 식품·Nutri-Grade 음료 아님',
      note: '영양 강조 예: "Low fat", "High in fibre", "No added sugar" · 건강 강조 예: "Calcium helps build strong bones" · 특수용도 식품 예: 영유아 식품·체중 조절용 식품 · Nutri-Grade 음료 예: 탄산음료·주스·우유 음료·커피·차 음료 등 포장 음료 · 식용 유지 예: 식용유·마가린' });
    out.push({ id: 'sg_nip_duty_yes', group: 'sg_nip_duty', title: '영양정보 패널 표시 의무', required: true, basis,
      label: '표시 의무 있음: 위 표시·식품 중 하나라도 해당 · 이 양식에서는 영양정보 패널을 뺄 수 없음',
      note: '식품규정 8A(2)와 (4) 확인 · 소금·나트륨·칼륨만 강조하면 일부 항목을 생략할 수 있고, 포장 전체 표면적이 100 cm² 미만이며 정해진 대체 표시가 있으면 예외가 가능합니다. 이 양식은 예외를 자동 적용하지 않습니다.' });
    if (ctx.sg_nip_duty_yes) for (const id of sg_claim_ids) {
      out.push({id, group:'sg_nutrients', title:'추가 표시 영양소 (해당 항목 모두 선택)', required:true, basis, label:sg_claims[id].label});
    }
    if (ctx.sg_nip_duty_none) out.push({ id: 'sg_nip_not_required', title: '영양정보 패널 빼기', required: ctx.sg_nutrition_held, quiet: !ctx.sg_nutrition_held, basis,
      label: ctx.sg_nutrition_held ? '영양 수치 없음: 제품 관리 영양 자료를 보완해 넣거나 체크해서 빼기' : '체크 시 라벨에서 영양정보 패널 제외 · 넣어 두려면 체크하지 않음' });
  }
  // 2026-12-12(담당자 확인): 기한 줄은 대상 여부와 관계없이 항상 표시(필수 입력)한다. 이 확인은 글자 높이 3 mm 대상인지만 본다 — 체크해도 기한 줄은 빠지지 않는다.
  if (country === 'sg') out.push({ id: 'sg_date_mark', group: 'sg_date_size', title: '기한 글자 높이 3 mm 대상 여부', required: true,
    label: 'Second Schedule 대상 식품이면 글자 높이 3 mm 이상',
    // 2026-12-12(담당자 요청): SSO 식품규정 Second Schedule(19종, 2026-12-12 원문 확인)의 주요 항목.
    // 8번 "냉장 온도로 보관해야 내구 기간이 유지되는 식품"에 냉장 유통 떡·소스가 들어간다(냉동·상온 식품은 목록에 없음).
    note: '대상 예: 냉장 보관이 필요한 식품(손질 과일·채소, 냉장 유통 떡·소스 등) · 두부류(유부 주머니·건두부 막대 제외) · 살균 우유·발효유·요구르트·크림·액상 유제품 · 살균·비타민 첨가 과일·채소 주스 · 밀가루·식용유·마요네즈·샐러드드레싱 · 초콜릿류·시리얼(캔 제외)·건포도·영유아 식품 · 목록에 없는 식품(냉동식품·상온 떡 등)은 대상 아님',
    basis: '싱가포르 식품규정 10(4) · Second Schedule' });
  if (country === 'sg') out.push({ id: 'sg_date_standard', group: 'sg_date_size', title: '기한 글자 높이 3 mm 대상 여부', required: true,
    label: 'Second Schedule 대상 아님 · 일반 본문 크기 사용', basis: '싱가포르 식품규정 10(4) · Second Schedule' });
  // 2026-12-12(SFA 라벨 가이드 체크리스트 Step 2 3(ii) Drained weight): 식품규정 5(4)(d)(iv) 원문 확인 — 액체(물·설탕/소금 수용액·통조림 과일·채소 주스·식초)에 담긴 식품은
  // 액체 포함 순중량과 고형물 중량을 함께 적는다. 얼음막 입힌 냉동식품은 얼음막 제외. 담긴 방식은 자료로 알 수 없어 담당자가 확인한다.
  if (country === 'sg') out.push({ id: 'sg_drained_weight', title: '고형물 중량(drained weight) 표시', required: true,
    label: '액체(물·설탕물·소금물·식초 등)에 담긴 식품: 액체 포함 순중량과 고형물 중량(Drained weight) 모두 기재 · 얼음막(글레이징) 입힌 냉동식품: 얼음막 제외 중량 기재',
    note: '표기 예(물에 담긴 떡): "Net weight: 500 g", "Drained weight: 350 g" · 액체 범위: 물, 설탕·소금 수용액, 과일·채소 통조림의 주스, 식초 · 떡볶이 소스처럼 함께 먹는 소스는 해당 없음',
    basis: '싱가포르 식품규정 5(4)(d)' });
  out.push(...reference_checks(country, ctx));
  for (const n of na_checks(country, pack, ctx.storage_conditional)) if (ctx.empty_conditional?.includes(n.key)) out.push(n.check);
  return out;
}

// 2026-12-10(최유진, 레퍼런스 대조): 담당자가 준 국가별 레퍼런스(실제 프랑스 판매 라벨 3종 — Maggi 컵누들, Tang Frères 수입 면 2종 /
// SFA 라벨 가이드 2025-11 개정판·SFA 안내 페이지·KKH 알레르기 안내)와 원문(EUR-Lex 1169/2011 통합본 제17·22·24조·부속서 III·VI·VIII·X,
// 지침 89/108/EEC 제8조, 규칙 1333/2008 부속서 V, Légifrance 소비법 R412-3~R412-10·R412-18, SSO 식품규정 5(4))을 대조해 빠진 법정 조건을 더했다.
// 자료로 판정할 수 없는 조건이라 담당자가 확인한다. 문구가 필요하면 미리보기에서 직접 넣는다(자동 생성하지 않음).
function reference_checks(country: LabelCountry, ctx: OutputCheckContext): OutputCheck[] {
  const out: OutputCheck[] = [];
  // 제품명: 실제 프랑스 수입 라벨은 상표·고유 이름 옆에 설명형 명칭("Préparation alimentaire à base de blé tendre")을 둔다.
  // 2026-12-13(담당자 요청 — 제품명 원문 대조): FR은 제품명을 쓸 때 꼭 알아야 할 조건을 이 확인에 보인다.
  //  원문 확인(EUR-Lex 1169/2011 통합본 2025-04-01, 영·불): 제2조 제2항 (n)(o)(p), 제7조 제1항 (a)(d), 제9조 제1항 (a), 제13조 제2·5항, 제15조, 제17조 제1~5항,
  //  제22조 제1항 (a), 제26조 제3항, 부속서 VI Part A 1~7. 프랑스가 자국어 표시를 정한 국내법(Loi Toubon 제2조)은 Légifrance 접속 차단으로 원문 미확인.
  //  제17조 제2·3항(생산 회원국 명칭)은 EU 회원국 사이 거래에만 해당해 넣지 않았다.
  //  같은 날 담당자 결정: 다른 확인과 겹치는 것(명칭의 원재료 함량·나라 이름·GF, 오인 표현)과 혜윰 제품에 드문 것(해동 판매·방사선 조사·대체 원재료·육류·수산 가공품),
  //  앱이 출력 때 재는 글자 높이는 note로 옮겼다.
  out.push({ id: 'food_name', title: country === 'fr' ? '제품명(식품 명칭) 확인' : '제품명 = 식품의 실체를 알 수 있는 명칭', required: true,
    label: country === 'fr'
      // 2026-12-12(담당자 요청): 모든 확인 설명을 개조식(~기재·~확인·~제외)으로. 화면은 " · "마다 줄을 바꾼다(label_sheet CheckPopup).
      ? [
        '프랑스어로 기재',
        '명칭은 법정 명칭, 없으면 관용 명칭, 둘 다 없으면 무엇인지 알 수 있고 비슷한 식품과 구별되는 설명형 명칭으로 기재(예: "Gâteaux de riz coréens à la sauce pimentée")',
        '상표·브랜드·고유 이름(예: TOTTEOK, Tteokbokki)은 명칭을 대신할 수 없음, 함께 쓰더라도 설명형 명칭 별도 기재',
        '빼면 오해할 수 있는 상태·처리는 명칭에 함께 기재(예: surgelé)',
        '제품명과 순중량은 한 번에 보이는 같은 면에 기재',
      ].join(' · ')
      : '식품의 실체를 알 수 있는 일반 명칭·설명으로 기재(예: "Rice cake in spicy sauce") · 고유 이름·브랜드만 있으면 설명 추가 기재',
    note: country === 'fr'
      ? '표기 예: "TOTTEOK – Gâteaux de riz coréens à la sauce pimentée" · 냉동 제품 예: "Gâteaux de riz coréens surgelés à la sauce pimentée" · 다른 확인에서 함께 확인: 강조한 원재료 함량(%)은 제품명 안·옆 또는 원재료 줄, 명칭의 나라 이름(coréens)과 주원료 원산지는 원산지 줄, "GF"·"sans gluten"은 글루텐 프리 표시 요건, 오인 표현은 금지 표현 확인 · 글자 높이(x-height) 1.2 mm 이상은 출력 때 앱이 측정 · 드문 경우: 냉동했다가 해동해 판매하면 "décongelé", 방사선 조사 식품은 "irradié" 또는 "traité par rayonnements ionisants", 기대 원재료를 다른 것으로 바꿨으면(예: 치즈 대신 식물성 유지 가공품) 제품명 바로 옆에 제품명 글자 높이의 75% 이상으로 표시, 제품 자체가 육류·수산 가공품이면 다른 동물 단백질·"viande reconstituée"·"poisson reconstitué" 표시'
      : '표기 예: "Tteokbokki – Rice cake in spicy sauce" · "Cheese Tteokbokki – Rice cake with cheese in spicy sauce"',
    basis: country === 'fr'
      ? 'EU 1169/2011 제17조 제1·4항 · 제2조 제2항 (n)(o)(p) · 제7조 제1항 (a)(d) · 제13조 제2·5항 · 제15조 · 제22조 제1항 (a) · 부속서 VI Part A'
      : '싱가포르 식품규정 5(4)(a) · SFA 라벨 가이드 (A)1' });
  // 2026-12-12(SFA 라벨 가이드 체크리스트 Step 4 7 금지 표현): 식품규정 9(1)~(3) 원문 확인. 예외는 9A(Fourteenth Schedule 허용 강조 등)·9B.
  if (country === 'sg') out.push({ id: 'sg_prohibited_claims', title: '금지 표현 없음', required: true,
    label: '라벨·포장에 금지 표현 없음 확인 · 질병 예방·완화·치료, 치료·예방 효과 암시 표현 불가 · 먹으면 건강·체력이 좋아진다는 암시 표현 불가 · 다른 식품·허가 원료가 위험하다는 암시 표현 불가 · 허가되지 않은 첨가물·금지 물질 무첨가 강조 불가 · 의학적 조언으로 읽힐 표현 불가',
    note: '금지 예: "Boosts immunity", "Good for diabetes", "Detox", "No borax" · 예외: Fourteenth Schedule 허용 강조 표시, 식물 스테롤·베타글루칸 지정 문구(규정 9A·9B)',
    basis: '싱가포르 식품규정 9 · 9A · 9B' });
  // 2026-12-12(담당자 결정 — SG 금지 표현 확인과 같은 취지): EU 1169/2011 제7조 제1·3항 원문 확인(EUR-Lex art_7). 영양·건강 강조는 규칙 1924/2006.
  if (country === 'fr') out.push({ id: 'fr_prohibited_claims', title: '금지 표현 없음', required: true,
    label: '라벨·포장에 금지 표현 없음 확인 · 질병 예방·치료·완화 효과 표현 불가 · 식품의 특성·성분·원산지·효과를 오인시키는 표현 불가 · 같은 종류 식품이 모두 가진 특성을 이 제품만의 특징처럼 강조 불가',
    note: '금지 예: "Prévient le diabète", "Guérit la fatigue", "Détox" · 영양·건강 강조 표시: 규칙 1924/2006 허가 문구만 사용 가능',
    basis: 'EU 1169/2011 제7조 제1·3항 · 규칙 1924/2006' });
  // 2026-12-12(담당자 질문): 제품명에 글루텐 프리 표시가 있을 때만.
  // 원문 확인(2026-12-12): SSO 식품규정 250B(Part IV) · SFA 라벨 가이드 글루텐 프리·글루텐 저감 식품 / EUR-Lex 828/2014 부속서(영·불).
  // 글루텐 함량(20 mg/kg 이하)은 시험 성적서로만 알 수 있어 담당자가 확인한다.
  if (ctx.gluten_free_claim) out.push({ id: 'gluten_free_claim', title: '글루텐 프리 표시 요건', required: true,
    label: country === 'fr'
      ? '완제품 글루텐 20 mg/kg 이하 확인(시험 성적서 등) · 표시 문구: "sans gluten"(약어 "GF"만으로 표시 불가) · 귀리 사용 시 오염 방지 특수 생산 귀리(글루텐 20 mg/kg 이하)만 사용 · 밀·보리 등 원료가 있으면 원재료 줄 기재·알레르기 강조 유지'
      : '완제품 글루텐 20 mg/kg 이하 확인(시험 성적서 등) · 밀·보리·귀리·호밀 원료를 가공해 글루텐을 낮췄어도 원재료 줄에 해당 곡물 기재 · 본래 글루텐 없는 식품(쌀떡 등): "special dietary" 등 특수 식이 표현 사용 불가 · 다른 식품과 함께 포장 시 "gluten-free"를 해당 식품 이름 바로 앞이나 뒤에 기재',
    note: country === 'fr'
      ? '허용 문구는 "sans gluten"(20 mg/kg 이하)·"très faible teneur en gluten"(특수 가공 곡물 원료, 100 mg/kg 이하)뿐 · 표기 예: "Tteokbokki sans gluten – Gâteaux de riz coréens à la sauce pimentée"'
      // 2026-12-12(담당자 요청 — 식품규정 250B(1) "gluten-free food" 정의 (a)·(b)): 정의를 note 맨 앞에.
      : '글루텐 프리 정의: (a) 특정 곡물이 없고 글루텐 20 mg/kg 이하 · (b) 특정 곡물이 있으나 가공으로 글루텐 20 mg/kg 이하 · 제품명 "GF" 등 약어도 글루텐 프리 표시로 보고 같은 요건 확인 · 본래 글루텐 없는 식품 가능 문구: "this food is by its nature gluten-free" · 20 초과 100 mg/kg 이하(특정 곡물 가공품): "reduced gluten"만 가능 · 특정 곡물: 밀(듀럼·호라산·스펠트 등)·보리·귀리·호밀과 그 교배종·가공품',
    basis: country === 'fr' ? '규칙 828/2014 부속서' : '싱가포르 식품규정 250B · SFA 라벨 가이드(글루텐 프리·글루텐 저감 식품)' });
  if (country === 'fr') {
    // 한국 "소비기한"은 EU "use by"(DLC)와 같은 개념이 아니다. EU는 미생물학적으로 쉽게 상해 곧 위험해지는 식품만 DLC, 나머지는 DDM.
    // 실제 프랑스 라벨 3종 모두 DDM("À consommer de préférence avant …"). 선택 전에는 기한 줄을 만들지 않는다(label_output).
    const basis = 'EU 1169/2011 제24조 제1항 · 부속서 X · 프랑스 소비법 R412-9 · DGCCRF 표시 안내';
    out.push({ id: 'fr_date_ddm', group: 'fr_date_kind', title: '프랑스 기한 종류(DDM·DLC) 선택', required: true, basis,
      label: 'DDM "À consommer de préférence avant le" · 일반 식품(상온·냉동 등) · 한국 소비기한 제품 대부분 해당',
      note: '예: 상온 떡·과자·소스, 냉동 떡볶이' });
    out.push({ id: 'fr_date_dlc', group: 'fr_date_kind', title: '프랑스 기한 종류(DDM·DLC) 선택', required: true, basis,
      label: 'DLC "À consommer jusqu’au" · 미생물학적으로 쉽게 상해 기한 후 바로 위험해지는 식품(냉장 생식품 등) · 기한 뒤에 보관 조건 기재(보관 방법 줄 필수) · 기한 경과 시 판매 금지',
      note: '예: 냉장 생면, 냉장 즉석섭취 식품(김밥·샐러드 등) · 표기 예: "À consommer jusqu’au 12/03/2027. À conserver entre 0 °C et 4 °C."' });
    // QUID: Tang Frères 라벨 "Farine de blé tendre 88,5%"(명칭에 blé tendre), Maggi "Nouilles rissolées 73,3%".
    out.push({ id: 'fr_quid', title: '원재료 함량(%) 표시(QUID)', required: true,
      label: '제품명과 통상 연관되거나 그림·문구로 강조한 원재료 등 표시 대상의 함량(%)을 식품명 안·바로 옆 또는 원재료 목록의 해당 원료에 기재',
      note: '부속서 VIII 면제·특례 별도 확인. 일반적으로 제조 시 사용량 기준이며 수분 손실·농축·복원 등은 별도 계산 · 표기 예(명칭 "Tteokbokki au fromage"): 원재료 줄에 "fromage 10 %" · 표기 예(포장 그림에서 떡 강조): "gâteaux de riz coréens 65 %"',
      basis: 'EU 1169/2011 제22조 · 부속서 VIII · 집행위 QUID 고시' });
    if (ctx.frozen) out.push({ id: 'fr_quick_frozen', title: '급속냉동(surgelé) 표시', required: true,
      label: '급속냉동 제품: 명칭에 "surgelé" 기재 · 소비자 보관 기간·보관 온도(또는 냉동고 등급) 기재 · "Ne pas recongeler après décongélation" 기재',
      note: '표기 예: "Gâteaux de riz coréens surgelés" · "À conserver à -18 °C ou moins." · "Ne pas recongeler après décongélation."',
      basis: '지침 89/108/EEC 제8조 · EU 1169/2011 부속서 VI Part A 1·2' });
  }
  // 2026-12-10(최유진, SFA 개정 브리핑 대조): SG는 2026-01-30부터 넣은 물도 원재료 목록에 적는다. 예외는 식품규정 5(4)(b)(iv) (A)~(D)뿐(SSO 현행본 원문 확인).
  // 넣은 물은 제품 관리 원재료 등록에 달려 있어 자료로 판정할 수 없으므로 담당자가 확인한다.
  if (country === 'sg') out.push({ id: 'sg_added_water', title: '넣은 물(added water) 표시', required: true,
  // 2026-12-12(담당자 선택: 안내안 2): 원재료에 물이 없어도 항상 띄우되(앱은 제조 중 넣은 물을 자료로 알 수 없음) 설명은 한 줄로 줄이고, 생략 예외 (A)~(D)는 note로 옮겼다.
    label: '제조 중 넣은 물: 원재료 줄에 물(water)을 투입 무게 순서로 기재(생략 예외는 +)',
    note: '생략 예외: (A) 물이 소금물·시럽·육수 등의 일부이고 그 원재료를 하위 원재료와 함께 기재 · (B) 제조 중 물 증발 · (C) 물이 완제품의 5% 미만(액체는 부피, 점성 식품은 무게) · (D) 건조 원재료를 말릴 때 뺀 만큼만 물로 복원 · 표기 예(쌀가루에 물을 넣어 찐 떡): "Rice flour, water, salt"',
    basis: '싱가포르 식품규정 5(4)(b)·(b)(iv) · SFA 개정 브리핑 자료 · SFA 라벨 가이드 (A)2(d)' });
  // 2026-12-13(담당자 요청): SG 알레르기 줄 [확인] — 식품규정 5(4)(ea) 8개 항목에 포함되는 원재료가 있으면 별도 기재.
  // 원문 확인: SSO 식품규정 5(4)(ea)·(b)(vii) · SFA 라벨 가이드(2025-11) (A)3 Table 2·"Contains" statement. 연체동물은 Table 2에 따라 (iv) 어류에 포함.
  // 2026-12-13(담당자 요청): 설명을 쉬운 말로 바꾸고 8개 항목을 접지 않고 본문에 늘 보이게 했다(note에는 표기 예만).
  // 같은 날 담당자 결정: SG는 별도 알레르기 줄("Contains:")을 그대로 둔다(원재료 줄 안 강조·한 줄 합치기는 FR만).
  if (country === 'sg') out.push({ id: 'sg_allergen_list', title: '과민반응 식품 표시 확인', required: true,
    label: '원재료 중 아래 8개 항목(밀·대두·우유 등)에 해당하는 것이 있으면'
      + ' · 원재료 줄: 무엇인지 알 수 있는 이름으로 적혀 있는지 확인(예: 땅콩기름은 "vegetable oil"이 아니라 "peanut oil", 대두 추출물은 "seasoning"이 아니라 "soybean extract")'
      + ' · Contains 줄: 그 알레르기 이름이 원재료 줄 바로 뒤에 적혀 있는지 확인(예: "Contains: soybean.")'
      + ' · 교차오염(같은 시설 등)은 Contains가 아니라 "May contain"으로만 표시'
      + ' · (i) 글루텐 함유 곡류: 밀·호밀·보리·귀리·스펠트와 그 교배종·가공품'
      + ' · (ii) 갑각류·그 가공품: 가재·새우·바닷가재·게'
      + ' · (iii) 알류·그 가공품: 닭·오리·칠면조·메추리·거위 등의 알'
      + ' · (iv) 어류·그 가공품: 굴·조개·가리비 등 연체동물 포함'
      + ' · (v) 땅콩·대두·그 가공품(groundnuts·soy·soya로 표기 가능)'
      + ' · (vi) 우유·유제품(유당 포함): 소·물소·염소젖'
      + ' · (vii) 견과류·그 가공품: 아몬드·헤이즐넛·호두·캐슈·피칸·브라질너트·피스타치오·마카다미아'
      + ' · (viii) 아황산류: 총 이산화황 10 mg/kg 이상',
    note: '묶음 이름 금지 근거: 식품규정 First Schedule의 묶음 이름(vegetable oil·emulsifier 등)은 알레르기 원재료에 쓸 수 없음 · 안내서 예: "peanut oil" 또는 "vegetable oil (from peanut)", "egg lecithin" 또는 "lecithin (from eggs)"',
    basis: '싱가포르 식품규정 5(4)(ea)·(b)(vii) · SFA 라벨 가이드 (A)3 Table 2' });
  // 2026-12-13(담당자 결정 — 원재료 확인에서 옮김): FR 알레르기 표시. 원문 확인(EUR-Lex 1169/2011 통합본, 영·불): 제21조 제1항, 부속서 II.
  //  원재료 목록이 있으면 별도 "Contient" 줄은 필요 없고, 원재료 줄에서 부속서 II 이름을 강조한다. 알레르기 줄에는 자발적 "Peut contenir"만 남는다.
  if (country === 'fr') out.push({ id: 'fr_allergen_emphasis', title: '알레르기 표시 확인', required: true,
    label: [
      '아래 14종에서 나온 원재료는 원재료 줄에 부속서 II 이름과 분명히 연결되게 기재(예: "sauce soja (soja, blé)")',
      '그 이름을 원재료 줄에서 굵게·밑줄로 강조(앱이 강조한 이름이 맞는지 확인)',
      '같은 알레르기 원료에서 나온 원재료가 여럿이면 각각 표시',
      '14종: 글루텐 함유 곡류(밀·호밀·보리·귀리·스펠트 등)·갑각류·알·어류·땅콩·대두·우유(유당 포함)·견과류 8종·셀러리·겨자·참깨·아황산류(섭취 상태에서 총 SO₂ 10 mg/kg 또는 10 mg/L 초과)·루핀·연체동물',
    ].join(' · '),
    note: '부속서 II 제외 예: 밀 원료 포도당 시럽(덱스트로스 포함)·말토덱스트린, 보리 원료 포도당 시럽, 증류주(에틸알코올 포함) 제조용 곡물, 완전 정제 대두유·대두 지방 · 견과류 8종: 아몬드·헤이즐넛·호두·캐슈·피칸·브라질너트·피스타치오·마카다미아',
    basis: 'EU 1169/2011 제21조 제1항 · 부속서 II' });
  // 2026-12-13(담당자 결정 — 회사 전성분표에 유기농 표시 없음): 유기 인증서가 없으면 유기농 표기를 뺀다.
  //  원문 확인: EU 2018/848 제30조 제2항·제5항(관보 원문) — 유기 규정에 맞지 않는 제품·원재료에 유기 용어 금지, 원재료 목록에만 쓰면 유기 원재료 비율 총합 표시.
  //  싱가포르 식품규정 9B(5)(SSO 현행본) — Codex GL 32-1999 6.3절에 맞는 인증 시스템의 유기 인증이 있을 때만 "organic".
  if (ctx.organic) out.push({ id: 'organic_terms', title: '유기농 표기', required: true,
    label: country === 'fr'
      ? '유기 표시 요건과 인증서를 확인할 수 없으면 "bio"와 "biologique"를 뺀다 · 일반 가공식품의 식품명 표시는 농산 원료 중량 기준 유기농 95% 이상 등 제30조 요건 확인 · 제5항 (b)·(c)에 해당하면 농산 원료 중 유기 원재료 비율 총합을 원재료 줄에 함께 기재'
      : 'Codex 유기 지침 GL 32-1999 6.3절을 충족하거나 실질적으로 준수해 당국이 인정한 제도의 유기농 인증서가 없으면 "Organic" 등 유기 표기를 뺀다',
    basis: country === 'fr' ? 'EU 2018/848 제30조 제2항·제5항' : '싱가포르 식품규정 9B(5)' });
  // 2026-12-13(원문 확인: EU 1169/2011 제26조 제3항·제2조 제2항 (q), 시행규칙 2018/775 제2·3조): FR 원산지 줄(Origine : Corée)을 표시하므로
  // 주원료 원산지가 한국과 다르면 주원료 원산지도 밝혀야 한다. 주원료 판단(50% 초과·제품명과 연결)과 실제 원산지는 담당자가 확인한다.
  if (country === 'fr') out.push({ id: 'fr_primary_origin', title: '주원료 원산지 표시', required: true,
    // 2026-12-13(담당자 결정): 주원료 판단과 문구는 담당자가 원산지 줄을 눌러 직접 넣는다(자동으로 붙이지 않음).
    label: '표시한 식품 원산지와 주원료 원산지가 다르면 주원료의 원산지 또는 서로 다르다는 문구를 같은 시야에 표시 · 식품 원산지가 문자로 표시되면 주원료 원산지 글자 x-height는 그 75% 이상 및 일반 글자 크기 기준 충족',
    note: '주원료는 완제품의 50% 초과 또는 소비자가 식품명과 통상 연결하고 대부분 함량 표시가 필요한 원재료 · 표기 예(원산지 줄): "Corée du Sud. Riz : États-Unis" · "Corée du Sud. Riz : hors UE" · "Corée du Sud. Le riz ne provient pas de Corée du Sud" · 주원료 원산지는 원재료 줄의 등록 원산지(예: Riz (États-Unis))로 확인',
    basis: 'EU 1169/2011 제26조 제3항 · 제2조 제2항 (q) · 시행규칙 2018/775 제2·3조' });
  out.push({ id: 'additive_statements', title: '첨가물 추가 표시 문구', required: true,
    label: country === 'fr'
      ? '감미료: 제품명에 "avec édulcorant(s)" 기재(당류도 넣었으면 "avec sucre(s) et édulcorant(s)") · 아스파탐: E번호로만 적었으면 "Contient de l’aspartame (source de phénylalanine)", 이름으로 적었으면 "Contient une source de phénylalanine" 기재 · 첨가한 폴리올 10% 초과: "Une consommation excessive peut avoir des effets laxatifs." 기재 · 보호 가스 포장: "conditionné sous atmosphère protectrice" 기재 · 색소 E110·E104·E122·E129·E102·E124: "(색소 이름 또는 E번호): peut avoir des effets indésirables sur l’activité et l’attention chez les enfants" 기재 · 감초(réglisse)·고카페인·식물 스테롤 등 부속서 III 다른 항목: 해당 원문 문구 기재'
      : '타르트라진: 원재료 줄에 "tartrazine" 또는 "colour (102)" 또는 동등한 표현으로 기재 · 아스파탐: "Phenylketonurics: Contains phenylalanine" 기재 · 로열젤리: 제품명 바로 뒤에 "WARNING — THIS PRODUCT MAY NOT BE SUITABLE FOR ASTHMA AND ALLERGY SUFFERERS." 기재 · 지정 감미료 음료·과일 통조림: 어린이 섭취 권고 문구 기재',
    basis: country === 'fr' ? 'EU 1169/2011 부속서 III · 규칙 1333/2008 부속서 V' : '싱가포르 식품규정 5(4)(c)·(f) · 151A · SFA 라벨 가이드 (C)3·7' });
  // 2026-12-13(담당자 결정): SG 로트 번호를 비웠을 때 입력 화면 체크박스 대신 라벨의 LOT 줄 [확인]에서 생략 조건을 확인한다.
  //  원문(싱가포르 식품규정 5(4)(da), 2026-01-30부터): 제조 공장과 생산 로트를 식별하는 표시(lot identification)가 있어야 한다.
  //  체크하면 빈 LOT 줄이 라벨에서 빠지고(label_workspace hidden_rows), 체크 전에는 빈 LOT 줄이 자리표시로 남아 출력·최종 저장이 막힌다(label_output.lot_omission_problem).
  //  로트 번호를 넣거나 이 확인을 체크해야 하므로 필수 확인(줄 옆 빨간 [확인])으로 보이되, 차단 사유 문장은 lot_omission_problem 하나로만 낸다(output_check_problems에서 제외, 중복 사유 방지).
  if (country === 'sg' && ctx.sg_lot_empty) out.push({ id: 'sg_lot_printed', title: 'LOT 식별 표시 생략', required: true,
    label: '제품 포장에 LOT 식별 표시가 이미 인쇄되어 있음 · 체크 시 빈 LOT 줄 라벨에서 제외',
    note: '예) 배치 번호, 생산 코드, 제조 공장과 생산 로트를 추적할 수 있는 날짜 표시',
    basis: '싱가포르 식품규정 5(4)(da)' });
  return out;
}
// 필수 확인 중 체크되지 않은 것 → "라벨 필수 사항 확인 필요"(최종 저장·실제 부착용 출력 차단) 사유.
// 2026-12-12(PR #59 리뷰 ①): 묶음(group)은 정확히 하나를 골라야 통과한다. 저장 데이터에 둘 이상 켜져 있으면(화면 라디오로는 생기지 않지만 예전 저장본·직접 수정 등)
// 다시 고를 때까지 막는다. 모순 상태에서 라벨 문구도 정하지 않는다(SG 영양정보 패널 유지 `sg_nip_omitted`, FR 기한 줄 보류 `fr_date_prefix`·label_output).
// 2026-12-13: 차단 사유를 다른 곳에서 내는 필수 확인(SG LOT — label_output.lot_omission_problem)은 여기서 사유를 또 만들지 않는다.
const problem_elsewhere: OutputCheckId[] = ['sg_lot_printed'];
export function output_check_problems(checks: OutputCheck[], state: Partial<Record<OutputCheckId, boolean>> | undefined): string[] {
  return pending_required(checks.filter(c => !problem_elsewhere.includes(c.id)), state);
}
// 2026-12-13(PR #59 리뷰 ③): 줄 옆 [확인 n] 표시에 쓰는 남은 필수 확인 수. 차단 사유 문장을 다른 곳에서 내는 확인(SG LOT)도 센다 —
//  output_check_problems로 세면 SG LOT 줄은 체크하기 전에도 0건이라 [확인됨]으로 보였다.
export function output_checks_left(checks: OutputCheck[], state: Partial<Record<OutputCheckId, boolean>> | undefined): number {
  return pending_required(checks, state).length;
}
function pending_required(checks: OutputCheck[], state: Partial<Record<OutputCheckId, boolean>> | undefined): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const c of checks.filter(c => c.required)) {
    if (c.group) {
      if (seen.has(c.group)) continue; seen.add(c.group);
      const on = checks.filter(o => o.group === c.group && state?.[o.id] === true).length;
      if (on === 0) out.push(`미리보기 [확인] 필요: ${c.title} · 근거: ${c.basis}`);
      else if (c.group === 'sg_nutrients') {
        if (state?.sg_claim_other) out.push('현재 영양표에서 지원하지 않는 필수 영양소가 있어 별도 양식 필요');
        else if (on > 1 && state?.sg_claim_basic) out.push('추가 항목 없음과 추가 영양소를 동시에 선택할 수 없음');
      } else if (on > 1) out.push(`미리보기 [확인] 다시 선택 필요: ${c.title} · 하나만 골라야 하는데 ${on}개가 선택됨 · 근거: ${c.basis}`);
    } else if (state?.[c.id] !== true) out.push(`미리보기 [확인] 필요: ${c.title} · 근거: ${c.basis}`);
  }
  return out;
}
// SG 영양정보 패널(PR #59 리뷰 ①): "표시 의무 없음"만 골랐을 때(있음과 동시 선택 아님)만 의무 없음으로 보고, 그때 [빼기]도 체크해야 패널을 뺀다.
// 모순 상태(둘 다 선택)는 의무 없음이 아니다 → 빼기 확인을 보이지 않고 패널을 유지한다(사유는 output_check_problems).
export const sg_nip_duty_none_only = (state: CheckState): boolean => state?.sg_nip_duty_none === true && state?.sg_nip_duty_yes !== true;
export const sg_nip_omit = (state: CheckState): boolean => sg_nip_duty_none_only(state) && state?.sg_nip_not_required === true;
// 2026-12-13(PR #59 리뷰 ②): SG에서 "표시 의무 있음"을 골랐으면 영양정보 패널이 필수다(뺄 수 없음). 수치를 낼 수 없어 패널이 확인 필요 자리표시로만 나오면
//  그 보류 이유를 최종 저장 차단 사유로 돌려준다(final_save_gate nutrition_required). "의무 없음"·고르기 전·둘 다 고른 모순 상태는 다른 확인이 막는다.
export const sg_nip_required_reasons = (state: CheckState, held_reasons: string[] | undefined): string[] =>
  sg_nip_duty_yes_only(state) ? [...(held_reasons ?? [])] : [];
// 묶음에서 하나를 고르면 같은 묶음의 다른 항목은 끈다(화면 라디오).
// 2026-12-12(최유진, PR #59 재검토 유정현):
// 묶음 선택이 바뀌면 그 선택에 딸린 확인을 지운다 → 다시 "의무 없음"을 골라도 [빼기]는 새로 체크해야 패널이 빠진다.
export const group_dependent_checks: Partial<Record<string, OutputCheckId[]>> = { sg_nip_duty: ['sg_nip_not_required', ...sg_claim_ids] };
export function pick_output_check(checks: OutputCheck[], state: CheckState, id: OutputCheckId, on: boolean): Partial<Record<OutputCheckId, boolean>> {
  const c = checks.find(x => x.id === id);
  const next: Partial<Record<OutputCheckId, boolean>> = { ...state, [id]: on };
  if (c?.group && on) for (const o of checks) {
    if (o.group !== c.group || o.id === id) continue;
    if (c.group !== 'sg_nutrients' || id === 'sg_claim_basic' || o.id === 'sg_claim_basic') next[o.id] = false;
  }
  if (c?.group && (state?.[id] === true) !== on) for (const d of group_dependent_checks[c.group] ?? []) next[d] = false;
  return next;
}
// 2026-12-11(최유진, 담당자 요청): 특정 라벨 줄의 문구를 보고 판단하는 확인은
// 미리보기 그 줄 옆 [확인] 표시에서 체크한다.
// 같은 날 담당자 요청: 왼쪽 "출력 전 확인" 목록을 없앴다 → 모든 확인이 미리보기 [확인]으로 간다.
//  - "해당 없음"(조리·보관 방법)·SG 영양정보 패널 생략도 그 줄(패널) 옆 [확인]에 붙는다.
//  - 체크해서 그 줄이 라벨에서 빠지면(또는 대상 줄이 아직 없으면) 제품명 줄 [확인]으로 옮겨 붙는다 → 다시 끌 수 있고 어느 확인도 화면에서 사라지지 않는다.
//  - 미리보기를 쓸 수 없으면(sheet_keys = null: 저장 당시 화면·입력 상태 확인 불가) panel로 돌려준다. 이때 저장·출력은 다른 사유로 막혀 있고, 남은 필수 확인은 최종 저장 차단 사유로 보인다.
export const check_row_keys: Partial<Record<OutputCheckId, string>> = {
  food_name: 'product_name', fr_quick_frozen: 'product_name', gluten_free_claim: 'product_name', sg_prohibited_claims: 'product_name', fr_prohibited_claims: 'product_name',
  sg_drained_weight: 'net_weight',
  compound_ingredients: 'ingredients', fr_quid: 'ingredients', additive_statements: 'ingredients', sg_added_water: 'ingredients', sg_ingredient_names: 'ingredients', fr_ingredient_names: 'ingredients',
  fr_date_ddm: 'expiry_date', fr_date_dlc: 'expiry_date', sg_date_mark: 'expiry_date', sg_date_standard: 'expiry_date',
  ...Object.fromEntries(sg_claim_ids.map(id => [id,'nutrition'])),
  sg_allergen_list: 'allergens', fr_allergen_emphasis: 'ingredients', organic_terms: 'ingredients', fr_primary_origin: 'origin',   // 2026-12-13: FR 알레르기는 원재료 줄 안 표시, SG는 별도 알레르기 줄
  sg_lot_printed: 'lot', na_instructions: 'instructions', na_storage: 'storage', sg_nip_not_required: 'nutrition', sg_nip_duty_none: 'nutrition', sg_nip_duty_yes: 'nutrition',
};
export const check_fallback_row = 'product_name';
// 2026-12-13(담당자 결정): 같은 제품·같은 수출국이면 개별포장과 외박스 라벨 내용이 입수·총중량만 빼고 같으므로,
//  한 포장에서 [확인]을 체크하거나 풀면 다른 포장에도 같게 반영한다(label_workspace pick_sheet_check, 처음 포장을 바꿀 때 carry_production).
//  포장마다 실물이나 조건이 다른 확인은 공유하지 않는다:
//  - na_storage: 개별포장(보관 조건에 따라 필수·조건부)과 외박스(늘 조건부)의 표시 조건·문구가 다르다.
//  - sg_lot_printed: 포장에 LOT 식별 표시가 인쇄되어 있는지는 포장 실물마다 다르다.
//  입수·총중량 줄에는 [확인]이 없다.
// SG 기한 글자 높이는 포장별로 적용 여부와 실제 인쇄 공간을 확인한다.
export const pack_specific_checks: OutputCheckId[] = ['na_storage', 'sg_lot_printed', 'sg_date_mark', 'sg_date_standard'];
export function shared_checks(state: CheckState): Partial<Record<OutputCheckId, boolean>> {
  const out: Partial<Record<OutputCheckId, boolean>> = { ...state };
  for (const id of pack_specific_checks) delete out[id];
  return out;
}
export function split_output_checks(checks: OutputCheck[], sheet_keys: string[] | null): { rows: Record<string, OutputCheck[]>; panel: OutputCheck[] } {
  const rows: Record<string, OutputCheck[]> = {}, panel: OutputCheck[] = [];
  const fallback = sheet_keys?.includes(check_fallback_row) ? check_fallback_row : sheet_keys?.[0];
  for (const c of checks) {
    const k = check_row_keys[c.id];
    const at = k && sheet_keys?.includes(k) ? k : fallback;
    if (at) (rows[at] ??= []).push(c); else panel.push(c);
  }
  return { rows, panel };
}
// FR 기한 문구: 담당자가 고른 EU 기한 종류. 고르기 전이면 null(기한 줄을 만들지 않음).
export function fr_date_prefix(state: CheckState): string | null {
  if (state?.fr_date_dlc === true && state?.fr_date_ddm === true) return null;   // 2026-12-12(PR #59 리뷰 ①): 둘 다 선택된 모순 상태는 고르기 전처럼 보류
  // 2026-12-13: 부속서 X(프랑스어판) 문구 «à consommer de préférence avant le …»·«à consommer jusqu’au …» 바로 뒤에 날짜 — 콜론을 뺐다.
  return state?.fr_date_dlc === true ? 'À consommer jusqu’au ' : state?.fr_date_ddm === true ? 'À consommer de préférence avant le ' : null;
}
// EU 1169/2011 제13조 제2항: 필수 표시 글자의 x-height 1.2 mm 이상. SG는 일반 최소 크기가 없다(2026-01-30 삭제).
// 2026-12-11(최유진, 담당자 판단): 가장 큰 면 80 cm² 미만 포장의 0.9 mm 완화(제13조 제3항)는 혜윰 포장에 해당 없어 쓰지 않는다 → FR은 늘 1.2 mm.
export function min_x_height_mm(country: LabelCountry): { mm: number; legal: boolean } {
  if (country === 'fr') return { mm: 1.2, legal: true };
  return { mm: 0.9, legal: false };
}

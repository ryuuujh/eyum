import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { DraftRow, LabelDraft } from './label_generator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { review_allergens, parse_cross_list, allergen_status_of } from './allergen_review.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { language_guess, english_storage_text, canonical_origin, is_unknown_value, country_code_exact } from './ai_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { registered_english_name, deterministic_allergen_row, free_text_source } from './ai_translation.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { component_order } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { local_name, group_name, allergen_term, find_term, name_variants, type AllergenGroup } from './allergen_terms.ts';

// 12/3 PM 결정(기존 "제품 관리 값은 초안에 자동 입력하지 않음" 규칙 변경):
// 빈 칸 대신 제품 관리 확인값 원문을 미리 채운다.
// - 대상 언어로 바로 쓸 수 있는 값(싱가포르 = 영어 원문)은 "자동 생성"(candidate)으로 넣는다.
// - 번역이 필요한 값(한국어 원문, 프랑스 라벨의 영어 원문)은 원문을 넣고 상태는 보류(pending) + source_fill.translate=true로 둔다.
//   보류 상태라 PDF 실제 부착용 출력은 계속 막힌다. 사용자가 고쳐 쓰면 "직접 수정"이 된다.
// - 확인됨 값만 쓴다. 이미 문구가 있는 줄(생산분·모의 번역 등)은 건드리지 않는다.
// - 보관·조리 방법은 개별포장 기준 값이라 외박스에는 채우지 않는다.
export type SourceFill = { field: string; language: 'ko' | 'en'; translate: boolean };

function confirmed_text(product: MappedProduct, key: string): string | null {
  const field = product.source.fields.find(f => f.key === key);
  // 12/10: '모름'·'미확인' 같은 값은 확인된 문구가 아니다(미확인 상태로 처리 — 라벨 문구·번역 대상에서 제외).
  return field?.status === 'confirmed' && field.usable && typeof field.raw === 'string' && field.raw.trim() && !is_unknown_value(field.raw) ? field.raw.trim() : null;
}
// 원재료: 구성품별 "구성품: 원재료(원산지), 원재료[하위 원재료]" 형태. 구성품 하나라도 원재료가 확인되지 않으면 채우지 않는다.
function ingredient_text(product: MappedProduct): string | null {
  if (!product.components.length || product.components.some(c => !c.ingredients_confirmed || !c.ingredients.length)) return null;
  const item = (i: Ingredient): string => `${i.name}${i.origin ? `(${i.origin})` : ''}${i.children.length ? `[${i.children.map(item).join(', ')}]` : ''}`;
  const parts = component_order(product.components).map(i => product.components[i]).map(c => `${c.name}: ${c.ingredients.map(item).join(', ')}`);   // 2026-12-13: 구성품은 무게 많은 순서
  return parts.join(' / ');
}
// 12/9(발견 사항 50): SG에서 모든 원재료(하위 원재료 포함)에 유효한 등록 영문명이 있고 원재료가 확인된 구성품이면, 외부 AI 없이 등록 영문명으로 원재료 후보를 만든다(AI가 꺼진 환경·공유 DB 연결 환경 포함).
// 구성품명·원산지는 한국어 그대로라 번역 필요(보류·미번역 표시)로 남고 최종 저장도 막힌다. 한국어가 남은 후보를 번역 완료로 처리하지 않는다. 일부라도 영문명이 없거나 유효하지 않으면 후보를 만들지 않는다(기존 한국어 원문 + 번역 필요).
// 원재료 순서·중첩·원산지·알레르기 등록값은 그대로이며, 조각별 한국어 뜻은 등록 한국어 원재료명이다("영문명과 한국어명이 같은 뜻인지는 AI로 확인된 것이 아님").
export function english_ingredient_candidate(product: MappedProduct): { text: string; parts: { start: number; end: number; ko: string }[]; emphasis: { start: number; end: number }[] } | null {
  if (!product.components.length || product.components.some(c => !c.ingredients_confirmed || !c.ingredients.length)) return null;
  const every = (items: Ingredient[]): boolean => items.every(i => registered_english_name(i, 'sg') !== null && every(i.children));
  if (!product.components.every(c => every(c.ingredients))) return null;
  let text = '';
  const parts: { start: number; end: number; ko: string }[] = [];
  const emphasis: { start: number; end: number }[] = [];   // 2026-12-13: 알레르기 이름 굵게·밑줄(원재료 줄 안 표시)
  const add = (value: string, ko: string) => { const start = text.length; text += value; parts.push({ start, end: text.length, ko }); };
  component_order(product.components).map(i => product.components[i]).forEach((c, i) => {   // 2026-12-13: 구성품은 무게 많은 순서
    if (i) text += ' / ';
    add(c.name, c.name); text += ': ';
    const render = (items: Ingredient[]) => items.forEach((item, k) => {
      if (k) text += ', ';
      add(registered_english_name(item, 'sg')!, `${item.name}
(제품 관리 등록 한국어명)`);
      // 2026-12-10(최유진, 2단계): 등록 알레르기 이름이 영문명에 없으면 덧붙인다(싱가포르 식품규정 5(4)(b)(vii)). 확인된 등록값만.
      const name_now = registered_english_name(item, 'sg')!, name_at = text.length - name_now.length;
      // 2026-12-13: 별도 Contains 줄이 없어져 원재료 줄이 유일한 표시 자리 → 알레르기 요약·저장 검사(allergen_summary)와 같은 기준(상태 확인됨 또는 상태 칸 없음)으로 맞춘다.
      const status = allergen_status_of(item);
      const allergen_names = status === 'confirmed' || status === null ? [...new Set(item.allergens.map(a => local_name(a, 'sg') ?? group_name.sg[allergen_term(a)?.group as AllergenGroup] ?? null).filter((x): x is string => Boolean(x)))] : [];
      const missing: string[] = [];
      for (const n of allergen_names) { const hit = name_variants(n).map(v => find_term(name_now, v)).find(Boolean) ?? null; if (hit) emphasis.push({ start: name_at + hit[0], end: name_at + hit[1] }); else missing.push(n); }
      if (missing.length) { text += ' ('; missing.forEach((n, k) => { if (k) text += ', '; const a = text.length; text += n; emphasis.push({ start: a, end: text.length }); }); text += ')'; }
      if (item.origin) { text += ' ('; add(canonical_origin(item.origin, 'sg') ?? item.origin, item.origin); text += ')'; }
      if (item.children.length) { text += ' ['; render(item.children); text += ']'; }
    });
    render(c.ingredients);
  });
  return { text, parts, emphasis };
}
// 알레르기: 등록된 직접 함유 후보와 교차접촉 등록 원문. 아무것도 없으면 "없음"으로 단정하지 않고 비워 둔다.
function allergen_text(product: MappedProduct, country: 'fr' | 'sg'): string | null {
  const review = review_allergens(product, country);
  // 12/4(PR #26 의견): 원재료가 확인되지 않은 구성품에서 나온 후보는 "함유"로 단정하지 않는다(라벨 검토 결과에서 '확인 필요').
  if (review.components.some(c => c.direct.some(a => !a.source_confirmed))) return null;
  const direct = [...new Set(review.components.flatMap(c => c.direct.map(a => a.raw)))];
  // 12/10: '미확인'·'모름'은 표시·번역 대상이 아니고, 알레르기 이름 목록은 현지어 문구로 따로 만든다(deterministic_allergen_row) → 여기에는 자유 문장만 남긴다.
  const cross = [...new Set(review.components.filter(c => c.cross_state === 'reported' && c.source_text && !is_unknown_value(c.source_text) && !parse_cross_list(c.source_text)).map(c => c.source_text as string))];
  const lines = [direct.length ? `함유: ${direct.join(', ')}` : '', cross.length ? `교차접촉: ${cross.join(' / ')}` : ''].filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}

// 12/3 PM 결정: 원산지는 제품 관리 완제품 제조국으로 표기한다(법적 원산지와 같은지는 기업 확인 필요).
// 아래 목록에 있는 나라만 현지어로 바꾸고, 없으면 한국어 원문 + 번역 필요로 둔다.
const country_names: Record<string, { fr: string; sg: string }> = {
  '대한민국': { fr: 'Corée du Sud', sg: 'Republic of Korea' }, '한국': { fr: 'Corée du Sud', sg: 'Republic of Korea' },
  '태국': { fr: 'Thaïlande', sg: 'Thailand' }, '베트남': { fr: 'Viêt Nam', sg: 'Vietnam' }, '중국': { fr: 'Chine', sg: 'China' },
  '일본': { fr: 'Japon', sg: 'Japan' }, '미국': { fr: 'États-Unis', sg: 'United States' },
};
const hangul = /[ㄱ-ㆎ가-힣]/;
// 12/10(최종 개발 마무리 1): 법적 원산지(완제품 제조국)가 영어·프랑스어로 등록돼 있어도(예: "Republic of Korea") 대상 국가 표기로 바꾼다. 예전에는 한글 이름("대한민국")만 변환돼
// 영어 등록값은 "번역 필요"로 남았고 원산지 줄은 AI 번역 대상도 아니라 계속 비어 있었다. 알려진 나라(ai_checks 국가 표)만 바꾸고, 모르는 나라는 임의로 만들지 않는다.
const country_display: Record<string, { fr: string; sg: string }> = {
  KR: { fr: 'Corée du Sud', sg: 'Republic of Korea' }, US: { fr: 'États-Unis', sg: 'United States' }, CN: { fr: 'Chine', sg: 'China' }, JP: { fr: 'Japon', sg: 'Japan' },
  VN: { fr: 'Viêt Nam', sg: 'Vietnam' }, TH: { fr: 'Thaïlande', sg: 'Thailand' }, AU: { fr: 'Australie', sg: 'Australia' }, NZ: { fr: 'Nouvelle-Zélande', sg: 'New Zealand' },
  CA: { fr: 'Canada', sg: 'Canada' }, BR: { fr: 'Brésil', sg: 'Brazil' }, FR: { fr: 'France', sg: 'France' }, DE: { fr: 'Allemagne', sg: 'Germany' }, IT: { fr: 'Italie', sg: 'Italy' },
  ES: { fr: 'Espagne', sg: 'Spain' }, GB: { fr: 'Royaume-Uni', sg: 'United Kingdom' }, NL: { fr: 'Pays-Bas', sg: 'Netherlands' }, SG: { fr: 'Singapour', sg: 'Singapore' },
  MY: { fr: 'Malaisie', sg: 'Malaysia' }, ID: { fr: 'Indonésie', sg: 'Indonesia' }, IN: { fr: 'Inde', sg: 'India' }, PH: { fr: 'Philippines', sg: 'Philippines' }, TW: { fr: 'Taïwan', sg: 'Taiwan' },
  MX: { fr: 'Mexique', sg: 'Mexico' }, AR: { fr: 'Argentine', sg: 'Argentina' }, CL: { fr: 'Chili', sg: 'Chile' }, PL: { fr: 'Pologne', sg: 'Poland' }, TR: { fr: 'Turquie', sg: 'Türkiye' },
};
function localized_origin(origin: string | null, country: 'fr' | 'sg'): string | null {
  if (!origin) return null;
  if (Object.hasOwn(country_names, origin)) return country_names[origin][country];
  const code = country_code_exact(origin);   // 이름 전체가 일치할 때만(부분 일치로 North Korea → Korea 같은 오변환 금지)
  return code && country_display[code] ? country_display[code][country] : null;
}

// 12/3 박진혁(제품 관리 담당 채주현 답변 반영): 외박스 입수량·순중량·총중량 자동 연동 준비.
// fields[]의 export.units_per_ctn·export.ctn_net_kg·export.ctn_gross_kg(usable·status 포함)가 packs.outer의 같은 값과 일치할 때만 쓴다.
// - 필드가 응답에 없으면(현재 ?for=라벨 응답) 채우지 않고 "제품 관리 반영 대기"로 둔다. 전체 응답을 따로 읽는 우회는 하지 않는다.
// - "해당 없음"은 숫자와 구분해 0이나 임의 값으로 바꾸지 않는다. 미확인·확인 필요·비정상 값·불일치는 채우지 않고 사유만 남긴다.
// - 순중량은 입수량 × 확인된 개별 내용량(g·kg)과 비교해 차이가 1%와 0.01 kg 중 큰 값을 넘으면 불일치로 본다.
//   이 허용 범위는 반올림을 감안한 자체 검토 기준이며 법적 허용 기준(표시 오차 규정)이 아니다.
// - 세 값 사이 교차 검사(총중량 ≥ 순중량, 순중량 ≈ 입수량 × 개별 내용량)가 하나라도 맞지 않으면 어느 값이 틀렸는지 알 수 없으므로
//   세 값 모두 채우지 않는다(일부만 검증된 것처럼 보이지 않게).
export type OuterKey = 'count' | 'net_weight' | 'gross';
export type OuterValue = { text: string | null; reason: string; field: string };
const outer_defs: Record<OuterKey, { field: string; pack: 'units_per_ctn' | 'net_kg' | 'gross_kg'; label: string }> = {
  count: { field: 'export.units_per_ctn', pack: 'units_per_ctn', label: '입수량' },
  net_weight: { field: 'export.ctn_net_kg', pack: 'net_kg', label: '외박스 순중량' },
  gross: { field: 'export.ctn_gross_kg', pack: 'gross_kg', label: '외박스 총중량' },
};
export function outer_values(product: MappedProduct, country: 'fr' | 'sg'): Record<OuterKey, OuterValue> {
  const kg = (n: number) => { const s = String(Math.round(n * 1000) / 1000); return `${country === 'fr' ? s.replace('.', ',') : s} kg`; };
  const read = (key: OuterKey): { value: number | null; reason: string } => {
    const def = outer_defs[key];
    const field = product.source.fields.find(f => f.key === def.field);
    if (!field) return { value: null, reason: '제품 관리 라벨 응답에 외박스 수치 미제공(export.units_per_ctn·ctn_net_kg·ctn_gross_kg) · 제품 관리 반영 대기' };
    if (field.status === 'not_applicable') return { value: null, reason: `제품 관리에서 ${def.label} 해당 없음으로 등록 · 외박스 표시 여부 확인 필요` };
    if (field.status !== 'confirmed' || !field.usable) return { value: null, reason: `제품 관리 ${def.label} ${field.status_label ?? '미확인'} · 제품 관리에서 확인 필요` };
    const raw = field.raw, packed = (product.packs.outer as Record<string, unknown>)[def.pack];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0 || (key === 'count' && !Number.isInteger(raw))) return { value: null, reason: `제품 관리 ${def.label} 값이 올바른 숫자가 아님 · 제품 관리에서 확인 필요` };
    if (packed !== raw) return { value: null, reason: `제품 관리 ${def.label} 필드값과 포장 정보(packs.outer.${def.pack}) 불일치 · 제품 관리에서 확인 필요` };
    return { value: raw, reason: '' };
  };
  const count = read('count'), net = read('net_weight'), gross = read('gross');
  let conflict = '';
  if (net.value !== null && gross.value !== null && gross.value < net.value) conflict = '제품 관리 외박스 총중량이 순중량보다 작음';
  const unit = product.net_content.confirmed as { value?: unknown; unit?: unknown } | null;
  if (!conflict && net.value !== null && count.value !== null && unit && typeof unit.value === 'number' && (unit.unit === 'g' || unit.unit === 'kg')) {
    const expected = count.value * unit.value / (unit.unit === 'g' ? 1000 : 1);
    if (Math.abs(net.value - expected) > Math.max(0.01, expected * 0.01)) conflict = `제품 관리 외박스 순중량 ${kg(net.value)}이 입수량 × 개별 내용량(${kg(expected)})과 불일치(자체 검토 허용 범위 1% 또는 0.01 kg 초과 · 법적 허용 기준 아님)`;
  }
  if (conflict) for (const v of [count, net, gross]) { v.value = null; v.reason = `${conflict} · 외박스 수치 전체 보류 · 제품 관리에서 확인 필요`; }
  const ok = '제품 관리 확인값 · 외박스 표시 기준 확인 필요';
  return {
    count: { field: outer_defs.count.field, text: count.value === null ? null : String(count.value), reason: count.value === null ? count.reason : ok },
    net_weight: { field: outer_defs.net_weight.field, text: net.value === null ? null : kg(net.value), reason: net.value === null ? net.reason : ok },
    gross: { field: outer_defs.gross.field, text: gross.value === null ? null : kg(gross.value), reason: gross.value === null ? gross.reason : ok },
  };
}
export function fill_from_product(product: MappedProduct, draft: LabelDraft): LabelDraft {
  const sg = draft.country === 'sg';
  const unit = draft.pack === 'unit';
  const name_en = confirmed_text(product, 'product.name_en');
  const storage_text = confirmed_text(product, 'product.storage_text');
  // 12/7: 제품 관리 "주의 문구"(product.caution_en). 확인됨 값만 쓰고(필드가 없거나 확인 전이면 채우지 않음), 라벨 탭에서 직접 입력·수정한 문구가 항상 우선한다(직접 수정 줄은 아래에서 건드리지 않음).
  // 입력 언어는 강제하지 않는다: 한글이 있으면 한국어, SG는 영어로 확실히 보일 때만 그대로 쓰고, 그 밖에는 번역 필요로 둔다.
  // 2026-12-12: 조리방법·주의 문구 원문은 free_text_source가 고른다(value_ko 기준 · ai_translation.ts와 같은 규칙).
  const caution = free_text_source(product, 'product.caution_en', draft.country);
  const cooking = free_text_source(product, 'product.cooking_en', draft.country);
  const manufacturer = confirmed_text(product, 'product.manufacturer_name');
  const origin = confirmed_text(product, 'product.finished_country');
  const origin_mapped = localized_origin(origin, draft.country);
  // ko: 등록된 한국어(제품명·제조국). 라벨 문구가 영어·프랑스어여도 "한국어 뜻"으로 보여 줄 수 있는 신뢰 가능한 대응 원문이다(없으면 만들지 않음).
  const sources: Record<string, { text: string | null; field: string; language: 'ko' | 'en'; ko?: string | null; from_value_ko?: boolean; translate?: boolean }> = {
    // 12/4(P): 등록 영문명이 있으면 그것을 우선(제품 관리 원본). 없으면 한글 제품명을 원문으로 두고 번역 필요로 표시한다(빈칸·임의 생성 금지).
    product_name: name_en ? { text: name_en, field: 'product.name_en', language: 'en', ko: typeof product.source.name_ko === 'string' && product.source.name_ko.trim() ? product.source.name_ko.trim() : null } : { text: typeof product.source.name_ko === 'string' && product.source.name_ko.trim() ? product.source.name_ko.trim() : null, field: 'product.name_ko', language: 'ko' },
    ingredients: { text: ingredient_text(product), field: 'components.ingredients', language: 'ko' },
    allergens: { text: allergen_text(product, draft.country), field: 'components.allergens·cross_contact', language: 'ko' },
    // 제조원은 이름만(주소는 회사 정보 저장 위치 미정). 한글이 있으면 번역 필요.
    precaution: { text: caution?.text ?? null, field: 'product.caution_en', language: caution?.language ?? 'ko', ko: caution?.ko ?? null, from_value_ko: caution?.from_value_ko, translate: caution?.translate },
    manufacturer: { text: manufacturer, field: 'product.manufacturer_name', language: manufacturer && !hangul.test(manufacturer) ? 'en' : 'ko' },
    origin: origin_mapped ? { text: origin_mapped, field: 'product.finished_country', language: 'en', ko: origin && hangul.test(origin) ? origin : null } : { text: origin, field: 'product.finished_country', language: 'ko' },
    ...(unit ? {
      // 12/8(38): 확인된 보관 방법이 이미 영어로 쓰인 짧은 문구면 영어 원문으로 본다(SG는 번역 없이 자동 생성, FR은 프랑스어 번역 필요). 한글이 섞인 문구·판별이 불확실한 문구는 기존처럼 한국어 원문 + 번역 필요.
      storage: { text: storage_text, field: 'product.storage_text', language: storage_text && english_storage_text(storage_text) ? 'en' as const : 'ko' as const },
    } : {}),
    // cooking_en은 영어 칸이지만 한글이 섞여 있으면 한국어 원문으로 본다(그대로 영어 라벨에 넣지 않음).
    // 2026-12-12(담당자 결정): 외박스에도 개별포장과 같은 조리 방법을 채운다(외박스가 소비자 판매 포장일 수 있음 · 운송용이면 미리보기에서 지우거나 고침).
    instructions: { text: cooking?.text ?? null, field: 'product.cooking_en', language: cooking?.language ?? 'en', ko: cooking?.ko ?? null, from_value_ko: cooking?.from_value_ko, translate: cooking?.translate },
  };
  const outer = unit ? null : outer_values(product, draft.country);
  const en_list = sg ? english_ingredient_candidate(product) : null;
  const rows = draft.rows.map((row): DraftRow => {
    if (en_list && row.key === 'ingredients' && row.status === 'pending' && !row.text.trim()) {
      return { ...row, text: en_list.text, meaning: ingredient_text(product), status: 'pending', reason: '제품 관리 등록 영문 원재료명으로 만든 후보(AI 없이) · 구성품명·원산지는 번역 필요 · 영문명과 한국어 등록명이 같은 뜻인지는 확인되지 않음',
        source_fill: { field: 'components.ingredients', language: 'ko', translate: true }, parts: en_list.parts, parts_for: en_list.text, emphasis: en_list.emphasis.length ? en_list.emphasis : undefined };
    }
    // 외박스 수치: 검증된 값만 채우고(자동 생성), 아니면 비운 채 보류하되 이유를 구체적으로 남긴다.
    if (outer && Object.hasOwn(outer, row.key) && row.status === 'pending' && !row.text.trim()) {
      const v = outer[row.key as OuterKey];
      return v.text ? { ...row, text: v.text, meaning: v.text, status: 'candidate', reason: v.reason, source_fill: { field: v.field, language: 'en', translate: false } } : { ...row, reason: v.reason };
    }
    // 12/10(3·8): 알레르기 줄은 AI 없이 만들 수 있으면(직접 함유 등록값 + 알레르기 이름 목록 교차접촉, 또는 원재료별 알레르기 상태가 모두 확인 완료) 여기서 현지어 문구로 만든다.
    if (row.key === 'allergens' && row.status === 'pending' && !row.text.trim()) { const det = deterministic_allergen_row(product, draft.country, row); if (det) return det; }
    const source = sources[row.key];
    if (!source?.text || row.text.trim() || row.status !== 'pending') return row;
    // 2026-12-13(유정현 추가 검증): 조리방법·주의 문구는 free_text_source의 판단(translate)을 그대로 따른다 — 예전에는 주의 문구만 언어를 확인해 외국어 조리방법이 SG 라벨에 원문 그대로 들어갔다.
    const ready = (sg && source.language === 'en' && source.translate !== true) || (row.key === 'origin' && Boolean(origin_mapped)) || (row.key === 'manufacturer' && source.language === 'en');
    return ready
      ? { ...row, text: source.text, meaning: source.ko ?? null, status: 'candidate', reason: `제품 관리 확인값(${source.field}) ${row.key === 'origin' ? '완제품 제조국 기준 · 법적 원산지 기업 확인 필요' : '원문 · 표시 기준 확인 필요'}`, source_fill: { field: source.field, language: source.language, translate: false } }
      : { ...row, text: source.text, meaning: source.language === 'ko' ? source.text : source.ko ?? null, status: 'pending', reason: `제품 관리 확인값(${source.field}) ${source.from_value_ko ? '한국어 값(value_ko, 영어 원문의 확인된 번역)' : source.language === 'ko' ? '한국어 원문' : source.translate && language_guess(source.text) !== 'en' ? '원문(영어로 보이지 않음 · 한국어 값 없음)' : '영어 원문'} · ${sg ? '영어' : '프랑스어'} 번역 필요`, source_fill: { field: source.field, language: source.language, translate: true } };
  });
  return { ...draft, rows };
}

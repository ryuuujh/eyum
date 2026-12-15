import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { component_order } from './component_ref.ts';

export type LabelCountry = 'fr' | 'sg';
export type LabelPack = 'unit' | 'outer';
export type DraftRow = { key: string; title: string; label_ko: string; text: string; meaning: string | null; status: 'candidate' | 'pending' | 'edited'; reason: string; mock_translation?: { source_field: string; source_text: string };
  allergen_source_key?: string;
  ingredient_source_key?: string;
  // 12/3: 제품 관리 원문으로 미리 채운 줄(source_fill.ts). translate=true면 번역 필요.
  source_fill?: { field: string; language: 'ko' | 'en'; translate: boolean };
  // 12/4: AI 번역 정보(원문·AI 역번역 구분 표시용)와 굵게 표시 위치(검증된 알레르기 분류로 화면 코드가 계산, AI 서식 아님).
  ai?: { source_text: string; source_lang: 'ko' | 'en'; back_ko: string; model: string; uncertain: boolean; note: string; checks?: number };
  emphasis?: { start: number; end: number }[];
  // 12/8(번역 2차): 현지어 문구의 AI 한국어 역번역. for_text = 이 역번역이 대응하는 정확한 표시 문구(문구가 바뀌면 for_text와 달라져 자동으로 무효). 번역문 자체는 바꾸지 않는다.
  back?: { for_text: string; ko: string; model: string; uncertain: boolean; note: string };
  // 원재료 줄의 조각별(구성품명·원재료·원산지) 한국어 뜻. parts_for = 조각이 대응하는 정확한 줄 문구(다르면 무효). start/end는 줄 문구의 글자 위치.
  parts?: { start: number; end: number; ko: string }[]; parts_for?: string };
export type LabelDraft = { key: string; source_signature: string; country: LabelCountry; pack: LabelPack; rows: DraftRow[]; edited: boolean; production_signature?: string };

// 12/10(최종 개발 마무리 9): 제품 관리의 보관·조리 문구는 개별포장 기준 값이다. 외박스에는 자동으로 옮기지 않고(다른 포장의 값을 임의로 확정하지 않음) 이유를 분명히 남긴다.
// 외박스에 필요하면 이 화면에서 직접 입력하고, 개별포장 값은 항목명 팝업의 "참고"에서 볼 수 있다. 외박스 보관·조리는 조건부 항목이라 비어 있어도 최종 저장을 막지 않는다.
const outer_unit_basis_reason = (kind: '보관'): string => `제품 관리의 ${kind} 문구는 개별포장 기준 값이라 외박스에 자동 적용하지 않음 · 외박스에 표시하려면 직접 입력(개별포장 값은 항목명 팝업의 참고에서 확인)`;
// 초안은 국가·제품·포장별로 격리한다. DB 저장이나 법적 승인으로 간주하지 않는다.
export function draft_key(product: MappedProduct, country: LabelCountry, pack: LabelPack): string {
  return JSON.stringify([product.source.item_id, product.source.code, country, pack]);
}
export function source_signature(product: MappedProduct): string { return JSON.stringify(product.source); }

// 알레르기 줄은 번역 전에도 현지어이거나 빈칸일 수 있다. 표시 문구로는 구분되지 않는
// 구성품·하위 원료별 근거와 확인 상태를 남겨 해당 줄의 재확인에만 사용한다.
export function allergen_source_key(product: MappedProduct): string {
  const ingredient = (item: Ingredient): unknown[] => [
    item.name, item.name_en, item.allergens, item.allergen_status, item.children.map(ingredient),
  ];
  return JSON.stringify(product.components.map(c => [
    c.id, c.name, c.ingredients_confirmed, c.ingredient_field?.status, c.ingredients.map(ingredient),
    c.cross_contact?.status, c.cross_contact?.usable, c.cross_contact?.raw,
  ]));
}

// 표시 순서와 원료 경로를 보존한다. 원재료 번역에는 직접 함유만 쓰고 교차접촉은 별도 줄에서 다룬다.
export function ingredient_source_key(product: MappedProduct, country: LabelCountry): string {
  const ingredient = (item: Ingredient): unknown[] => [
    item.name, country === 'sg' ? item.name_en : null, item.origin,
    item.allergens, item.allergen_status, item.children.map(ingredient),
  ];
  return JSON.stringify(component_order(product.components).map(index => {
    const c = product.components[index];
    return [c.id, c.name, c.ingredients_confirmed, c.ingredient_field?.status, c.ingredients.map(ingredient)];
  }));
}

const names = {
  product_name: ['Dénomination', 'Product name', '제품명'],
  // 2026-12-12(담당자 요청): SG 줄 제목 Net quantity → Net weight. 액체(mL·L)는 아래에서 Net volume.
  net_weight: ['Quantité nette', 'Net weight', '내용량'],
  count: ['Nombre d’unités', 'Units per carton', '입수량'],
  unit_quantity: ['Quantité par unité', 'Net quantity per unit', '개별 내용량'],
  gross: ['Poids brut', 'Gross weight', '총중량'],
  ingredients: ['Ingrédients', 'Ingredients', '원재료'],
  allergens: ['Allergènes', 'Allergens', '알레르기'],
  storage: ['Conservation', 'Storage', '보관 방법'],
  instructions: ['Mode d’emploi', 'Directions', '조리 방법'],
  precaution: ['Précautions', 'Precautions', '주의 문구'],
  production_date: ['Date de fabrication', 'Production date', '제조일'],
  expiry_date: ['Date de durabilité / limite de consommation', 'Date marking', '기한 표시'],
  lot: ['Lot', 'Lot number', 'LOT'],
  origin: ['Origine', 'Country of origin', '법적 원산지'],
  manufacturer: ['Fabricant', 'Manufacturer', '제조원'],
  exporter: ['Exportateur', 'Exporter', '수출자'],
  importer: ['Importateur', 'Importer', '수입자'],
  operator: ['Opérateur responsable', 'Responsible operator', '현지 책임사업자'],
  nutrition: ['Informations nutritionnelles', 'Nutrition information', '영양성분'],
} as const;
type RowKey = keyof typeof names;

export function generate_draft(product: MappedProduct, country: LabelCountry, pack: LabelPack): LabelDraft {
  const rows: DraftRow[] = [];
  function add(key: RowKey, value = '', meaning: string | null = null, reason = '원자료 및 국가별 적용 조건 확인 필요') {
    const n = names[key];
    const row: DraftRow = { key, title: n[country === 'fr' ? 0 : 1], label_ko: n[2], text: value, meaning, status: value ? 'candidate' : 'pending', reason };
    if (key === 'allergens') row.allergen_source_key = allergen_source_key(product);
    if (key === 'ingredients') row.ingredient_source_key = ingredient_source_key(product, country);
    rows.push(row);
  }
  const en = product.product_name.en;
  // 2026-12-10 최유진(4단계): 테스트 제품 한 개만 위한 고정 프랑스어 이름표(known_names)를 지웠다. FR 제품명은 AI 번역·직접 입력으로만 채운다.
  const name = typeof en === 'string' && country === 'sg' ? en : '';
  add('product_name', name, name ? product.product_name.ko : null, name ? '등록 제품명 기반 검토용 문구 · 법정 식품명 확인 필요' : '확인된 제품명 또는 현지어 번역 필요');
  const raw = product.net_content.confirmed;
  const amount = raw && typeof raw === 'object' && 'value' in raw && 'unit' in raw ? raw : null;
  const valid_amount = amount && typeof amount.value === 'number' && Number.isFinite(amount.value) && amount.value > 0 && typeof amount.unit === 'string' && ['g','kg','mL','L'].includes(amount.unit) && amount.value === product.packs.unit.net_content && amount.unit === product.packs.unit.net_unit;
  const quantity = valid_amount ? `${country === 'fr' ? String(amount.value).replace('.', ',') : amount.value} ${amount.unit}` : '';
  if (pack === 'outer') {
    add('count', '', null, '외박스 입수량 확인 상태 필요');
    add('unit_quantity', quantity, quantity || null, '개별 내용량 참고 · 외박스 표시 조건 확인 필요');
    add('net_weight', '', null, '외박스 순중량 및 입수량 확인 필요');
    add('gross', '', null, '외박스 총중량 확인 필요');
  } else add('net_weight', quantity, quantity || null, quantity ? '등록 내용량 후보 · 표시 기준 확인 필요' : '총 내용량 미확정 또는 등록값 불일치');
  // 액체 내용량(mL·L)에 "Net weight"를 붙이면 단위와 맞지 않아 SG는 "Net volume"으로 둔다.
  if (country === 'sg' && valid_amount && (amount.unit === 'mL' || amount.unit === 'L')) for (const r of rows) if (r.key === 'net_weight') r.title = 'Net volume';
  // 원재료 순서, 하위 구조, 첨가물 및 알레르기 법적 표기는 STEP 5에서 검증한다.
  add('ingredients', '', null, pack === 'outer' ? '외박스 전용 문안 및 표시 조건 확인 필요' : product.components.some(c => !c.ingredients_confirmed || !c.ingredients.length) || !product.components.length ? '원재료 확인 필요 — 전체 목록 출력 보류' : '원재료 순서·현지어·첨가물 검토 후 표시');
  add('allergens', '', null, '등록 후보와 교차접촉 및 완전성 별도 확인');
  const storage = product.fields.find(f => f.key === 'product.storage_condition');
  // 12/4 박진혁(PR #26 의견 3): 상세 보관 문구(storage_text)가 확인돼 있으면 "냉동" 정형 문구로 덮지 않는다.
  // 상세 원문은 source_fill이 채우고(번역 필요), AI 번역이 실패해도 정형 문구로 바꾸지 않는다. 보관 조건은 편집 팝업 비교 근거로 남는다.
  const storage_text = product.fields.find(f => f.key === 'product.storage_text');
  const has_storage_text = storage_text?.status === 'confirmed' && storage_text.usable && typeof storage_text.raw === 'string' && storage_text.raw.trim() !== '';
  if (pack === 'unit' && !has_storage_text && storage?.status === 'confirmed' && storage.usable && storage.raw === '냉동') {
    add('storage', country === 'fr' ? 'À conserver congelé.' : 'Keep frozen.', '냉동 보관', '등록 보관 조건 기반 후보 · 온도 및 상세 문구 확인 필요');
  } else add('storage', '', null, pack === 'outer' ? outer_unit_basis_reason('보관') : '보관 조건 또는 현지어 문구 확인 필요');
  // 제조국은 법적 원산지와 별개이므로 원산지 행에 자동 입력하지 않고, 확인된 제조국을 사유에 참고값으로만 남긴다.
  const country_made = typeof product.manufacturing_country === 'string' && product.manufacturing_country.trim() ? product.manufacturing_country : null;
  const origin_reason = country_made ? `제품 관리 완제품 제조국(확인됨): ${country_made} · 제조국은 법적 원산지와 별개 · 원산지 확인 후 입력 필요` : '법적 원산지 확인 필요 · 제품 관리 제조국 미확인';
  for (const key of ['instructions','precaution','production_date','expiry_date','lot','origin','manufacturer','exporter','importer','operator'] as const) {
    // 2026-12-12(담당자 결정 — 외박스에도 개별포장 조리 방법 자동 적용): 조리 방법은 제품(내용물)에 대한 문구라 외박스에도 같은 제품 관리 값을 채운다(source_fill). 보관 방법은 그대로 외박스 직접 입력.
    if (key === 'origin') add(key, '', null, origin_reason); else add(key);
  }
  add('nutrition', '', null, pack === 'outer' ? '외박스 영양표 적용 조건 확인 필요' : '국가별 영양표 및 기준량 검증 전 출력 보류');
  return { key: draft_key(product,country,pack), source_signature: source_signature(product), country, pack, rows, edited: false };
}
export function edit_draft(draft: LabelDraft, key: string, text: string): LabelDraft {
  if (!draft.rows.some(row => row.key === key && row.text !== text)) return draft;
  return { ...draft, edited: true, rows: draft.rows.map(row => row.key === key ? { ...row, text, meaning: null, mock_translation: undefined, source_fill: undefined, ai: undefined, back: undefined, parts: undefined, parts_for: undefined, emphasis: undefined, status: 'edited', reason: '사용자 수정 · 한국어 뜻 및 법적 표시 내용 재검토 필요' } : row) };
}
// 12/3 박진혁: 직접 고친 줄을 자동 생성 원본 줄로 되돌린다(문구·한국어 뜻·상태·사유 모두 원본 그대로).
// 원본과 같은 문구를 "직접 수정"으로 남기지 않기 위해 edit_draft 대신 쓴다. 다른 제품·원자료의 원본이면 바꾸지 않는다.
export function restore_row(draft: LabelDraft, original: LabelDraft, key: string): LabelDraft {
  const base = original.rows.find(row => row.key === key);
  if (!base || draft.key !== original.key || draft.source_signature !== original.source_signature || !draft.rows.some(row => row.key === key)) return draft;
  const rows = draft.rows.map(row => row.key === key ? { ...base } : row);
  return { ...draft, rows, edited: rows.some(row => row.status === 'edited') };
}
// 12/4(PR #26 추가 수정 K): 한 줄 복원 뒤 화면에 둘 초안. null이면 "직접 고친 초안 없음"(자동 초안으로 돌아감).
// 고친 줄이 하나도 남지 않아도 불러온 저장본(pinned)은 자동 초안으로 바꾸지 않는다 — 다른 줄의 AI 번역·역번역·강조·확인 상태가 사라지기 때문(AI 재호출도 하지 않음).
export function restored_entry(current: LabelDraft, original: LabelDraft, key: string, o: { pinned: boolean; carry_edited: boolean }): LabelDraft | null {
  const next = restore_row(current, original, key);
  return next.edited || o.carry_edited || o.pinned ? next : null;
}
// 12/3 PM 결정: 포장을 바꿀 때 다른 포장 초안에서 직접 고친 문구를 이어받는다.
// 두 포장에 같은 뜻으로 쓰이는 줄만 옮긴다. 내용량·보관·조리·영양처럼 포장마다 기준이 다른 줄과 생산분 입력에서 오는 줄은 옮기지 않는다.
export const shared_row_keys = ['product_name', 'ingredients', 'allergens', 'precaution', 'origin', 'manufacturer'] as const;
export function carry_edits(from: LabelDraft, to: LabelDraft): LabelDraft {
  if (from.key === to.key || from.country !== to.country || from.source_signature !== to.source_signature) return to;
  const keys = new Set<string>(shared_row_keys);
  // 12/7: 주의 문구는 번역 결과(ai)·확정 표시(source_fill)도 함께 이어받는다. 그렇지 않으면 번역문이 "원문 없는 직접 입력"으로 보인다.
  return from.rows.reduce((draft, row) => {
    if (row.status !== 'edited' || !keys.has(row.key)) return draft;
    const next = edit_draft(draft, row.key, row.text);
    return row.key === 'precaution' && (row.ai || row.source_fill) ? { ...next, rows: next.rows.map(r => r.key === row.key ? { ...r, ai: row.ai, source_fill: row.source_fill, meaning: row.meaning, reason: row.reason } : r) } : next;
  }, to);
}
// 기존 초안이 존재하면 사용자 승인 전에는 재생성하지 않는다.
export function replace_draft(current: LabelDraft | undefined, next: LabelDraft, approved: boolean): LabelDraft {
  return current && !approved ? current : next;
}

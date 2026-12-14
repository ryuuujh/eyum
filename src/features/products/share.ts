// [공용] 다른 탭(규제 · 라벨 · 서류)이 제품 정보를 가져가는 곳 (Claude)
// 규칙: 칸마다 값 + 확인 상태를 같이 준다. 확인 안 된 값은 "추가 확인 필요"로 보여 주고 판정에 쓰지 말 것.
// 다른 탭은 DB 표를 직접 읽지 말고 이 함수(또는 /api/products/[code])만 쓴다. 표 구조가 바뀌어도 여기만 고치면 된다.
import 'server-only';
import { LABEL_ADDRESS_ITEMS, LABEL_ITEMS, LABEL_PACK_LABEL, NUTRIENT_KEYS, STATUS_LABEL, WAIT_REASON_LABEL, type FieldStatus, type FieldStatusValue, type Ingredient, type LabelItemKey, type Nutrition, type LabelPackLevel, type WaitReason } from '@/features/products/types';
import { get_product_detail, get_products, type ProductDetail } from './data';
import { build_detail_view } from './view';
import { calc_nutrition, type NutritionResult } from './nutrition';
import { COMPONENT_FIELDS, EXPORT_FIELDS, is_rice_cake, type UseTab } from './fields';
import { FOOD_DOC_KEYS, type DocKey } from './doc_keys';
import { ko_original_of, ko_text_of } from './ko_text';

export type SharedField = {
  key: string;                 // 'product.name_en' · 'component.<구성품 ID>.ingredients' · 'export.hs6' (구성품 칸 key는 이름이 아니라 구성품 ID. 같은 이름 구성품을 구별하려고 12/4부터 ID 사용)
  scope: 'product' | 'component' | 'export';
  component_id?: string;
  component: string | null;    // 구성품 칸이면 구성품 이름
  field: string;               // DB 칸 이름 (field_status.field_key)
  doc_key: DocKey | null;      // 서류 탭 공통 이름 (제품 · 부속물품이 같음, doc_keys.ts). 서류에 안 쓰는 칸은 null
  label: string;               // 화면 이름
  value: string | null;        // 보여 줄 값 (화면용 글자, 예: "1902.30" · "166g" · "150 × 90 × 60 mm"). 없으면 null
  value_ko?: string | null;    // 12/11 조리방법 · 주의 문구만: 한국어 값 (원문이 한국어면 그대로, 영어면 저장된 AI 번역). 번역 전이면 null. 라벨 탭은 이 값에서 외국어로 번역
  raw: unknown;                // 계산용 원값 (숫자, HS는 숫자만 "190230", 묶은 칸은 { w, d, h, unit } 객체). 없으면 null
  status: FieldStatusValue;    // confirmed · needs_check · missing · on_hold · not_applicable
  status_label: string;
  usable: boolean;             // 판정에 써도 되는 값인지 (확인됨 또는 해당 없음)
  wait_reason: WaitReason | null;
  wait_label: string | null;   // 제조사에 확인 중 · 아직 정하지 않음 · 모름
  note: string | null;         // 확인할 점 (AI 근거 등)
  uses: UseTab[];
};

// allergen_status (12/9 라벨 요청): 이 원재료 줄의 알레르기를 사람이 확인했는지. confirmed = 적힌 알레르기 확인, not_applicable = 알레르기 없음 확인,
// needs_check = 확인 뒤 원재료가 바뀜(또는 누가 확인했는지 모르는 옛 값), missing = 아직 확인 안 함. confirmed · not_applicable만 확정으로 쓴다
export type SharedIngredient = { name: string; name_en: string | null; origin: string | null; is_organic: boolean; is_additive: boolean; additive_function: string | null; ins_no: string | null; allergens: string[];
  allergen_status: 'confirmed' | 'not_applicable' | 'needs_check' | 'missing'; labeled_pct: number | null; pct_basis: string | null; children: SharedIngredient[] };

export type SharedProduct = {
  item_type: 'food';           // 서류 탭이 제품 · 부속물품을 같은 코드로 읽을 때 구분용 (부속물품은 'accessory')
  item_id: string;             // products.id
  code: string;
  name_ko: string;
  updated_at: string | null;
  label_source_revision?: string | null;
  shared_percentage_ids?: string[];
  for: UseTab | null;          // 어느 탭용으로 걸렀는지 (null = 전체)
  external: boolean;           // true면 내부용 칸(단가 등)과 비공개 제조사 이름을 뺌
  summary: { total: number; usable: number; needs_check: number; missing: number };
  fields: SharedField[];
  // 포장 문구와 동물성 원료는 내부 라벨 대조에만 쓴다. 포장에 실제로 남는지 별도 확인한다.
  claims?: string | null;
  // amount × quantity = 제품에 들어가는 양 (예: 떡 100 g × 2봉). nutrition = 성적서 · 라벨에 적힌 원본 값 그대로 (basis 기준)
  components: { id?: string; name: string; amount: number; unit: string; quantity: number; ingredients: SharedIngredient[];
    animal_ingredient?: '있음' | '없음' | '미확인'; animal_ingredient_detail?: string | null; animal_ingredient_status?: FieldStatusValue;
    nutrition: { basis: '100g' | '100mL'; values: Partial<Record<keyof Nutrition, number | null>>; source: string | null } | null }[];
  nutrition: NutritionResult;  // 계산값: 구성품 원본 × 양을 더한 값 (소수 둘째 자리 · kJ 정수까지만 정리, 국가별 반올림 전). 100g당은 실중량을 모르면 null = 보류
  servings_per_pack?: number | null; // 내부 라벨 조회에서 perServing 계산에 실제로 사용한 분모
  serving_measure?: { value:number; unit:'g'|'mL' }; // 내부 대조용. 1회 제공량의 자유 문구는 전달하지 않는다.
  nutrition_items: { key: keyof Nutrition; label_ko: string; label_en: string; unit: string }[];   // 영양성분 항목명 · 단위 (원본과 계산값이 같은 키를 씀)
  packs: SharedPacks;          // 개별포장 · 외박스 숫자 모음 (CI · PL · 라벨 계산용)
  label_texts: SharedLabelText[];   // 기존 라벨 문구 (원문 그대로). external=1이면 주소가 있는 항목(제조원 · 수출자 · 수입자)은 뺌
};

export type SharedPacks = {
  unit: { net_content: number | null; net_unit: string | null; gross_g: number | null; size_mm: { w: number | null; d: number | null; h: number | null } | null; label_area_mm: { w: number | null; h: number | null } | null };
  outer: { units_per_ctn: number | null; net_kg: number | null; gross_kg: number | null; size_cm: { l: number | null; w: number | null; h: number | null } | null; label_area_mm: { w: number | null; h: number | null } | null };
  pallet: { l_cm: number | null; w_cm: number | null; h_cm: number | null; layers: number | null; ctn_count: number | null; weight_kg: number | null };   // h_cm · weight_kg 12/11 추가 (팔레트 자체 높이 · 무게, 빈 팔레트)
};

export type SharedLabelText = { language: string; pack_level: LabelPackLevel; pack_label: string; item_key: LabelItemKey; item_label: string; text: string; source: string | null };

function allergen_status_of(i: Ingredient, statuses: FieldStatus[]): SharedIngredient['allergen_status'] {
  const row = statuses.find((r) => r.entity_type === 'ingredient' && r.entity_id === i.id && r.field_key === 'allergens');
  if (row?.status === 'confirmed' || row?.status === 'not_applicable' || row?.status === 'needs_check') return row.status;
  // 상태 줄이 없으면 field_status 공통 규칙: 값이 있으면 확인 필요, 없으면 비어 있음 (보류도 확정 아님 → 확인 필요)
  return row?.status === 'on_hold' || i.allergens.length ? 'needs_check' : 'missing';
}

function tree(list: Ingredient[], statuses: FieldStatus[], parent: string | null = null): SharedIngredient[] {
  return list.filter((i) => i.parent_id === parent).sort((a, b) => a.seq - b.seq).map((i) => ({
    name: i.name, name_en: i.name_en ?? null, origin: i.origin, is_organic: i.is_organic, is_additive: i.is_additive, additive_function: i.additive_function, ins_no: i.ins_no,
    allergens: i.allergens, allergen_status: allergen_status_of(i, statuses), labeled_pct: i.labeled_pct, pct_basis: i.pct_basis, children: tree(list, statuses, i.id),
  }));
}

const KO_FIELD_KEY: Record<string, 'cooking' | 'caution'> = { cooking_en: 'cooking', caution_en: 'caution' };

// '1컵(110g)' 등 명백한 단일 수량만 추출한다. 개수만 있거나 조제 조건·범위가 적힌 문구는 추정하지 않는다.
function label_serving(product: ProductDetail['product']) {
  const servings_per_pack=product.servings_per_pack;
  const count=servings_per_pack==null?{}:{servings_per_pack};
  const text=product.serving_desc?.normalize('NFKC').toLowerCase().trim()??'';
  const amount=text.replace(/^(?:1\s*(?:회(?:\s*제공량|분량|분)?|인분|컵|봉|팩|포|개)|serving\s*size)\s*[:=]?\s*/,'');
  const pair=(amount.startsWith('(')&&amount.endsWith(')')?amount.slice(1,-1):amount).trim().match(/^(\d+(?:\.\d+)?|\.\d+)\s*(kg|g|ml|l)$/);
  if(!pair) return count;
  const value=Number(pair[1]) * (['kg','l'].includes(pair[2])?1000:1);
  const unit:'mL'|'g'=['ml','l'].includes(pair[2])?'mL':'g';
  return value>0 && Number.isFinite(value)?{...count,serving_measure:{value,unit}}:count;
}

export function to_shared(d: ProductDetail, opt: { for?: UseTab | null; external?: boolean } = {}): SharedProduct {
  const tab = opt.for ?? null;
  const external = !!opt.external;
  const internal_label = tab === '라벨' && !external;
  const view = build_detail_view(d);
  // 이전 DB 행도 다른 제품의 표시값으로 승인하지 않는다. 편집 원본은 그대로 두고 공유 응답만 보류한다.
  const held = new Set(d.shared_percentage_ids);
  const ingredients = held.size ? d.ingredients.map(i => held.has(i.component_id) && i.pct_basis === '완제품 기준'
    ? { ...i, labeled_pct: null, pct_basis: null } : i) : d.ingredients;
  const comp_by_id = new Map(d.components.map((pc) => [pc.component.id, pc.component]));
  const export_keys = new Set(EXPORT_FIELDS.map((f) => f.key));

  const food_type_status = new Map<string, string>();
  const animal_status = new Map<string, FieldStatusValue>();
  for (const sec of view.info) for (const t of sec.items) {
    const [e, id, fld] = t.key.split(':');
    if (e === 'component' && fld === 'food_type_kr') food_type_status.set(id, t.status);
    if (internal_label && e === 'component' && fld === 'animal_ingredient') animal_status.set(id, t.status);
  }

  const fields: SharedField[] = [];
  for (const sec of view.info) {
    for (const t of sec.items) {
      const [entity, id, field] = t.key.split(':');
      if (tab && !t.def.uses.includes(tab)) continue;
      if (external && t.def.internal) continue;
      const comp = entity === 'component' ? comp_by_id.get(id) : undefined;
      const scope: SharedField['scope'] = entity === 'component' ? 'component' : export_keys.has(field) ? 'export' : 'product';
      let value = t.value;
      if (external && comp && field === 'manufacturer_name' && comp.manufacturer_public !== true) value = null;
      // 12/13: 제품 관리는 한국어로 저장하지만 다른 탭에는 전과 같이 원문(영어면 영어)을 value로, 한국어를 value_ko로 준다
      const ko_key = scope === 'product' && value != null ? KO_FIELD_KEY[field] : undefined;
      const original = ko_key ? ko_original_of(d.product, ko_key) : null;
      const raw = original != null && original !== value ? original : t.raw;
      if (original != null) value = original;
      const reason = (t.row?.wait_reason ?? null) as WaitReason | null;
      fields.push({
        key: comp ? `component.${id}.${field}` : `${scope}.${field}`,
        scope, ...(comp ? { component_id: id } : {}), component: comp?.name ?? null, field, doc_key: comp ? null : FOOD_DOC_KEYS[field] ?? null, label: t.def.label, value,
        ...(scope === 'product' && field in KO_FIELD_KEY ? { value_ko: value == null ? null : ko_text_of(d.product, KO_FIELD_KEY[field])?.text ?? null } : {}),
        raw: value == null ? null : raw,
        status: t.status, status_label: STATUS_LABEL[t.status],
        usable: t.status === 'confirmed' || t.status === 'not_applicable',
        wait_reason: reason, wait_label: reason ? WAIT_REASON_LABEL[reason] : null,
        note: field === 'unit_price' ? null : t.row?.note ?? null, uses: t.def.uses,
      });
    }
  }
  // 떡이 아닌 구성품은 증숙 여부를 묻지 않으므로 규제 탭에는 '해당 없음'(바로 쓸 수 있는 값)으로 넘긴다.
  // 식품유형이 비어 있는 구성품은 아직 떡인지 모르므로 넘기지 않는다 (식품유형 할 일이 먼저)
  const steamed_def = COMPONENT_FIELDS.find((x) => x.key === 'steamed')!;
  if (!tab || steamed_def.uses.includes(tab)) {
    for (const pc of d.components) {
      const c = pc.component;
      if (!c.food_type_kr?.trim() || is_rice_cake(c.food_type_kr)) continue;
      // 식품유형이 확인됨일 때만 '떡이 아니다'라고 말할 수 있다 (보류 · 확인 필요 · 미확인이면 넘기지 않음)
      if (food_type_status.get(c.id) !== 'confirmed') continue;
      fields.push({
        key: `component.${c.id}.steamed`, scope: 'component', component_id: c.id, component: c.name, field: 'steamed', doc_key: null,
        label: steamed_def.label, value: '해당 없음', raw: null, status: 'not_applicable', status_label: STATUS_LABEL.not_applicable,
        usable: true, wait_reason: null, wait_label: null, note: '떡이 아닌 구성품이라 묻지 않음', uses: steamed_def.uses,
      });
    }
  }
  return {
    item_type: 'food', item_id: d.product.id,
    ...(internal_label && d.label_source_revision !== undefined ? { label_source_revision: d.label_source_revision } : {}),
    code: d.product.code, name_ko: d.product.name_ko, updated_at: (d.product as unknown as { updated_at?: string }).updated_at ?? null,
    for: tab, external,
    summary: {
      total: fields.length,
      usable: fields.filter((f) => f.usable).length,
      needs_check: fields.filter((f) => f.status === 'needs_check').length,
      missing: fields.filter((f) => f.status === 'missing' || f.status === 'on_hold').length,
    },
    fields,
    components: d.components.map((pc) => ({
      id: pc.component.id, name: pc.component.name, amount: pc.amount, unit: pc.unit, quantity: pc.quantity,
      ...(internal_label ? {
        animal_ingredient: pc.component.animal_ingredient ?? '미확인',
        animal_ingredient_detail: pc.component.animal_ingredient_detail ?? null,
        animal_ingredient_status: animal_status.get(pc.component.id) ?? 'missing',
      } : {}),
      ingredients: tree(ingredients.filter((i) => i.component_id === pc.component.id), d.statuses),
      nutrition: pc.nutrition ? { basis: pc.component.nutrition_basis, values: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, pc.nutrition![k] != null && pc.nutrition![k]! >= 0 ? pc.nutrition![k] : null])), source: pc.component.nutrition_source } : null,
    })),
    nutrition: calc_nutrition(d.components, d.product.servings_per_pack),
    ...(internal_label ? { ...label_serving(d.product), claims: d.product.claims ?? null } : {}),
    ...(internal_label && held.size ? { shared_percentage_ids: [...held].sort() } : {}),
    nutrition_items: NUTRITION_ITEMS,
    packs: packs_of(d),
    label_texts: d.labelTexts
      .filter((x) => !(external && LABEL_ADDRESS_ITEMS.includes(x.item_key)))
      .filter(() => !tab || tab === '라벨' || tab === '서류')
      .map((x) => ({ language: x.language, pack_level: x.pack_level, pack_label: LABEL_PACK_LABEL[x.pack_level], item_key: x.item_key,
        item_label: LABEL_ITEMS[x.item_key], text: x.text, source: x.source })),
  };
}

const NUTRITION_ITEMS: SharedProduct['nutrition_items'] = [
  { key: 'kcal', label_ko: '열량', label_en: 'Energy', unit: 'kcal' },
  { key: 'sodium_mg', label_ko: '나트륨', label_en: 'Sodium', unit: 'mg' },
  { key: 'carb_g', label_ko: '탄수화물', label_en: 'Carbohydrate', unit: 'g' },
  { key: 'sugar_g', label_ko: '당류', label_en: 'Sugars', unit: 'g' },
  { key: 'fat_g', label_ko: '지방', label_en: 'Fat', unit: 'g' },
  { key: 'sat_fat_g', label_ko: '포화지방', label_en: 'Saturated fat', unit: 'g' },
  { key: 'trans_fat_g', label_ko: '트랜스지방', label_en: 'Trans fat', unit: 'g' },
  { key: 'cholesterol_mg', label_ko: '콜레스테롤', label_en: 'Cholesterol', unit: 'mg' },
  { key: 'protein_g', label_ko: '단백질', label_en: 'Protein', unit: 'g' },
  { key: 'fiber_g', label_ko: '식이섬유', label_en: 'Dietary fibre', unit: 'g' },
];

const n = (v: unknown) => (v == null || v === '' ? null : Number(v));
const obj = <T extends Record<string, number | null>>(o: T) => (Object.values(o).every((v) => v == null) ? null : o);

function packs_of(d: ProductDetail): SharedPacks {
  const p = d.product; const e = d.exportInfo;
  return {
    unit: {
      net_content: n(p.net_content_value), net_unit: p.net_content_unit, gross_g: n(e?.unit_gross_g),
      size_mm: obj({ w: n(p.pack_w_mm), d: n(p.pack_d_mm), h: n(p.pack_h_mm) }),
      label_area_mm: obj({ w: n(p.label_w_mm), h: n(p.label_h_mm) }),
    },
    outer: {
      units_per_ctn: n(e?.units_per_ctn), net_kg: n(e?.ctn_net_kg), gross_kg: n(e?.ctn_gross_kg),
      size_cm: obj({ l: n(e?.ctn_l_cm), w: n(e?.ctn_w_cm), h: n(e?.ctn_h_cm) }),
      label_area_mm: obj({ w: n(p.outer_label_w_mm), h: n(p.outer_label_h_mm) }),
    },
    pallet: { l_cm: n(e?.pallet_l_cm), w_cm: n(e?.pallet_w_cm), h_cm: n(e?.pallet_h_cm), layers: n(e?.pallet_layers), ctn_count: n(e?.pallet_ctn_count), weight_kg: n(e?.pallet_kg) },
  };
}

/** 다른 탭용: 제품 하나 (없으면 null) */
export async function get_shared_product(code: string, opt: { for?: UseTab | null; external?: boolean } = {}) {
  const d = await get_product_detail(code, { label_revision: opt.for === '라벨' && !opt.external });
  return d ? to_shared(d, opt) : null;
}

/** 다른 탭용: 제품 고르기 목록. selected: true면 "수출할 제품"으로 체크한 것만 (없으면 빈 목록 → "선택된 제품이 없습니다") */
export async function list_shared_products(opt: { selected?: boolean } = {}) {
  return (await get_products(opt)).map((p) => ({ item_type: 'food' as const, item_id: p.id, code: p.code, name_ko: p.name_ko, status: p.status, export_selected: p.export_selected }));
}

export const USE_TABS: UseTab[] = ['규제', '라벨', '서류'];

import { decimal_value, EXPORT_NUM, PRODUCT_NUMBER_LABELS, type CompForm, type ProductForm } from './form';
import { COMPONENT_FIELDS, COMPOSITE_FIELDS, EXPORT_FIELDS, PRODUCT_FIELDS } from './fields';

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const same_number = (a: unknown, b: unknown) =>
  equal(a, b) || (typeof a === 'string' && typeof b === 'string' && decimal_value(a) === decimal_value(b));
const same_quantity_and_unit = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) && same_number(a[0], b[0]) && equal(a[1], b[1]);
const describe = (value: unknown) => value == null || value === '' ? '빈칸' : String(value).slice(0, 120);
const field_labels = new Map([...COMPONENT_FIELDS, ...PRODUCT_FIELDS, ...EXPORT_FIELDS].map(({ key, label }) => [key, label]));
const extra_labels: Record<string, string> = {
  ingredient_percentages: '원재료 표시 함량',
  amount: '구성품 양', quantity: '개수', material: '재질', separable: '분리 여부',
  kcal: '열량', sodium_mg: '나트륨', carb_g: '탄수화물', sugar_g: '당류', fat_g: '지방',
  sat_fat_g: '포화지방', trans_fat_g: '트랜스지방', cholesterol_mg: '콜레스테롤', protein_g: '단백질', fiber_g: '식이섬유',
  // 12/12: 충돌 안내에 칸 이름 대신 영문 키(pallet_kg)가 보이던 것. 묶어서 보여 주는 칸의 낱칸 이름
  name_ko: '제품명', net_content_unit: '내용량 단위', net_content_note: '내용량 설명', serving_desc: '1회 제공량', servings_per_pack: '포장당 제공 횟수', claims: '강조 표시',
  pack_w_mm: '포장 가로', pack_d_mm: '포장 세로', pack_h_mm: '포장 높이', label_w_mm: '라벨 가로', label_h_mm: '라벨 세로', outer_label_w_mm: '외박스 라벨 가로', outer_label_h_mm: '외박스 라벨 세로',
  unit_price: '단가', currency: '통화', ctn_l_cm: 'CTN 가로', ctn_w_cm: 'CTN 세로', ctn_h_cm: 'CTN 높이',
  pallet_l_cm: '팔레트 가로', pallet_w_cm: '팔레트 세로', pallet_layers: '팔레트 단수', pallet_h_cm: '팔레트 자체 높이', pallet_kg: '팔레트 자체 무게',
  name: '이름', unit: '단위', extra_nutrition: '추가 영양성분', manufacturer_public: '제조원 공개', animal_ingredient_detail: '동물성 원료 내용', allergen_checks: '원재료별 알레르기',
};

/**
 * on_conflict: 같은 칸을 둘 다 바꿨을 때 합친 폼에 넣을 값. 'latest'(기본)는 최신 저장값, 'mine'은 내 입력 (12/12 충돌 안내의 [내 값으로 저장]).
 * 어느 쪽이든 충돌 목록은 똑같이 돌려준다.
 */
export function merge_product_edits(base: ProductForm, edited: ProductForm, latest: ProductForm, on_conflict: 'latest' | 'mine' = 'latest', shown?: ReadonlySet<string>) {
  const conflicts: string[] = [];
  // 칸 값이 아닌 충돌(구성품 삭제 · 같은 이름 추가 · 확인하는 사이 바뀐 값)은 내 값으로 덮어쓸 수 없다
  let overridable = true;
  const conflict_details: string[] = [];
  const pick = <T>(before: T, after: T, current: T, label: string, id: string, matches = equal): T => {
    // 충돌 안내에 떴던 칸은 [내 값으로 저장]을 누른 순간의 입력이 답이다. 처음 값으로 되돌려 적었어도 '안 고친 칸'으로 보지 않는다 (12/12 재검토 2차)
    if (!shown?.has(id) && matches(before, after)) return current;
    if (matches(before, current) || matches(current, after)) return after;
    conflicts.push(id);
    const scalar = (value: unknown) => value == null || typeof value !== 'object';
    conflict_details.push(scalar(after) && scalar(current)
      ? `${label} · 내 입력 ‘${describe(after)}’ · 최신 저장값 ‘${describe(current)}’`
      : label);
    return on_conflict === 'mine' ? after : current;
  };
  const fields = <T extends object>(before: T, after: T, current: T, label: string, scope: string, is_number?: (key: string) => boolean): T => {
    const merged = { ...current };
    const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof T)[]);
    for (const key of keys) {
      const name = String(key);
      const field_label = extra_labels[name] ?? field_labels.get(name) ?? name;
      const value = pick(before[key], after[key], current[key], `${label} · ${field_label}`, JSON.stringify([scope, name]), is_number?.(name) ? same_number : equal);
      if (value === undefined) delete merged[key];
      else merged[key] = value;
    }
    return merged;
  };
  const merge_comp = (before: CompForm, after: CompForm, current: CompForm): CompForm => {
    const name = before.name || '구성품';
    const repeated = edited.comps.some(c => c.id !== before.id && (c.name || '구성품') === name);
    const label = repeated ? `${name} (구성품 ${edited.comps.indexOf(after) + 1})` : name;
    const unit_changed = before.unit !== after.unit || before.unit !== current.unit;
    const basis = (part: CompForm) => [part.unit, part.stored_nutrition_basis, part.nutrition_source, part.nutrition, unit_changed ? part.amount : undefined,
      unit_changed ? part.extra_nutrition : undefined, unit_changed ? part.unit_weight_g : undefined] as const;
    const basis_changed = unit_changed
      || before.nutrition_source !== after.nutrition_source || before.nutrition_source !== current.nutrition_source;
    // 원료 구성이 달라진 채 다른 쪽이 함량을 바꿨다면 두 버전을 칸별로 합칠 수 없다.
    // 충돌 선택 시에도 원문과 이 원문에 연결된 함량·알레르기를 한 묶음으로 유지한다.
    const ingredient_group = after.ingredients !== current.ingredients &&
      [before, after, current].some(part => Object.keys(part.ingredient_percentages ?? {}).length > 0);
    const recipe = (part: CompForm) => [part.ingredients, part.ingredient_percentages, part.allergen_checks] as const;
    const independent = (part: CompForm) => ({
      ...part, nutrition: undefined,
      ...(ingredient_group && { ingredients: undefined, ingredient_percentages: undefined, allergen_checks: undefined }),
      ...(basis_changed && { unit: undefined, stored_nutrition_basis: undefined, nutrition_source: undefined }),
      ...(unit_changed && { amount: undefined, extra_nutrition: undefined, unit_weight_g: undefined }),
    });
    const merged = { ...current, ...fields(independent(before), independent(after), independent(current), label, `component:${before.id}`,
      (key) => ['amount', 'quantity', 'unit_weight_g'].includes(key)) };
    if (ingredient_group) {
      const [ingredients, ingredient_percentages, allergen_checks] = pick(recipe(before), recipe(after), recipe(current),
        `${label} · 원재료 목록과 표시 함량·알레르기`, `ingredients:${before.id}`);
      Object.assign(merged, {ingredients, ingredient_percentages, allergen_checks});
    }
    if (basis_changed) {
      const summary = (part: CompForm) => `${describe(part.amount)} ${part.unit}` +
        (part.unit === 'mL' ? `, 실중량 ${part.unit_weight_g ? part.unit_weight_g + ' g' : '미입력'}` : '');
      const basis_label = unit_changed
        ? `${label} 단위·실중량·양·영양 기준 · 내 입력 ‘${summary(after)}’ · 최신 저장값 ‘${summary(current)}’`
        : `${label} 양·영양 기준`;
      const [unit, stored_nutrition_basis, nutrition_source, nutrition, amount, extra_nutrition, unit_weight_g] =
        pick(basis(before), basis(after), basis(current), basis_label, `${unit_changed ? 'unit' : 'basis'}:${before.id}`);
      return { ...merged, unit, stored_nutrition_basis, nutrition_source, nutrition, amount: amount ?? merged.amount,
        unit_weight_g: unit_weight_g ?? merged.unit_weight_g,
        extra_nutrition: unit_changed ? extra_nutrition : merged.extra_nutrition };
    }
    return { ...merged, nutrition: fields(before.nutrition, after.nutrition, current.nutrition, `${label} 영양성분`, `nutrition:${before.id}`, () => true) };
  };
  const ids = (parts: CompForm[]) => parts.map(({ id }) => id);
  // 구성품은 번호(id)로 짝을 맞춰 칸 단위로 합친다. 한쪽이 구성품을 추가·삭제해도 다른 구성품의 값 수정은 그대로 반영하고,
  // 삭제한 구성품을 다른 쪽이 수정한 경우 · 같은 ID 또는 이름을 동시에 추가한 경우만 충돌로 알린다 (12/4 리뷰)
  const by_id = (parts: CompForm[]) => new Map(parts.map((part) => [part.id, part]));
  const base_by = by_id(base.comps), mine_by = by_id(edited.comps), latest_by = by_id(latest.comps);
  const label_of = (part: CompForm) => part.name || '구성품';
  const added_by_me = edited.comps.filter(({ id }) => !base_by.has(id));
  const added_by_other = latest.comps.filter(({ id }) => !base_by.has(id));
  const dropped = (id: string) => {
    const before = base_by.get(id)!;
    if (!mine_by.has(id) && latest_by.has(id) && !equal(before, latest_by.get(id))) {
      overridable = false;
      conflicts.push(`${label_of(before)} 삭제`); conflict_details.push(`${label_of(before)} · 내가 삭제한 구성품을 다른 담당자가 수정함`);
    }
    if (!latest_by.has(id) && mine_by.has(id) && !equal(before, mine_by.get(id))) {
      overridable = false;
      conflicts.push(`${label_of(before)} 삭제`); conflict_details.push(`${label_of(before)} · 다른 담당자가 삭제한 구성품을 내가 수정함`);
    }
  };
  base.comps.forEach(({ id }) => dropped(id));
  for (const mine of added_by_me) {
    if (latest_by.has(mine.id)) {
      overridable = false;
      conflicts.push(`added:${mine.id}`);
      conflict_details.push(`${label_of(mine)} · 같은 구성품을 다른 담당자도 불러옴. 최신 제품에서 이름과 양 확인 필요`);
      continue;
    }
    const clash = added_by_other.find((other) => other.name.trim() && other.name.trim() === mine.name.trim());
    if (clash) { overridable = false; conflicts.push(`${label_of(mine)} 추가`); conflict_details.push(`${label_of(mine)} · 같은 이름의 구성품을 다른 담당자도 추가함`); }
  }
  const latest_kept_order = equal(ids(latest.comps.filter(({ id }) => base_by.has(id))), ids(base.comps.filter(({ id }) => latest_by.has(id))));
  const order = (latest_kept_order
    ? [...edited.comps.filter(({ id }) => latest_by.has(id) || !base_by.has(id)), ...added_by_other]
    : [...latest.comps, ...added_by_me.filter(({ id }) => !latest_by.has(id))]).map(({ id }) => id);
  const comps = [...new Set(order)].flatMap((id) => {
    const current = latest_by.get(id), mine = mine_by.get(id), before = base_by.get(id);
    if (!before) return [current ?? mine!];
    if (!mine || !current) return [];
    return [merge_comp(before, mine, current)];
  });
  const p = fields(base.p, edited.p, latest.p, '제품 정보', 'p', (key) => Object.hasOwn(PRODUCT_NUMBER_LABELS, key));
  if (base.p.net_content_unit !== edited.p.net_content_unit || base.p.net_content_unit !== latest.p.net_content_unit) {
    const content = (form: ProductForm) => [form.p.net_content_value, form.p.net_content_unit] as const;
    [p.net_content_value, p.net_content_unit] = pick(content(base), content(edited), content(latest), '총 내용량·단위', 'net_content', same_quantity_and_unit);
  }
  const exp = fields(base.exp, edited.exp, latest.exp, '수출·물류', 'exp', (key) => EXPORT_NUM.has(key as keyof ProductForm['exp']));
  if (base.exp.currency !== edited.exp.currency || base.exp.currency !== latest.exp.currency) {
    const price = (form: ProductForm) => [form.exp.unit_price, form.exp.currency] as const;
    [exp.unit_price, exp.currency] = pick(price(base), price(edited), price(latest), '단가·통화', 'price', same_quantity_and_unit);
  }
  const parts = (form: ProductForm) => form.packaging.map(({ part }) => part.trim());
  const part_names = parts(base);
  const same_packaging = new Set(part_names).size === part_names.length
    && equal(part_names, parts(edited)) && equal(part_names, parts(latest));
  const packaging = same_packaging
    ? latest.packaging.map((current, i) => fields(base.packaging[i], edited.packaging[i], current, `포장 구성 · ${current.part || '이름 없는 행'}`, `packaging:${i}`))
    : pick(base.packaging, edited.packaging, latest.packaging, '포장 구성', 'packaging');
  const view = (form: ProductForm, key: string): unknown => {
    const [entity, id, field] = key.split(':');
    if (entity === 'component') {
      const part = form.comps.find((c) => c.id === id) as unknown as Record<string, unknown> | undefined;
      if (!part) return undefined;
      // 12/8 통합 검토 2번: '영양성분 자료' 확인은 자료 이름만이 아니라 그 구성품의 영양 수치 · 기준까지 본 것이다.
      // 자료 이름은 그대로인데 다른 담당자가 300 → 400 kcal로 고친 값을 옛 화면에서 확정하지 않게 수치 · 단위 · 기준도 같이 비교한다
      if (field === 'nutrition_source') return [part.nutrition_source, part.unit, part.stored_nutrition_basis ?? null, part.nutrition, part.extra_nutrition ?? null];
      if (field === 'ingredients') return [part.ingredients, part.ingredient_percentages ?? {}];
      return field in part ? part[field] : [part.amount, part.unit, part.quantity, part.nutrition, part.nutrition_source];
    }
    const rec = (form.p as unknown as Record<string, unknown>), exp = (form.exp as unknown as Record<string, unknown>);
    // 칸 이름이 폼에 그대로 없는 칸은 그 칸이 보여 주는 값만 비교한다 (전에는 제품 정보 전체를 비교해, 표시 영양정보가 바뀌어도 모르고 제품명만 바뀌어도 막았다)
    if (field === 'label_nutrition') return form.label_nut;
    if (field === 'packaging') return form.packaging;
    if (field in COMPOSITE_FIELDS) return COMPOSITE_FIELDS[field].cols.map((col) => rec[col] ?? exp[col] ?? null);
    if (field === 'net_content_value') return [rec.net_content_value, rec.net_content_unit, rec.net_content_note];
    return field in rec ? rec[field] : field in exp ? exp[field] : [form.p, form.exp, form.packaging];
  };
  // '맞습니다'(확정)를 새로 누른 칸의 값이 내가 열어 본 뒤 다른 사람 저장으로 바뀌었으면, 바뀐 값을 확정하지 않고 다시 확인하게 한다 (12/4 리뷰)
  const confirmed_label = (key: string) => field_labels.get(key.split(':')[2]) ?? key.split(':')[2];
  for (const key of Object.keys(edited.answers)) {
    if (edited.answers[key] !== 'confirm' || base.answers[key] === 'confirm') continue;
    const [, , field] = key.split(':');
    const seen = view(base, key), now = view(latest, key);
    const numeric = Object.hasOwn(PRODUCT_NUMBER_LABELS, field) || EXPORT_NUM.has(field as keyof ProductForm['exp']);
    if (!(numeric ? same_number(seen, now) : equal(seen, now))) {
      const label = confirmed_label(key);
      overridable = false;
      conflicts.push(`${label} 확인`);
      conflict_details.push(`${label} · 확인하려던 값 ‘${describe(seen)}’ · 최신 저장값 ‘${describe(now)}’ (확인하는 사이 값이 바뀜)`);
    }
  }
  // AI 근거 메모 · 가져오기 제외 사유는 값이 아니라 그 칸에 붙는 기록이다. 내가 건드리지 않은 칸을 다른 사람이 바꿨다면
  // 그 메모는 이미 다른 값 이야기라 붙이지 않는다 (12/4 리뷰)
  const keep_notes = (notes?: Record<string, string>) => {
    if (!notes) return notes;
    const numeric = (key: string) => Object.hasOwn(PRODUCT_NUMBER_LABELS, key.split(':')[2]) || EXPORT_NUM.has(key.split(':')[2] as keyof ProductForm['exp']);
    const same = (key: string, a: unknown, b: unknown) => numeric(key) ? same_number(a, b) : equal(a, b);
    return Object.fromEntries(Object.entries(notes).filter(([key]) =>
      !(same(key, view(base, key), view(edited, key)) && !same(key, view(base, key), view(latest, key)))));
  };
  return {
    form: {
      ...latest,
      p,
      exp,
      comps,
      packaging,
      // 완제품 표시 영양정보 (12/8 PR #42 리뷰: 빠져 있어서 고친 열량이 최신 저장값으로 되돌아감). 기준이 바뀌었으면 기준과 값을 한 덩어리로 고른다
      label_nut: base.label_nut.basis === edited.label_nut.basis && base.label_nut.basis === latest.label_nut.basis
        ? { basis: latest.label_nut.basis, values: fields(base.label_nut.values, edited.label_nut.values, latest.label_nut.values, '완제품 표시 영양정보', 'label_values', () => true) }
        : pick(base.label_nut, edited.label_nut, latest.label_nut, '완제품 표시 영양정보 기준', 'label_basis'),
      labels: pick(base.labels, edited.labels, latest.labels, '표시 문구', 'labels'),
      answers: fields(base.answers, edited.answers, latest.answers, '항목 확인 상태', 'answers'),
      aiNotes: keep_notes(edited.aiNotes),
      import_exclusions: keep_notes(edited.import_exclusions),
    } satisfies ProductForm,
    conflicts: [...new Set(conflicts)],
    conflict_details: [...new Set(conflict_details)],
    overridable,
  };
}

/**
 * 충돌 안내에서 고른 길대로 '지금 화면의 입력'을 최신 저장본과 합친다 (12/12 리뷰: 안내 뒤에 고친 값이 버려지지 않게 누를 때 다시 합침).
 * 값이 아닌 충돌(구성품 삭제 · 같은 이름 구성품 추가 · 확인하는 사이 바뀐 값)이 있으면 null: 고를 수 없고 최신 제품을 다시 열어야 한다
 */
export function resolve_conflict(base: ProductForm, edited: ProductForm, latest: ProductForm, choice: 'latest' | 'mine', shown: readonly string[]): ProductForm | null {
  if (conflict_recheck(base, edited, latest, shown)) return null;
  return merge_product_edits(base, edited, latest, choice, choice === 'mine' ? new Set(shown) : undefined).form;
}

/**
 * 단추를 누르는 순간의 입력으로 충돌을 다시 계산해, 안내에 보여 준 충돌 칸(shown)에 없던 칸이 새로 충돌하면 그 목록을 돌려준다 (12/12 재검토 2차).
 * 돌려준 것이 있으면 저장하지 않고 안내를 이 목록으로 바꿔 다시 고르게 한다: 보지 못한 남의 값을 덮어쓰지 않게.
 * 안내에 있던 칸이 충돌에서 빠진 것(입력을 최신 값이나 처음 값으로 바꿈)은 다시 묻지 않는다
 */
export function conflict_recheck(base: ProductForm, edited: ProductForm, latest: ProductForm, shown: readonly string[]): { conflicts: string[]; conflict_details: string[]; overridable: boolean } | null {
  const seen = new Set(shown);
  // 재선택 때 처음 값으로 되돌린 칸도 최신 값과 다르면 함께 안내한다.
  const now = merge_product_edits(base, edited, latest, 'latest', seen);
  if (now.overridable && now.conflicts.every((id) => seen.has(id))) return null;
  return { conflicts: now.conflicts, conflict_details: now.conflict_details, overridable: now.overridable };
}

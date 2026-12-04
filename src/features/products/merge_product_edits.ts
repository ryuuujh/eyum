import { decimal_value, EXPORT_NUM, PRODUCT_NUMBER_LABELS, type CompForm, type ProductForm } from './form';
import { COMPONENT_FIELDS, EXPORT_FIELDS, PRODUCT_FIELDS } from './fields';

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const same_number = (a: unknown, b: unknown) =>
  equal(a, b) || (typeof a === 'string' && typeof b === 'string' && decimal_value(a) === decimal_value(b));
const same_quantity_and_unit = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) && same_number(a[0], b[0]) && equal(a[1], b[1]);
const describe = (value: unknown) => value == null || value === '' ? '빈칸' : String(value).slice(0, 120);
const field_labels = new Map([...COMPONENT_FIELDS, ...PRODUCT_FIELDS, ...EXPORT_FIELDS].map(({ key, label }) => [key, label]));
const extra_labels: Record<string, string> = {
  amount: '구성품 양', quantity: '개수', material: '재질', separable: '분리 여부',
  kcal: '열량', sodium_mg: '나트륨', carb_g: '탄수화물', sugar_g: '당류', fat_g: '지방',
  sat_fat_g: '포화지방', trans_fat_g: '트랜스지방', cholesterol_mg: '콜레스테롤', protein_g: '단백질', fiber_g: '식이섬유',
};

export function merge_product_edits(base: ProductForm, edited: ProductForm, latest: ProductForm) {
  const conflicts: string[] = [];
  const conflict_details: string[] = [];
  const pick = <T>(before: T, after: T, current: T, label: string, matches = equal): T => {
    if (matches(before, after)) return current;
    if (matches(before, current) || matches(current, after)) return after;
    conflicts.push(label);
    const scalar = (value: unknown) => value == null || typeof value !== 'object';
    conflict_details.push(scalar(after) && scalar(current)
      ? `${label} · 내 입력 ‘${describe(after)}’ · 최신 저장값 ‘${describe(current)}’`
      : label);
    return current;
  };
  const fields = <T extends object>(before: T, after: T, current: T, label: string, is_number?: (key: string) => boolean): T => {
    const merged = { ...current };
    const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof T)[]);
    for (const key of keys) {
      const name = String(key);
      const field_label = extra_labels[name] ?? field_labels.get(name) ?? name;
      const value = pick(before[key], after[key], current[key], `${label} · ${field_label}`, is_number?.(name) ? same_number : equal);
      if (value === undefined) delete merged[key];
      else merged[key] = value;
    }
    return merged;
  };
  const ids = (parts: CompForm[]) => parts.map(({ id }) => id);
  const same_structure = equal(ids(base.comps), ids(edited.comps)) && equal(ids(base.comps), ids(latest.comps));
  const comps = same_structure ? latest.comps.map((current, index) => {
    const before = base.comps[index], after = edited.comps[index];
    const label = before.name || '구성품';
    const unit_changed = before.unit !== after.unit || before.unit !== current.unit;
    const basis = (part: CompForm) => [part.unit, part.stored_nutrition_basis, part.nutrition_source, part.nutrition, unit_changed ? part.amount : undefined] as const;
    const basis_changed = unit_changed
      || before.nutrition_source !== after.nutrition_source || before.nutrition_source !== current.nutrition_source;
    const independent = (part: CompForm) => ({
      ...part, nutrition: undefined,
      ...(basis_changed && { unit: undefined, stored_nutrition_basis: undefined, nutrition_source: undefined }),
      ...(unit_changed && { amount: undefined }),
    });
    const merged = { ...current, ...fields(independent(before), independent(after), independent(current), label,
      (key) => ['amount', 'quantity', 'unit_weight_g'].includes(key)) };
    if (basis_changed) {
      const [unit, stored_nutrition_basis, nutrition_source, nutrition, amount] = pick(basis(before), basis(after), basis(current), `${label} 양·영양 기준`);
      return { ...merged, unit, stored_nutrition_basis, nutrition_source, nutrition, amount: amount ?? merged.amount };
    }
    return { ...merged, nutrition: fields(before.nutrition, after.nutrition, current.nutrition, `${label} 영양성분`, () => true) };
  }) : pick(base.comps, edited.comps, latest.comps, '구성품 목록');

  const p = fields(base.p, edited.p, latest.p, '제품 정보', (key) => Object.hasOwn(PRODUCT_NUMBER_LABELS, key));
  if (base.p.net_content_unit !== edited.p.net_content_unit || base.p.net_content_unit !== latest.p.net_content_unit) {
    const content = (form: ProductForm) => [form.p.net_content_value, form.p.net_content_unit] as const;
    [p.net_content_value, p.net_content_unit] = pick(content(base), content(edited), content(latest), '총 내용량·단위', same_quantity_and_unit);
  }
  const exp = fields(base.exp, edited.exp, latest.exp, '수출·물류', (key) => EXPORT_NUM.has(key as keyof ProductForm['exp']));
  if (base.exp.currency !== edited.exp.currency || base.exp.currency !== latest.exp.currency) {
    const price = (form: ProductForm) => [form.exp.unit_price, form.exp.currency] as const;
    [exp.unit_price, exp.currency] = pick(price(base), price(edited), price(latest), '단가·통화', same_quantity_and_unit);
  }
  const parts = (form: ProductForm) => form.packaging.map(({ part }) => part.trim());
  const part_names = parts(base);
  const same_packaging = new Set(part_names).size === part_names.length
    && equal(part_names, parts(edited)) && equal(part_names, parts(latest));
  const packaging = same_packaging
    ? latest.packaging.map((current, i) => fields(base.packaging[i], edited.packaging[i], current, `포장 구성 · ${current.part || '이름 없는 행'}`))
    : pick(base.packaging, edited.packaging, latest.packaging, '포장 구성');
  // '맞아요'(확정)를 새로 누른 칸의 값이 내가 열어 본 뒤 다른 사람 저장으로 바뀌었으면, 바뀐 값을 확정하지 않고 다시 확인하게 한다 (12/4 리뷰)
  const confirmed_label = (key: string) => field_labels.get(key.split(':')[2]) ?? key.split(':')[2];
  for (const key of Object.keys(edited.answers)) {
    if (edited.answers[key] !== 'confirm' || base.answers[key] === 'confirm') continue;
    const [entity, id, field] = key.split(':');
    const view = (form: ProductForm): unknown => {
      if (entity === 'component') {
        const part = form.comps.find((c) => c.id === id) as unknown as Record<string, unknown> | undefined;
        if (!part) return undefined;
        return field in part ? part[field] : [part.amount, part.unit, part.quantity, part.nutrition, part.nutrition_source];
      }
      const rec = (form.p as unknown as Record<string, unknown>), exp = (form.exp as unknown as Record<string, unknown>);
      return field in rec ? rec[field] : field in exp ? exp[field] : [form.p, form.exp, form.packaging];
    };
    const seen = view(base), now = view(latest);
    const numeric = Object.hasOwn(PRODUCT_NUMBER_LABELS, field) || EXPORT_NUM.has(field as keyof ProductForm['exp']);
    if (!(numeric ? same_number(seen, now) : equal(seen, now))) {
      const label = confirmed_label(key);
      conflicts.push(`${label} 확인`);
      conflict_details.push(`${label} · 확인하려던 값 ‘${describe(seen)}’ · 최신 저장값 ‘${describe(now)}’ (확인하는 사이 값이 바뀜)`);
    }
  }
  return {
    form: {
      ...latest,
      p,
      exp,
      comps,
      packaging,
      labels: pick(base.labels, edited.labels, latest.labels, '표시 문구'),
      answers: fields(base.answers, edited.answers, latest.answers, '항목 확인 상태'),
      aiNotes: edited.aiNotes,
      import_exclusions: edited.import_exclusions,
    } satisfies ProductForm,
    conflicts: [...new Set(conflicts)],
    conflict_details: [...new Set(conflict_details)],
  };
}

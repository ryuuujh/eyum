// 제품 상세 화면용 계산 (Claude): 할 일 묶기, 확인된 정보 목록
import type { FieldStatus, FieldStatusValue } from '@/features/products/types';
import type { ProductDetail } from './data';
import { COMPONENT_FIELDS, COMPOSITE_FIELDS, EXPORT_FIELDS, PRODUCT_FIELDS, REQUEST_GROUPS, is_rice_cake, type FieldDef, type RequestGroup, type UseTab } from './fields';
import { clean_label_nutrition, composite_text, ingredients_display, label_nutrition_text } from './form';
import { format_hs_code } from './hs_format';
import { effective_status, group_todos, type FieldRef } from './todo';

export type TodoItem = {
  scope: string;              // 제품 또는 구성품 이름
  def: FieldDef;
  value: string | null;
  raw: unknown;               // 계산용 원값 (숫자 · 숫자만 HS · 묶은 칸은 객체). 없으면 null
  status: FieldStatusValue;
  row?: FieldStatus;
  key: string;                // entity_type:entity_id:field_key (다시 올리기용)
};

export type RequestRow = { title: string; where: string; fields: string[]; uses: UseTab[]; items: TodoItem[] };

export type DetailView = {
  requests: RequestRow[];     // 모아야 할 자료 (지금 할 일 중 비어 있는 칸)
  checks: TodoItem[];         // 값은 있지만 확인이 필요합니다
  waiting: TodoItem[];        // 기다리는 중
  doNowCount: number;
  total: number;
  info: { scope: string; items: TodoItem[] }[];   // 제품 정보 탭: 모든 칸 (값 + 상태)
};

const EMPTY_TRI = '미확인';

/** 묶은 칸 원값: { w: 150, d: 90, h: 60, unit: 'mm' } (모두 비어 있으면 null) */
function composite_raw(src: Record<string, unknown> | null | undefined, key: string) {
  const c = COMPOSITE_FIELDS[key];
  const vals = c.cols.map((k) => (src?.[k] == null ? null : Number(src[k])));
  if (vals.every((v) => v == null)) return null;
  return { ...Object.fromEntries(c.names.map((n, i) => [n, vals[i]])), unit: c.unit };
}
const raw_of = (v: unknown) => (v == null || v === '' || v === EMPTY_TRI ? null : v);

function display(v: unknown): string | null {
  if (v == null || v === '' || v === EMPTY_TRI) return null;
  if (Array.isArray(v)) return v.length ? v.join(', ') : null;
  return String(v);
}

/** 12/8 PR #42 3차 리뷰: 예전에 저장된 영양값이 음수이거나 표시 영양정보에 기준이 없는데 상태가 '확인됨'이면,
 *  라벨 · 규제 통로에 확정 값으로 넘어가지 않게 이 화면 · 통로에서는 '확인 필요'로 본다 (DB 상태는 바꾸지 않음. 값을 고쳐 저장하면 풀린다).
 *  - 표시 영양정보: 저장본에 버린 항목(음수 · 숫자 아님)이 있거나, 숫자는 있는데 기준이 비어 있음
 *  - 구성품 영양성분: 음수 값이 있음 → 그 구성품의 영양성분 자료 칸 */
export function guard_nutrition_statuses(d: ProductDetail): FieldStatus[] {
  const stored = d.product.label_nutrition as unknown;
  const clean = clean_label_nutrition(stored);
  const stored_values = stored && typeof stored === 'object' ? (stored as { values?: unknown }).values : null;
  const stored_count = stored_values && typeof stored_values === 'object' && !Array.isArray(stored_values)
    ? Object.values(stored_values as Record<string, unknown>).filter((v) => v != null && v !== '').length : 0;
  const label_bad = stored != null && (clean ? !clean.basis?.trim() || Object.keys(clean.values).length !== stored_count : true);
  const bad_components = new Set(d.components
    .filter((pc) => pc.nutrition && Object.values(pc.nutrition as unknown as Record<string, unknown>).some((v) => typeof v === 'number' && v < 0))
    .map((pc) => pc.component.id));
  if (!label_bad && !bad_components.size) return d.statuses;
  const note = '저장된 영양 수치에 음수이거나 기준 없는 값이 있어 다시 확인 필요';
  return d.statuses.map((s) => s.status === 'confirmed' && (
    (label_bad && s.entity_type === 'product' && s.entity_id === d.product.id && s.field_key === 'label_nutrition')
    || (s.entity_type === 'component' && bad_components.has(s.entity_id) && s.field_key === 'nutrition_source')
  ) ? { ...s, status: 'needs_check' as const, note } : s);
}

export function build_detail_view(d: ProductDetail, today = new Date()): DetailView {
  const refs: (FieldRef & { scope: string; def: FieldDef; shown: string | null; raw: unknown })[] = [];
  const prod = d.product as unknown as Record<string, unknown>;
  const exp = d.exportInfo as unknown as Record<string, unknown> | null;

  for (const def of PRODUCT_FIELDS) {
    let raw: unknown;
    let shown: string | null;
    if (def.key === 'packaging') {
      const parts = d.packaging.filter((p) => p.material);
      shown = display(parts.map((p) => `${p.part} ${p.material}`));
      raw = parts.length ? parts.map((p) => ({ part: p.part, material: p.material, separable: p.separable })) : null;
    } else if (def.key === 'label_nutrition') {
      // 원값: { basis, values: { kcal: 250, ... } } (숫자 있는 항목만). 글: '1컵(110g)당 · 열량 250 kcal · …'
      const n = clean_label_nutrition(d.product.label_nutrition);
      raw = n ? { basis: n.basis, values: n.values } : null;
      shown = n ? label_nutrition_text(n) || null : null;
    } else if (def.key in COMPOSITE_FIELDS) {
      raw = composite_raw(prod, def.key);
      shown = raw ? `${composite_text(prod, def.key)} ${COMPOSITE_FIELDS[def.key].unit}` : null;
    } else if (def.key === 'net_content_value') {
      const p = d.product;
      shown = p.net_content_value ? `${p.net_content_value}${p.net_content_unit ?? ''}` : null;
      raw = p.net_content_value ? { value: Number(p.net_content_value), unit: p.net_content_unit, note: p.net_content_note } : null;
    } else {
      raw = raw_of(prod[def.key]);
      shown = display(prod[def.key]);
    }
    refs.push({ entity_type: 'product', entity_id: d.product.id, field_key: def.key, value: shown, scope: d.product.name_ko, def, shown, raw });
  }
  for (const pc of d.components) {
    const c = pc.component;
    for (const def of COMPONENT_FIELDS) {
      if (def.key === 'unit_weight_g' && pc.unit === 'g') continue;   // g 구성품은 실중량이 따로 필요 없음
      if (def.key === 'steamed' && !is_rice_cake(c.food_type_kr)) continue;   // 떡 구성품만 묻는다
      const mine = d.ingredients.filter((i) => i.component_id === c.id);
      const val = def.key === 'ingredients' ? ingredients_display(mine)
        : def.key === 'steamed' && c.steamed === '미확인' ? null
        : (c as unknown as Record<string, unknown>)[def.key];
      const shown = display(val);
      // 원재료 원값은 이름 목록 (원산지 · 알레르기 등 자세한 값은 통로의 components[].ingredients)
      const raw = def.key === 'ingredients'
        ? (mine.length ? mine.filter((i) => !i.parent_id).sort((a, b) => a.seq - b.seq).map((i) => i.name) : null)
        : def.key === 'unit_weight_g' && val != null ? Number(val) : raw_of(val);
      refs.push({ entity_type: 'component', entity_id: c.id, field_key: def.key, value: shown, scope: c.name, def, shown, raw });
    }
  }
  for (const def of EXPORT_FIELDS) {
    let raw: unknown;
    let shown: string | null;
    if (def.key in COMPOSITE_FIELDS) {
      raw = composite_raw(exp, def.key);
      shown = raw ? `${composite_text(exp, def.key)} ${COMPOSITE_FIELDS[def.key].unit}` : null;
    } else if (def.key === 'hs6' || def.key === 'hsk10') {
      const digits = String(exp?.[def.key] ?? '').replace(/\D/g, '');
      raw = digits || null;                         // 저장 · 복사용 숫자만 (앞자리 0 유지)
      shown = format_hs_code(digits);               // 화면용 1902.30 / 1902.30-9000
    } else {
      const v = exp?.[def.key];
      raw = v == null || v === '' ? null : typeof v === 'string' && def.key === 'currency' ? v : Number(v);
      shown = display(v);
    }
    refs.push({ entity_type: 'product', entity_id: d.product.id, field_key: def.key, value: shown, scope: d.product.name_ko, def, shown, raw });
  }

  const statuses = guard_nutrition_statuses(d);
  const g = group_todos(refs.filter((r) => !r.def.optional), statuses, today);   // 선택 칸은 할 일에서 뺌
  const to_item = (x: { ref: FieldRef; status: FieldStatusValue; row?: FieldStatus }): TodoItem => {
    const r = x.ref as (typeof refs)[number];
    return { scope: r.scope, def: r.def, value: r.shown, raw: r.raw, status: x.status, row: x.row, key: `${r.entity_type}:${r.entity_id}:${r.field_key}` };
  };
  const do_now = g.doNow.map(to_item);
  const waiting = g.waiting.map(to_item);

  // 비어 있는 칸은 "받을 자료"로 묶고, 값이 있는 칸은 "확인 필요"로
  const empty = do_now.filter((t) => t.value == null);
  const checks = do_now.filter((t) => t.value != null);

  const groups = new Map<string, { group: RequestGroup; scope: string; items: TodoItem[] }>();
  for (const t of empty) {
    const scope = t.def.request === 'price_pack' ? '' : t.scope;
    const k = `${t.def.request}|${scope}`;
    if (!groups.has(k)) groups.set(k, { group: t.def.request, scope, items: [] });
    groups.get(k)!.items.push(t);
  }
  const order: RequestGroup[] = ['component_spec', 'package_label', 'price_pack'];
  const requests: RequestRow[] = [...groups.values()]
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
    .map(({ group, scope, items }) => ({
      title: REQUEST_GROUPS[group].title(scope),
      where: REQUEST_GROUPS[group].where,
      items,
      fields: items.map((i) => i.def.label),
      uses: [...new Set(items.flatMap((i) => i.def.uses))].sort((a, b) => ['규제', '라벨', '서류'].indexOf(a) - ['규제', '라벨', '서류'].indexOf(b)),
    }));

  const info: DetailView['info'] = [];
  for (const r of refs) {
    let sec = info.find((x) => x.scope === r.scope);
    if (!sec) info.push((sec = { scope: r.scope, items: [] }));
    const row = statuses.find((s) => s.entity_type === r.entity_type && s.entity_id === r.entity_id && s.field_key === r.field_key);
    sec.items.push({ scope: r.scope, def: r.def, value: r.shown, raw: r.raw, status: effective_status(r, statuses), row, key: `${r.entity_type}:${r.entity_id}:${r.field_key}` });
  }

  return { requests, checks, waiting, doNowCount: do_now.length, total: g.total, info };
}

// 변경 기록 화면용 (Claude, 12/9): 예전 저장본과 지금 값의 차이만 표로 보여 준다. 서버 · 화면 어디서나 쓰는 순수 함수
import { LABEL_NUT_NAMES, allergen_checks_of, to_form, tracked_fields, type SaveRows } from './form';
import { NUTRIENT_KEYS } from './types';
import type { ProductDetail } from './data';

export type HistoryDiff = { group: string; label: string; then: string; now: string };

function nutrition_text(d: ProductDetail, id: string) {
  const n = d.components.find((c) => c.component.id === id)?.nutrition;
  if (!n) return '';
  return NUTRIENT_KEYS.filter((k) => n[k] != null).map((k) => `${LABEL_NUT_NAMES[k][0]} ${n[k]}${LABEL_NUT_NAMES[k][1]}`).join(' · ');
}

function allergen_text(d: ProductDetail, id: string) {
  const checks = allergen_checks_of(d.ingredients.filter((i) => i.component_id === id), d.statuses);
  return Object.entries(checks).map(([key, e]) => `${key.split('>').at(-1)}: ${e.allergens || (e.none ? '없음' : '—')}`).join(', ');
}

/** then: 예전 저장본, now: 지금 저장된 값. 같은 칸끼리(구성품은 ID로) 비교해 다른 것만 */
export function history_diff(then: ProductDetail, now: ProductDetail): HistoryDiff[] {
  const key = (t: { entity: string; id: string; def: { key: string } }) => `${t.entity}:${t.id}:${t.def.key}`;
  const a = new Map(tracked_fields(to_form(then)).map((t) => [key(t), t]));
  const b = new Map(tracked_fields(to_form(now)).map((t) => [key(t), t]));
  const out: HistoryDiff[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k); const y = b.get(k);
    const t = (x ?? y)!;
    if ((x?.value ?? '') === (y?.value ?? '')) continue;
    out.push({ group: t.entity === 'component' ? `구성품 · ${t.scope || '이름 없음'}` : '제품', label: t.def.label, then: x?.value ?? '', now: y?.value ?? '' });
  }
  const ids = new Set([...then.components, ...now.components].map((c) => c.component.id));
  for (const id of ids) {
    const name = (then.components.find((c) => c.component.id === id) ?? now.components.find((c) => c.component.id === id))!.component.name;
    const in_then = then.components.some((c) => c.component.id === id); const in_now = now.components.some((c) => c.component.id === id);
    if (in_then !== in_now) out.push({ group: '구성품', label: '구성품 목록', then: in_then ? name : '', now: in_now ? name : '' });
    const nt = nutrition_text(then, id); const nn = nutrition_text(now, id);
    if (nt !== nn) out.push({ group: `구성품 · ${name}`, label: '영양성분 (100g · 100mL당)', then: nt, now: nn });
    const at = allergen_text(then, id); const an = allergen_text(now, id);
    if (at !== an) out.push({ group: `구성품 · ${name}`, label: '원재료별 알레르기', then: at, now: an });
  }
  return out;
}

/** 되돌리면 같이 바뀌는 다른 제품 (같은 구성품을 쓰는 제품) 안내용 */
export function shared_component_names(then: ProductDetail, used_by: Map<string, string[]>): string[] {
  return then.components.filter((c) => (used_by.get(c.component.id) ?? []).length).map((c) => `${c.component.name}(${used_by.get(c.component.id)!.join(', ')})`);
}

/** 예전 저장본 → 저장할 줄. 지금 있는 칸 상태 중 예전 저장본에 없던 것은 '확인 필요'로 (예전 값에 지금의 '확인됨'이 붙지 않게) */
export function rows_from_snapshot(then: ProductDetail, now: ProductDetail): SaveRows {
  const strip = <T extends object>(x: T, keys: string[]) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k))) as T;
  const product = { ...strip(then.product, ['created_at', 'updated_at', 'trashed_at', 'trashed_by', 'trashed_status']),
    id: now.product.id, code: now.product.code, status: now.product.status, export_selected: now.product.export_selected } as SaveRows['product'];
  const key = (r: { entity_type: string; entity_id: string; field_key: string }) => `${r.entity_type}:${r.entity_id}:${r.field_key}`;
  const kept = new Set(then.statuses.map(key));
  const ids = new Set([now.product.id, ...then.components.map((c) => c.component.id)]);
  const statuses: SaveRows['statuses'] = [
    ...then.statuses.map((r) => strip(r, ['id', 'updated_at']) as SaveRows['statuses'][number]),
    ...now.statuses.filter((r) => r.entity_type !== 'ingredient' && ids.has(r.entity_id) && !kept.has(key(r)))
      .map((r) => ({ ...(strip(r, ['id', 'updated_at']) as SaveRows['statuses'][number]), status: 'needs_check' as const, wait_reason: null, wait_who: null, requested_at: null, note: '예전 값으로 되돌림 · 확인 필요' })),
  ];
  return {
    product,
    components: then.components.map((c) => c.component),
    links: then.components.map((c, i) => ({ product_id: now.product.id, component_id: c.component.id, amount: c.amount, unit: c.unit, quantity: c.quantity, sort_order: c.sort_order ?? i + 1 })),
    ingredients: then.ingredients,
    nutrition: then.components.filter((c) => c.nutrition).map((c) => ({ ...c.nutrition!, component_id: c.component.id })),
    packaging: then.packaging,
    labelTexts: then.labelTexts,
    exportInfo: then.exportInfo ? { ...then.exportInfo, product_id: now.product.id } : null,
    statuses,
  };
}

// 변경 기록 화면용 (Claude, 12/9): 예전 저장본과 지금 값의 차이만 표로 보여 준다. 서버 · 화면 어디서나 쓰는 순수 함수
import { LABEL_NUT_NAMES, allergen_checks_of, to_form, tracked_fields, type SaveRows } from './form';
import { percentage_summary } from './ingredient_percentages';
import { NUTRIENT_KEYS } from './types';
import type { LibraryComponent, ProductDetail } from './data';

export type HistoryDiff = { group: string; label: string; then: string; now: string };

function nutrition_text(d: ProductDetail, id: string) {
  const n = d.components.find((c) => c.component.id === id)?.nutrition;
  if (!n) return '';
  return NUTRIENT_KEYS.filter((k) => n[k] != null).map((k) => `${LABEL_NUT_NAMES[k][0]} ${n[k]}${LABEL_NUT_NAMES[k][1]}`).join(' · ');
}

function allergen_text(d: ProductDetail, id: string) {
  const checks = allergen_checks_of(d.ingredients.filter((i) => i.component_id === id), d.statuses);
  return Object.entries(checks).map(([key, e]) => `${key.split('>').at(-1)!.replace(/#(\d+)$/, ' ($1번째)')}: ${e.allergens || (e.none ? '없음' : '—')}`).join(', ');
}

function link_text(d: ProductDetail, id: string) {
  const c = d.components.find((x) => x.component.id === id);
  return c ? `${c.amount ?? ''}${c.unit ?? ''} × ${c.quantity ?? 1}` : '';
}
const STATUS_WORD: Record<string, string> = { confirmed: '확인됨', needs_check: '확인 필요', missing: '비어 있음', on_hold: '보류', not_applicable: '해당 없음' };
const WAIT_WORD: Record<string, string> = { asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', unknown: '모름' };
function status_text(r: ProductDetail['statuses'][number]) {
  return [STATUS_WORD[r.status] ?? r.status, r.wait_reason ? WAIT_WORD[r.wait_reason] ?? r.wait_reason : '', r.wait_who ?? ''].filter(Boolean).join(' · ');
}
const SECTION_LABEL: [keyof SaveRows, string][] = [['product', '제품'], ['components', '구성품'], ['links', '구성품 함량 · 수량'], ['ingredients', '원재료'],
  ['nutrition', '영양성분'], ['packaging', '포장'], ['labelTexts', '라벨 문구'], ['exportInfo', '수출 · 물류'], ['statuses', '확인 상태']];
/** 비교용: 저장할 줄을 묶음별 글로 (자동 ID · 시각은 빼고, 순서는 정렬) */
function sections(r: SaveRows): Record<string, string> {
  const drop = (x: object, keys: string[]) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k)).sort(([a], [b]) => a.localeCompare(b)));
  const names = new Map(r.ingredients.map((i) => [i.id, i.name]));
  const list = (xs: object[], keys: string[]) => xs.map((x) => JSON.stringify(drop(x, keys))).sort().join('\n');
  return {
    product: JSON.stringify(drop(r.product, ['updated_at', 'created_at'])), components: list(r.components, ['updated_at', 'created_at']), links: list(r.links, []),
    ingredients: list(r.ingredients.map((i) => ({ ...i, parent_id: i.parent_id ? names.get(i.parent_id) ?? null : null })), ['id']),
    nutrition: list(r.nutrition, []), packaging: list(r.packaging, ['id', 'product_id']), labelTexts: list(r.labelTexts, ['id', 'product_id']),
    exportInfo: r.exportInfo ? JSON.stringify(drop(r.exportInfo, ['updated_at'])) : '', statuses: list(r.statuses.filter((x) => x.entity_type !== 'ingredient'), ['note']),
  };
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
    const prior = percentage_summary(then.ingredients.filter(row => row.component_id === id));
    const current = percentage_summary(now.ingredients.filter(row => row.component_id === id));
    if (prior !== current) out.push({ group: `구성품 · ${name}`, label: '원재료 표시 함량', then: prior, now: current });
    if (at !== an) out.push({ group: `구성품 · ${name}`, label: '원재료별 알레르기', then: at, now: an });
    // 12/9 PR #46 5차: 구성품 수량 · 함량만 바꾼 저장도 차이로 보인다 (전에는 0건이라 되돌리기 단추가 사라짐)
    const lt = link_text(then, id); const ln = link_text(now, id);
    if (in_then && in_now && lt !== ln) out.push({ group: `구성품 · ${name}`, label: '함량 · 수량', then: lt, now: ln });
  }
  // 확인 상태 · 기다리는 이유만 바꾼 저장도 차이로 (값은 그대로여도 되돌리면 상태가 바뀐다)
  const labels = new Map([...tracked_fields(to_form(then)), ...tracked_fields(to_form(now))].map((t) => [`${t.entity}:${t.id}:${t.def.key}`, t]));
  const st = (d: ProductDetail) => new Map(d.statuses.filter((r) => r.entity_type !== 'ingredient').map((r) => [`${r.entity_type}:${r.entity_id}:${r.field_key}`, status_text(r)]));
  const sa = st(then); const sb = st(now);
  for (const k of new Set([...sa.keys(), ...sb.keys()])) {
    const t = labels.get(k);
    if (!t || (sa.get(k) ?? '') === (sb.get(k) ?? '')) continue;
    if (out.some((x) => x.label === t.def.label && x.group === (t.entity === 'component' ? `구성품 · ${t.scope || '이름 없음'}` : '제품'))) continue;   // 값 차이 줄에 이미 보임
    out.push({ group: t.entity === 'component' ? `구성품 · ${t.scope || '이름 없음'}` : '제품', label: `${t.def.label} · 확인 상태`, then: sa.get(k) ?? '', now: sb.get(k) ?? '' });
  }
  // 6차: 화면에 입력칸이 없는 수출 단가 · 통화도 되돌리면 바뀌므로 표에 보인다
  const ea = export_then(then, now); const eb = now.exportInfo;
  const price = (e: typeof ea) => (e?.unit_price != null || e?.currency ? [e?.unit_price ?? '', e?.currency ?? ''].join(' ').trim() : '');
  if (price(ea) !== price(eb)) out.push({ group: '제품', label: '수출 단가 · 통화', then: price(ea), now: price(eb) });
  // 위에서 하나씩 보여 주지 못한 저장 값만 달라도 0건으로 보이지 않게, 다른 묶음마다 '그 밖의 저장 값' 한 줄
  if (!out.length) {
    const ra = sections(rows_from_snapshot(then, now)); const rb = sections(rows_from_snapshot(now, now));
    for (const [sec, label] of SECTION_LABEL) if (ra[sec] !== rb[sec]) out.push({ group: label, label: '그 밖의 저장 값', then: '다름 (되돌리면 그때 값으로)', now: '' });
  }
  return out;
}

/** 되돌리면 같이 바뀌는 다른 제품 (같은 구성품을 쓰는 제품) 안내용 */
export function shared_component_names(then: ProductDetail, used_by: Map<string, string[]>): string[] {
  return then.components.filter((c) => (used_by.get(c.component.id) ?? []).length).map((c) => `${c.component.name}(${used_by.get(c.component.id)!.join(', ')})`);
}

/** 되돌릴 수출 정보. 그때 없었으면 모든 칸을 비운 줄. HS 찾기로 확정한 코드(hs_classification_id)는 지금 값 유지 (DB save_product와 같은 규칙) */
function export_then(then: ProductDetail, now: ProductDetail): SaveRows['exportInfo'] {
  const cur = now.exportInfo;
  if (!then.exportInfo && !cur) return null;
  const base = then.exportInfo ?? (Object.fromEntries(Object.keys(cur!).map((k) => [k, null])) as unknown as NonNullable<ProductDetail['exportInfo']>);
  const row = { ...base, product_id: now.product.id };
  if (cur?.hs_classification_id) Object.assign(row, { hs6: cur.hs6, hsk10: cur.hsk10, hs_classification_id: cur.hs_classification_id, hs_checked_at: cur.hs_checked_at, hs_confirmed_by: cur.hs_confirmed_by });
  else if (!then.exportInfo) Object.assign(row, { hs_classification_id: null });
  return row as SaveRows['exportInfo'];
}

/** 예전 저장본 → 저장할 줄. 지금 있는 칸 상태 중 예전 저장본에 없던 것은 '확인 필요'로 (예전 값에 지금의 '확인됨'이 붙지 않게) */
export function rows_from_snapshot(then: ProductDetail, now: ProductDetail, detached: Detached[] = []): SaveRows {
  const strip = <T extends object>(x: T, keys: string[]) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k))) as T;
  const product = { ...strip(then.product, ['created_at', 'updated_at', 'trashed_at', 'trashed_by', 'trashed_status']),
    id: now.product.id, code: now.product.code, status: now.product.status, export_selected: now.product.export_selected } as SaveRows['product'];
  const key = (r: { entity_type: string; entity_id: string; field_key: string }) => `${r.entity_type}:${r.entity_id}:${r.field_key}`;
  const kept = new Set(then.statuses.map(key));
  const ids = new Set([now.product.id, ...then.components.map((c) => c.component.id)]);
  const statuses: SaveRows['statuses'] = [
    ...then.statuses.map((r) => strip(r, ['id', 'updated_at']) as SaveRows['statuses'][number]),
    // 12/9 PR #46 7차: 다시 연결되는 구성품(detached)의 지금 상태도 같이 본다. 다른 제품이 새 값에 붙인 '확인됨'이 되돌린 옛 값에 남지 않게
    ...[...now.statuses, ...detached.flatMap((l) => l.statuses)].filter((r, i, all) => all.findIndex((x) => key(x) === key(r)) === i)
      .filter((r) => r.entity_type !== 'ingredient' && ids.has(r.entity_id) && !kept.has(key(r)))
      .map((r) => ({ ...(strip(r, ['id', 'updated_at']) as SaveRows['statuses'][number]), status: 'needs_check' as const, wait_reason: null, wait_who: null, requested_at: null, note: '예전 값으로 되돌림 · 확인 필요' })),
  ];
  return {
    product,
    components: then.components.map((c) => c.component),
    links: then.components.map((c, i) => ({ product_id: now.product.id, component_id: c.component.id, amount: c.amount, unit: c.unit, quantity: c.quantity, sort_order: c.sort_order ?? i + 1 })),
    ingredients: then.ingredients,
    // 12/9 PR #46 5차: 그때 영양성분 · 수출 정보가 없었으면 지금 생긴 값을 비운다 (전에는 null을 보내 DB가 지금 값을 그대로 둠)
    nutrition: then.components.map((c) => ({ ...(c.nutrition ?? Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null]))), component_id: c.component.id }) as SaveRows['nutrition'][number]),
    packaging: then.packaging,
    labelTexts: then.labelTexts,
    exportInfo: export_then(then, now),
    statuses,
  };
}

type Detached = Pick<LibraryComponent, 'component' | 'nutrition' | 'ingredients' | 'statuses'>;
/** 그때는 이 제품에 있었고 지금은 빠진 구성품 중 아직 등록돼 있는 것 (다른 제품이 쓰는 중). 되돌리면 다시 연결되면서 그때 값으로 덮인다 */
export function detached_components<T extends Detached>(then: ProductDetail, now: ProductDetail, library: T[]): T[] {
  const linked = new Set(now.components.map((c) => c.component.id));
  const ids = new Set(then.components.map((c) => c.component.id).filter((id) => !linked.has(id)));
  return library.filter((l) => ids.has(l.component.id));
}

/** 되돌리기 화면을 열 때의 제품 상태 표시 (12/9 PR #46 5차). 화면을 연 뒤 이 제품이나 같이 쓰는 구성품 · 확인 상태가 바뀌면 값이 달라져,
 *  옛 화면에서 누른 되돌리기가 그 사이 저장된 값(다른 담당자가 넣은 제조원 · 같은 구성품의 '밀 혼입 가능' 등)을 지우지 않게 막는다 */
export function history_base(d: ProductDetail, detached: Detached[] = []): string {
  const r = rows_from_snapshot(d, d);
  const text = JSON.stringify([sections(r), d.product.updated_at, d.components.map((c) => `${c.component.id}@${c.component.updated_at ?? ''}`).sort(),
    d.statuses.map((x) => `${x.entity_type}:${x.entity_id}:${x.field_key}@${x.updated_at ?? ''}`).sort(),
    // 6차: 되돌리면 다시 연결되는 구성품의 지금 값 (다른 제품이 그 사이 고쳤는지)
    detached.map((l) => JSON.stringify([l.component, l.nutrition, [...l.ingredients].sort((a, b) => a.id.localeCompare(b.id)),
      l.statuses.map((x) => `${x.field_key}:${x.status}@${x.updated_at ?? ''}`).sort()])).sort()]);
  let h1 = 0x811c9dc5; let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; }
  return `${h1.toString(16)}${h2.toString(16)}-${text.length}`;
}

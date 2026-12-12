// 저장 (Claude): DB에 쓰는 곳은 여기 하나. 서버 액션이 아니라 서버 안에서만 부른다.
import 'server-only';
import { write_db } from './data';
import type { SaveRows } from './form';
import type { TodoItem } from './view';
import * as S from './sample';

export class SteamedColumnMissing extends Error {
  constructor(names: string[]) { super(`이 DB에 공장 증숙 여부 칸이 없어 저장하지 않음(${names.join(', ')}). DB 업데이트(20261130000200_component_steamed) 적용 후 다시 저장`); }
}
export class ExtraNutritionColumnMissing extends Error {
  constructor() { super('이 DB에는 추가 영양성분을 저장할 칸이 없음. DB 업데이트(20261205000100_product_extra_nutrition)를 적용한 뒤 다시 저장 필요.'); }
}

export async function persist_confirmed_fields(product_id: string, items: TodoItem[], client: ReturnType<typeof write_db>) {
  const fields = items.map(({ key, row }) => {
    const [entity_type, entity_id, field_key] = key.split(':');
    return { entity_type, entity_id, field_key, updated_at: row?.updated_at ?? null };
  });
  if (client) {
    const { error } = await client.rpc('confirm_product_fields', { p_product_id: product_id, p_fields: fields });
    if (error) throw error;
    return;
  }
  const now = new Date().toISOString();
  fields.forEach(({ entity_type, entity_id, field_key }, index) => {
    const previous = items[index].row;
    const status = { ...previous, id: previous?.id ?? crypto.randomUUID(), entity_type: entity_type as 'product' | 'component',
      entity_id, field_key, status: 'confirmed' as const, note: null, updated_at: now,
      wait_reason: null, wait_who: null, requested_at: null, source_doc_id: previous?.source_doc_id ?? null, updated_by: previous?.updated_by ?? null };
    replace(S.sample_status, (row) => row.entity_type !== entity_type || row.entity_id !== entity_id || row.field_key !== field_key, [status]);
  });
}

/** 저장 한 번 = DB 함수 한 번 (중간에 실패하면 전부 취소). DB가 없으면 예시 데이터에 저장 */
export async function persist(r: SaveRows, product_id: string, client = write_db(), expected_updated_at?: string,
  component_revisions: { id: string; updated_at: string }[] = [],
  status_revisions: { entity_type: string; entity_id: string; field_key: string; updated_at: string | null }[] = []) {
  if (!client) {
    if ((expected_updated_at && S.sample_products.find((p) => p.id === product_id)?.updated_at !== expected_updated_at)
      || component_revisions.some((entry) => S.sample_components.find((c) => c.id === entry.id)?.updated_at !== entry.updated_at)
      || status_revisions.some((entry) => (S.sample_status.find((x) => x.entity_type === entry.entity_type && x.entity_id === entry.entity_id && x.field_key === entry.field_key)?.updated_at ?? null) !== entry.updated_at)) {
      throw new Error('stale_product_edit');
    }
    save_to_sample(r, product_id);
    return;
  }
  // 증숙 칸(components.steamed)이 아직 없는 옛 DB면 그 칸의 값 · 상태는 저장하지 않는다 (값 없이 '확인됨'만 남지 않게)
  const has_col = await has_steamed_column(client);
  if (r.components.some((component) => component.extra_nutrition?.length)) {
    const { error } = await client.from('components').select('extra_nutrition').limit(0);
    if (error?.code === '42703' || error?.code === 'PGRST204') throw new ExtraNutritionColumnMissing();
    if (error) throw error;
  }
  await check_pallet_columns(r, client);
  const pallet_with_product = await pallet_saved_with_product(r, client);
  // 사람이 '예 · 아니오'를 넣었는데 이 DB에는 저장할 칸이 없으면 저장 완료로 보이지 않게 막고 알린다 (12/2 리뷰: 저장은 성공인데 업그레이드 뒤 '미확인')
  const steamed_status = (id: string) => r.statuses.some((x) => x.entity_id === id && x.field_key === 'steamed' && (x.status !== 'missing' || x.wait_reason));
  const lost = has_col ? [] : r.components.filter((c) => (c.steamed && c.steamed !== '미확인') || steamed_status(c.id)).map((c) => c.name);
  if (lost.length) throw new SteamedColumnMissing(lost);
  const payload = has_col ? r : {
    ...r,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- steamed만 빼고 나머지를 보낸다
    components: r.components.map(({ steamed: _s, ...c }) => c),
    statuses: r.statuses.filter((x) => x.field_key !== 'steamed'),
  };
  const { error } = status_revisions.length
    ? await client.rpc('save_product_at_revision', { payload, expected_updated_at: expected_updated_at ?? null, component_revisions, status_revisions })
    : expected_updated_at || component_revisions.length
    ? await client.rpc('save_product_at_revision', { payload, expected_updated_at: expected_updated_at ?? null, component_revisions })
    : await client.rpc('save_product', { payload });
  if (error) throw error;
  if (!pallet_with_product) await save_pallet_extra(r, product_id, client);
}

/** 12/12 PR #60 리뷰(정현님): 팔레트 높이 · 무게를 제품 저장 뒤에 따로 고치면, 그 사이에 화면을 연 다른 사람의 저장이 옛 값으로 되돌린다.
 *  마이그레이션 20261212000500부터는 저장 함수(save_product)가 같은 트랜잭션에서 함께 쓰고 수정 시각 확인도 같이 받는다.
 *  DB가 그 마이그레이션 전이면(product_save_features 함수 없음) 전처럼 따로 고친다. 적용된 것을 한 번 확인하면 다시 묻지 않는다 */
let pallet_in_save = false;
async function pallet_saved_with_product(r: SaveRows, client: NonNullable<ReturnType<typeof write_db>>): Promise<boolean> {
  const e = r.exportInfo as Record<string, unknown> | null;
  if (!e || !('pallet_h_cm' in e || 'pallet_kg' in e)) return true;   // 보낼 팔레트 값이 없으면 따로 고칠 것도 없다
  if (pallet_in_save) return true;
  // 12/12 재검토(정현님): 조회가 잠깐 실패했을 때 옛 방식(따로 고치기)으로 가면 다른 사람 저장을 덮는다.
  // 함수가 없다고 확인된 때만 옛 방식. 그 밖의 오류는 다시 묻고, 계속 실패하면 아무것도 저장하지 않고 멈춘다
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await client.rpc('product_save_features');
    // 오류가 없어도 목록 모양이 아니면(null 등) 답을 못 받은 것으로 보고 다시 묻는다 (정상 답은 ['pallet'])
    if (!error && Array.isArray(data)) { pallet_in_save = data.includes('pallet'); return pallet_in_save; }
    if (error && function_missing(error)) return false;
  }
  throw new SaveFeatureCheckFailed();
}
const function_missing = (error: { code?: string; message?: string }) =>
  error.code === 'PGRST202' || error.code === '42883' || /could not find the function|function .* does not exist/i.test(error.message ?? '');
export class SaveFeatureCheckFailed extends Error {
  constructor() { super('DB 저장 기능 확인 실패로 저장하지 않음. 입력값은 유지됨. 잠시 뒤 다시 저장'); }
}

/** 12/11 팔레트 높이 · 무게: (마이그레이션 20261212000500 전 DB에서만) 저장 함수가 고칠 때는 이 두 칸을 덮지 않아 따로 고친다. DB에 칸이 없는데 값을 넣었으면 저장 전에 막고 알림(아무것도 저장하지 않음) */
export class PalletColumnMissing extends Error {
  constructor() { super('DB에 팔레트 높이 · 무게 칸이 아직 없어 저장 못 함 (DB 담당자에게 마이그레이션 20261211000900 적용 요청). 입력값은 유지됨'); }
}
async function save_pallet_extra(r: SaveRows, product_id: string, client: NonNullable<ReturnType<typeof write_db>>) {
  const e = r.exportInfo as (SaveRows['exportInfo'] & { pallet_h_cm?: number | null; pallet_kg?: number | null }) | null;
  if (!e || !('pallet_h_cm' in e || 'pallet_kg' in e)) return;
  const values = { pallet_h_cm: e.pallet_h_cm ?? null, pallet_kg: e.pallet_kg ?? null };
  const { error } = await client.from('product_export').update(values).eq('product_id', product_id);
  if (error?.code === '42703' || error?.code === 'PGRST204') return;   // 값이 있으면 저장 전에 이미 막음 (아래 check_pallet_columns)
  if (error) throw error;
}
async function check_pallet_columns(r: SaveRows, client: NonNullable<ReturnType<typeof write_db>>) {
  const e = r.exportInfo as (SaveRows['exportInfo'] & { pallet_h_cm?: number | null; pallet_kg?: number | null }) | null;
  if (e?.pallet_h_cm == null && e?.pallet_kg == null) return;
  const { error } = await client.from('product_export').select('pallet_h_cm, pallet_kg').limit(0);
  if (error?.code === '42703' || error?.code === 'PGRST204') throw new PalletColumnMissing();
  if (error) throw error;
}

let steamed_column: boolean | null = null;
async function has_steamed_column(client: NonNullable<ReturnType<typeof write_db>>): Promise<boolean> {
  if (steamed_column) return true;
  const { error } = await client.from('components').select('steamed').limit(1);
  steamed_column = !error;
  return steamed_column;
}

function replace<T>(arr: T[], keep: (x: T) => boolean, add: T[]) {
  const rest = arr.filter(keep); arr.length = 0; arr.push(...rest, ...add);
}

function save_to_sample(r: SaveRows, product_id: string) {
  const now = new Date().toISOString();
  const old = S.sample_products.find((p) => p.id === product_id);
  replace(S.sample_products, (p) => p.id !== product_id, [{ ...r.product, created_at: old?.created_at ?? now, updated_at: now }]);
  const ids = r.components.map((c) => c.id);
  replace(S.sample_components, (c) => !ids.includes(c.id), r.components.map((component) => ({ ...component, updated_at: now })));
  replace(S.sample_links, (l) => l.product_id !== product_id, r.links);
  // DB처럼: 다시 넣는 구성품의 옛 원재료 상태 줄은 지운다 (원재료 행 삭제 트리거와 같게, 12/9)
  const old_ing = new Set(S.sample_ingredients.filter((i) => ids.includes(i.component_id)).map((i) => i.id));
  replace(S.sample_status, (x) => !(x.entity_type === 'ingredient' && old_ing.has(x.entity_id)), []);
  replace(S.sample_ingredients, (i) => !ids.includes(i.component_id), r.ingredients);
  for (const n of r.nutrition) { const { component_id, ...v } = n; S.sample_nutrition[component_id] = v; }
  replace(S.sample_packaging, (x) => x.product_id !== product_id, r.packaging.map((x) => ({ ...x, product_id: product_id })));
  replace(S.sample_label_texts, (x) => x.product_id !== product_id, r.labelTexts.map((x) => ({ ...x, product_id: product_id })));
  if (r.exportInfo) replace(S.sample_export, (e) => e.product_id !== product_id, [r.exportInfo as (typeof S.sample_export)[number]]);
  for (const st of r.statuses) {
    const k = (x: { entity_type: string; entity_id: string; field_key: string }) => `${x.entity_type}|${x.entity_id}|${x.field_key}`;
    replace(S.sample_status, (x) => k(x) !== k(st), [{ ...st, id: `${st.entity_id}-${st.field_key}`, updated_at: now }]);
  }
}

/** 제품 삭제 (11/28). 이 제품에만 쓰인 구성품은 같이 지우고, 다른 제품과 같이 쓰는 구성품은 남긴다 */
export async function remove_product(code: string, client = write_db()) {
  if (client) { const { error } = await client.rpc('delete_product', { p_code: code }); if (error) throw error; return; }
  const p = S.sample_products.find((x) => x.code === code);
  if (!p) return;
  const mine = S.sample_links.filter((l) => l.product_id === p.id).map((l) => l.component_id);
  const own = mine.filter((id) => !S.sample_links.some((l) => l.component_id === id && l.product_id !== p.id));
  const own_ing = S.sample_ingredients.filter((i) => own.includes(i.component_id)).map((i) => i.id);
  replace(S.sample_products, (x) => x.id !== p.id, []);
  replace(S.sample_links, (l) => l.product_id !== p.id, []);
  replace(S.sample_export, (e) => e.product_id !== p.id, []);
  replace(S.sample_packaging, (x) => x.product_id !== p.id, []);
  replace(S.sample_label_texts, (x) => x.product_id !== p.id, []);
  replace(S.sample_components, (c) => !own.includes(c.id), []);
  replace(S.sample_ingredients, (i) => !own.includes(i.component_id), []);
  for (const id of own) delete S.sample_nutrition[id];
  const gone = new Set([p.id, ...own, ...own_ing]);
  replace(S.sample_status, (x) => !gone.has(x.entity_id), []);
}

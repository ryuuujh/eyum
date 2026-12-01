// 저장 (Claude): DB에 쓰는 곳은 여기 하나. 서버 액션이 아니라 서버 안에서만 부른다.
import 'server-only';
import { write_db } from './data';
import type { SaveRows } from './form';
import * as S from './sample';

/** 저장 한 번 = DB 함수 한 번 (중간에 실패하면 전부 취소). DB가 없으면 예시 데이터에 저장 */
export async function persist(r: SaveRows, product_id: string) {
  const client = write_db();
  if (!client) { save_to_sample(r, product_id); return; }
  // 증숙 칸(components.steamed)이 아직 없는 옛 DB면 그 칸의 값 · 상태는 저장하지 않는다 (값 없이 '확인됨'만 남지 않게)
  const payload = (await has_steamed_column(client)) ? r : {
    ...r,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- steamed만 빼고 나머지를 보낸다
    components: r.components.map(({ steamed: _s, ...c }) => c),
    statuses: r.statuses.filter((x) => x.field_key !== 'steamed'),
  };
  const { error } = await client.rpc('save_product', { payload });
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
  replace(S.sample_components, (c) => !ids.includes(c.id), r.components);
  replace(S.sample_links, (l) => l.product_id !== product_id, r.links);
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
export async function remove_product(code: string) {
  const client = write_db();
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
